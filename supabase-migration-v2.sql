-- ============================================================
-- Миграция анкеты «Городская среда» (Саратов)
-- Переход с 6 широких вопросов на 13 узких пунктов.
--
-- ВАЖНО: выполнять в Supabase SQL Editor ПОШАГОВО, не одним куском.
-- Шаг 2 удаляет старые данные — сначала сделайте резервную копию (шаг 1).
-- ============================================================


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
    round(avg((bus_service + tram_service + stop_condition)::numeric / 3), 1) as transport,
    round(avg((road_pavement + sidewalk)::numeric / 2), 1)                    as roads,
    round(avg((courtyard + park + park_capacity)::numeric / 3), 1)            as landscaping,
    round(avg((street_safety_day + street_safety_night)::numeric / 2), 1)     as safety,
    round(avg(lighting_street), 1)                                           as lighting,
    round(avg((air_quality + green_space)::numeric / 2), 1)                   as ecology
  from public.survey_responses
  where questionnaire_version = 2
    and (p_district = 'Все районы' or district = p_district);
$$;

revoke all on function public.get_public_survey_summary(text) from public;
grant execute on function public.get_public_survey_summary(text) to anon, authenticated;
