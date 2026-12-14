# Блоки для SQL Editor

Три блока. Выполняй строго по порядку, между ними ничего не вставляй.
Отчёт после каждого: скопируй то, что показал результат (или текст ошибки).

---

## БЛОК 1. Удалить старые строки и старые колонки

⚠️ Сначала экспорт: Table Editor → `survey_responses` → Export → CSV,
если в таблице есть что-то, кроме твоих тестовых ответов.

Ожидаемый результат: сначала `delete` вернёт число удалённых строк,
затем `SELECT` покажет таблицу `admin_users` (может быть пустой),
затем `ALTER TABLE` — сообщение `Success. No rows returned`.

```sql
-- ШАГ 2. УДАЛЕНИЕ старых ответов (данные тестовые, согласовано)
-- Сначала проверьте, сколько строк будет удалено:
-- ------------------------------------------------------------
select count(*) as rows_to_delete from public.survey_responses;

-- Если число ожидаемое — выполните удаление:
delete from public.survey_responses;


-- ------------------------------------------------------------
-- ШАГ 2.5. УБРАТЬ СТАРЫЕ КОЛОНКИ (6 широких направлений)
-- Обязательно ПОСЛЕ шага 2: эти колонки пока NOT NULL, и пока они
-- на месте, новый сайт не сможет сохранить ответ — он не присылает
-- transport/roads/… и получит ошибку 23502 (not-null violation).
-- Сначала убедитесь, что строка админа читается (нужно для админки):
-- ------------------------------------------------------------
select * from public.admin_users;

-- Затем удалите колонки:
alter table public.survey_responses
  drop column if exists transport,
  drop column if exists roads,
  drop column if exists landscaping,
  drop column if exists safety,
  drop column if exists lighting,
  drop column if exists ecology;

```

## БЛОК 2. Обновить функцию аналитики

Ожидаемо: `Success. No rows returned`.

```sql
create or replace function public.get_public_survey_summary(p_district text default 'Все районы')
returns table (
  response_count bigint,
  transport      numeric,
  roads          numeric,
  landscaping    numeric,
  safety         numeric,
  lighting       numeric,
  ecology        numeric
)
language sql
security definer
set search_path = public
as $$
  select
    count(*)::bigint as response_count,
    round(avg(arr.avg_transport),   1) as transport,
    round(avg(arr.avg_roads),       1) as roads,
    round(avg(arr.avg_landscaping), 1) as landscaping,
    round(avg(arr.avg_safety),      1) as safety,
    round(avg(arr.avg_lighting),    1) as lighting,
    round(avg(arr.avg_ecology),     1) as ecology
  from public.survey_responses r
  -- Оценка направления = среднее только тех пунктов, которые человек
  -- заполнил. Делить на «3» или на «2» нельзя: NULL в сумме даёт NULL,
  -- и одна пропущенная оценка обнуляет всё направление.
  cross join lateral (
    select
      (select avg(v) from unnest(array[bus_service, tram_service, stop_condition]) v)  as avg_transport,
      (select avg(v) from unnest(array[road_pavement, sidewalk]) v)                    as avg_roads,
      (select avg(v) from unnest(array[courtyard, park, park_capacity]) v)             as avg_landscaping,
      (select avg(v) from unnest(array[street_safety_day, street_safety_night]) v)     as avg_safety,
      (select avg(v) from unnest(array[lighting_street]) v)                            as avg_lighting,
      (select avg(v) from unnest(array[air_quality, green_space]) v)                   as avg_ecology
  ) arr
  where r.questionnaire_version = 2
    and (p_district = 'Все районы' or r.district = p_district);
$$;

revoke all on function public.get_public_survey_summary(text) from public;
grant execute on function public.get_public_survey_summary(text) to anon, authenticated;
```

## БЛОК 3. Проверить

Четыре запроса подряд. Supabase показывает результат только
ПОСЛЕДНЕГО — поэтому запускай их по одному, выделяя мышкой нужный.

1. 7.1 — должно быть `new_columns = 13`
2. 7.2 — должна быть одна строка `get_public_survey_summary`
3. 7.3 — сюда пришли выписку политик (может быть пусто!)
4. 7.4 — должна быть одна строка с `response_count = 0`

```sql
-- ------------------------------------------------------------
-- ШАГ 7. ПРОВЕРКА, ЧТО ВСЁ ГОТОВО
-- Три запроса ниже должны вернуть: 13 новых колонок, 1 функцию и
-- две политики (см. шаг 8, если их нет).
-- ------------------------------------------------------------

-- 7.1 Новые колонки на месте? Ожидается rows = 13.
select count(*) as new_columns
from information_schema.columns
where table_schema = 'public'
  and table_name = 'survey_responses'
  and column_name in (
    'bus_service', 'tram_service', 'stop_condition',
    'road_pavement', 'sidewalk',
    'courtyard', 'park', 'park_capacity',
    'street_safety_day', 'street_safety_night',
    'lighting_street', 'air_quality', 'green_space'
  );

-- 7.2 Публичная функция на месте? Ожидается rows = 1.
select proname
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'get_public_survey_summary';

-- 7.3 Политики доступа к таблице. Должны быть две:
--   anon_insert_survey      — INSERT для anon (принимать ответы);
--   admin_read_survey       — SELECT для администратора через public.admin_users.
select policyname, cmd, roles::text
from pg_policies
where schemaname = 'public' and tablename = 'survey_responses'
order by policyname;

-- 7.4 Если политик нет или они называются иначе, восстановите доступ:
-- grant insert on public.survey_responses to anon, authenticated;

-- 7.5 Контрольный вызов функции: должно вернуть одну строку с response_count = 0
--     (потому что старые ответы удалены на шаге 2).
select * from public.get_public_survey_summary('Все районы');


-- ------------------------------------------------------------
-- ШАГ 8. ДОСТУП РОЛЕЙ (политики RLS, шаг 7.3 их не меняет)
--
-- У публичного ключа нет области: он собирает ответы с любого домена,
-- ограничить его адресом сайта нельзя. Поэтому доступ закрывают роли:
--   • anon — только INSERT в таблицу и вызов RPC-функции;
--     сами строки он не читает, а средние получает из функции;
--   • администратор входит по паролю и читает таблицу под своим аккаунтом.
--
-- Выполнять не нужно, если шаг 7.3 показал уже такие политики.
-- Первый запуск после создания таблицы — обычное дело:
-- ------------------------------------------------------------

-- alter table public.survey_responses enable row level security;
--
-- create policy anon_insert_survey on public.survey_responses
--   for insert to anon, authenticated with check (true);
--
-- create policy admin_read_survey on public.survey_responses
--   for select to authenticated
--   using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
```

---

# Что присылать

После блока 1 — число удалённых строк.
После блока 2 — слово Success или текст ошибки.
После блока 3 — результат 7.3 и 7.4 (это главное).