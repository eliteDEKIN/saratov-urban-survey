-- ============================================================
-- Миграция анкеты «Городская среда» (Саратов)
-- Переход с 6 широких вопросов на 13 узких пунктов.
--
-- ВАЖНО: выполнять в Supabase SQL Editor ПОШАГОВО, не одним куском.
-- Шаг 2 удаляет старые данные — сначала сделайте резервную копию (шаг 1).
--
-- Порядок: 0 → 2 → 2.5 → 6 → 7 → 8 (шаг 1 — только если строки ещё не удалены).
-- Шаг 0 ничего не меняет: он только показывает, что есть сейчас.
--
-- ГДЕ МЫ СЕЙЧАС (07.12.2026): шаги 3 и 4 уже выполнены — в таблице
-- появились 13 новых колонок и questionnaire_version (все nullable).
-- Старые колонки transport, roads, landscaping, safety, lighting,
-- ecology пока на месте и помечены NOT NULL — их убирает шаг 2.5.
-- Значит, выполнять файл нужно с шага 0, затем ШАГ 2 и ШАГ 2.5;
-- шаги 3–4 безопасно повторить (в них стоит if not exists).
-- ============================================================


-- ------------------------------------------------------------
-- ШАГ 0. ЧТО ЕСТЬ СЕЙЧАС (только чтение)
-- ------------------------------------------------------------
select count(*) as total_rows from public.survey_responses;

select policyname, cmd, roles::text
from pg_policies
where schemaname = 'public' and tablename = 'survey_responses';

select *
from pg_policies
where schemaname = 'public' and tablename = 'admin_users';


-- ------------------------------------------------------------
-- ШАГ 1. РЕЗЕРВНАЯ КОПИЯ старых ответов (обязательно!)
-- Выполните этот запрос и сохраните результат:
-- Table Editor → survey_responses → кнопка Export → CSV.
-- ------------------------------------------------------------
select id, gender, age, district,
       transport, roads, landscaping, safety, lighting, ecology,
       created_at
from public.survey_responses
order by created_at;


-- ------------------------------------------------------------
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


-- ------------------------------------------------------------
-- ШАГ 3. НОВЫЕ КОЛОНКИ (13 узких пунктов)
-- Все NULLABLE с ограничением 1..5, чтобы старые клиенты из кэша
-- не получали ошибку 400 при отправке.
-- ------------------------------------------------------------

-- Транспорт (3 пункта)
alter table public.survey_responses
  add column if not exists bus_service     smallint check (bus_service     between 1 and 5),
  add column if not exists tram_service    smallint check (tram_service    between 1 and 5),
  add column if not exists stop_condition  smallint check (stop_condition  between 1 and 5);

-- Дороги (2 пункта)
alter table public.survey_responses
  add column if not exists road_pavement   smallint check (road_pavement   between 1 and 5),
  add column if not exists sidewalk        smallint check (sidewalk        between 1 and 5);

-- Благоустройство (3 пункта)
alter table public.survey_responses
  add column if not exists courtyard       smallint check (courtyard       between 1 and 5),
  add column if not exists park            smallint check (park            between 1 and 5),
  add column if not exists park_capacity   smallint check (park_capacity   between 1 and 5);

-- Безопасность (2 пункта)
alter table public.survey_responses
  add column if not exists street_safety_day   smallint check (street_safety_day   between 1 and 5),
  add column if not exists street_safety_night smallint check (street_safety_night between 1 and 5);

-- Освещение (1 пункт)
alter table public.survey_responses
  add column if not exists lighting_street smallint check (lighting_street between 1 and 5);

-- Экология (2 пункта)
alter table public.survey_responses
  add column if not exists air_quality      smallint check (air_quality      between 1 and 5),
  add column if not exists green_space      smallint check (green_space      between 1 and 5);


-- ------------------------------------------------------------
-- ШАГ 4. Версия анкеты (чтобы отличать поколения данных)
-- ------------------------------------------------------------
alter table public.survey_responses
  add column if not exists questionnaire_version smallint default 2;


-- ------------------------------------------------------------
-- ШАГ 5. Проверка результата
-- ------------------------------------------------------------
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public' and table_name = 'survey_responses'
order by ordinal_position;


-- ------------------------------------------------------------
-- ШАГ 6. ОБНОВЛЕНИЕ ПУБЛИЧНОЙ АНАЛИТИКИ (RPC)
-- Функция считает 6 направлений как СРЕДНЕЕ по их пунктам.
-- Выполнять только после шагов 3-5.
-- ------------------------------------------------------------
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
