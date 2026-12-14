/* ============================================================================
   Городская среда — логика публичной страницы.

   Анкета состоит из 13 узких пунктов, сгруппированных в 6 направлений.
   Каждый пункт — один измеримый объект (двойных вопросов вида
   «дороги и тротуары» больше нет). Это прямое следствие замечания
   научного руководителя о том, что составные вопросы несопоставимы.

   Ответ уходит в Supabase ключами: привязки «по индексу» больше нет,
   поэтому изменение порядка или состава вопросов не приведёт к тому,
   что оценка попадёт в чужую колонку.
   ============================================================================ */

const DIRECTIONS = [
  {
    key: 'transport',
    name: 'Транспорт',
    items: [
      {key: 'bus_service',    question: 'Насколько вы удовлетворены работой автобусов в вашем районе?'},
      {key: 'tram_service',   question: 'Насколько вы удовлетворены работой трамваев и троллейбусов?'},
      {key: 'stop_condition', question: 'Насколько вы удовлетворены состоянием остановочных павильонов?'}
    ]
  },
  {
    key: 'roads',
    name: 'Дороги',
    items: [
      {key: 'road_pavement', question: 'Насколько вы удовлетворены состоянием проезжей части на улицах вашего района?'},
      {key: 'sidewalk',      question: 'Насколько вы удовлетворены состоянием тротуаров?'}
    ]
  },
  {
    key: 'landscaping',
    name: 'Благоустройство',
    items: [
      {key: 'courtyard',     question: 'Насколько вы удовлетворены благоустройством вашего двора?'},
      {key: 'park',          question: 'Насколько вы удовлетворены состоянием городских парков?'},
      {key: 'park_capacity', question: 'Насколько вам хватает мест для отдыха и прогулок рядом с домом?'}
    ]
  },
  {
    key: 'safety',
    name: 'Безопасность',
    items: [
      {key: 'street_safety_day',   question: 'Насколько безопасно вы чувствуете себя на улицах Саратова в дневное время?'},
      {key: 'street_safety_night', question: 'Насколько безопасно вы чувствуете себя на улицах Саратова в тёмное время суток?'}
    ]
  },
  {
    key: 'lighting',
    name: 'Освещение',
    items: [
      {key: 'lighting_street', question: 'Насколько вы удовлетворены освещением улиц в вашем районе?'}
    ]
  },
  {
    key: 'ecology',
    name: 'Экология',
    items: [
      {key: 'air_quality',   question: 'Насколько вы удовлетворены качеством воздуха в вашем районе?'},
      {key: 'green_space',   question: 'Насколько вы удовлетворены количеством зелёных насаждений рядом с домом?'}
    ]
  }
];

/* Плоский список пунктов в порядке показа. */
const ITEMS = DIRECTIONS.flatMap(direction =>
  direction.items.map(item => ({...item, direction: direction.key, directionName: direction.name}))
);

const QUESTIONNAIRE_VERSION = 2;

/* Минимум пунктов, оценённых по шкале. Вариант «не пользуюсь» законен,
   но анкета, где отмечено «не пользуюсь» почти везде, не даёт информации
   о городе: такой ответ нельзя считать наблюдением. */
const MIN_RATED = 7;

/* ---------------------------------------------------------------- Рендер анкеты */

const questionsBox = document.querySelector('#questions');

function renderQuestions() {
  let number = 0;
  DIRECTIONS.forEach(direction => {
    const group = document.createElement('fieldset');
    group.className = 'direction-group';

    const legend = document.createElement('legend');
    legend.className = 'direction-title';
    legend.textContent = direction.name;
    group.appendChild(legend);

    direction.items.forEach(item => {
      number += 1;
      const block = document.createElement('div');
      block.className = 'question';
      block.innerHTML =
        `<p class="question-title">${number}. ${item.question}</p>` +
        `<div class="rating">${
          [1, 2, 3, 4, 5].map(n =>
            `<label><input type="radio" name="${item.key}" value="${n}"><span>${n}</span></label>`
          ).join('')
        }</div>` +
        /* Тот же name, что у шкалы: вариант взаимоисключающий с оценкой 1–5.
           Пустое value означает «не пользуюсь» — в базу уйдёт NULL. */
        `<div class="question-none"><label><input type="radio" name="${item.key}" value=""><span>Не пользуюсь / не могу оценить</span></label></div>`;
      group.appendChild(block);
    });

    questionsBox.appendChild(group);
  });
}

renderQuestions();

function updateProgress() {
  const done = ITEMS.filter(item => document.querySelector(`input[name="${item.key}"]:checked`)).length;
  document.querySelector('#progressText').textContent = `${done} из ${ITEMS.length}`;
  document.querySelector('#progressBar').style.width = `${(done / ITEMS.length) * 100}%`;
}

questionsBox.addEventListener('change', updateProgress);

/* ---------------------------------------------------------------- Supabase */

const supabaseUrl = 'https://lkmretqwoyjxntxhwbye.supabase.co';
const supabaseKey = 'sb_publishable_3NWCpLdSaCF46SUeQ-i7jA_ROJrzESy';
const supabaseResponsesUrl = `${supabaseUrl}/rest/v1/survey_responses`;
const supabaseSchema = 'public';
const storageKey = 'sarSurveyResponses';

function getLocalResponses() {
  try { return JSON.parse(localStorage.getItem(storageKey) || '[]'); } catch { return []; }
}

/* Счётчики на первом экране берут данные из общей базы, а не из браузера. */
function setCounters(count) {
  const value = Number(count) || 0;
  const respondents = document.querySelector('#respondents');
  respondents.textContent = value.toLocaleString('ru-RU');
  document.querySelector('#answerCount').textContent = value.toLocaleString('ru-RU');
}

async function saveResponseToSupabase(response) {
  /* payload строится из ключей, а не из позиций — так оценка не может
     попасть в чужую колонку. */
  const payload = {
    district: response.district,
    gender: response.gender,
    age: response.age,
    questionnaire_version: QUESTIONNAIRE_VERSION
  };
  Object.entries(response.scores).forEach(([key, value]) => { payload[key] = value; });

  let result;
  try {
    result = await fetch(supabaseResponsesUrl, {
      method: 'POST',
      headers: {
        apikey: supabaseKey,
        'Content-Type': 'application/json',
        'Content-Profile': supabaseSchema,
        Prefer: 'return=minimal'
      },
      body: JSON.stringify(payload)
    });
  } catch (error) {
    throw new Error('Сеть или CORS: ' + error.message);
  }
  if (!result.ok) {
    let details = '';
    try { details = await result.text(); } catch {}
    throw new Error(`Supabase ${result.status}: ${details || result.statusText}`);
  }
  return payload;
}

async function getPublicSummary(district = 'Все районы') {
  const result = await fetch(`${supabaseUrl}/rest/v1/rpc/get_public_survey_summary`, {
    method: 'POST',
    headers: {
      apikey: supabaseKey,
      'Content-Type': 'application/json',
      'Content-Profile': supabaseSchema
    },
    body: JSON.stringify({ p_district: district })
  });
  if (!result.ok) throw new Error(`Supabase summary ${result.status}`);
  const rows = await result.json();
  return rows[0] || null;
}

/* ---------------------------------------------------------------- Публичная аналитика */

function scoreOf(summary, directionKey) {
  const value = Number(summary[directionKey]);
  return Number.isFinite(value) ? value : null;
}

async function renderAnalytics(district = 'Все районы') {
  let summary = null;
  try {
    summary = await getPublicSummary(district);
  } catch (error) {
    console.warn('Публичная сводка недоступна:', error.message);
  }
  overallFromSummary = summary;

  const count = summary ? Number(summary.response_count) : 0;
  const hasData = count > 0;

  const rows = DIRECTIONS.map(direction => [direction.name, hasData ? scoreOf(summary, direction.key) : null]);
  const known = rows.filter(([, value]) => value !== null).map(([, value]) => value);
  const overall = known.length === DIRECTIONS.length
    ? known.reduce((sum, value) => sum + value, 0) / known.length
    : null;

  document.querySelector('#bars').innerHTML = rows.map(([label, value]) => {
    const shown = value === null ? '—' : value.toFixed(1).replace('.', ',');
    const height = value === null ? 2 : Math.max(2, (value / 5) * 150);
    return `<div class="bar-item"><span class="bar-value">${shown}</span>` +
           `<div class="bar" style="height:${height}px"></div>` +
           `<span class="bar-label">${label}</span></div>`;
  }).join('');

  const scoreText = overall === null ? '—' : overall.toFixed(1).replace('.', ',');
  const scoreEl = document.querySelector('#overallScore');
  scoreEl.classList.remove('counter-anim');
  void scoreEl.offsetWidth;
  scoreEl.classList.add('counter-anim');
  scoreEl.textContent = scoreText;
  const heroEl = document.querySelector('#heroScore');
  if (heroEl) heroEl.textContent = scoreText;

  document.querySelector('#filterStatus').textContent = hasData
    ? (district === 'Все районы' ? `Учтено ответов: ${count}` : `Район: ${district} · ответов: ${count}`)
    : (district === 'Все районы'
        ? 'Ответов пока нет — станьте первым участником опроса'
        : `По району «${district}» ответов пока нет`);

  setCounters(count);
}

/* ---------------------------------------------------------------- Пол, отправка */

document.querySelectorAll('[data-gender]').forEach(button => {
  button.addEventListener('click', () => {
    document.querySelector('#gender').value = button.dataset.gender;
    document.querySelectorAll('[data-gender]').forEach(option =>
      option.classList.toggle('selected', option === button));
  });
});

document.querySelector('#surveyForm').addEventListener('submit', async event => {
  event.preventDefault();

  const message = document.querySelector('#formMessage');
  const district = document.querySelector('#district').value;
  const gender = document.querySelector('#gender').value;
  const age = Number(document.querySelector('#age').value);

  const scores = {};
  const missed = [];
  ITEMS.forEach(item => {
    const chosen = document.querySelector(`input[name="${item.key}"]:checked`);
    if (!chosen) { missed.push(item.question); return; }
    /* Пустое value — вариант «не пользуюсь». В базу уходит NULL, и при
       подсчёте средних такой пункт не участвует (а не считается нулём). */
    scores[item.key] = chosen.value === '' ? null : Number(chosen.value);
  });
  const rated = Object.values(scores).filter(value => Number.isFinite(value)).length;

  if (missed.length || district === 'Выберите район' || !gender ||
      !Number.isInteger(age) || age < 14 || age > 100) {
    message.textContent = missed.length
      ? `Осталось ответить на ${missed.length} из ${ITEMS.length} вопросов. Поставьте оценку или отметьте «не пользуюсь», укажите пол, возраст и район.`
      : 'Укажите пол, возраст от 14 до 100 лет и выберите район.';
    message.className = 'form-message is-error';
    const firstMissed = missed.length ? document.querySelector(`input[name="${ITEMS.find(i => i.question === missed[0]).key}"]`) : null;
    if (firstMissed) firstMissed.closest('.question').scrollIntoView({behavior: 'smooth', block: 'center'});
    return;
  }

  if (rated < MIN_RATED) {
    message.textContent =
      `Вы оценили ${rated} из ${ITEMS.length} пунктов. «Не пользуюсь» подходит только к тому, ` +
      `с чем вы действительно не сталкиваетесь — поставьте оценки хотя бы ${MIN_RATED} пунктам.`;
    message.className = 'form-message is-error';
    return;
  }

  const response = {district, gender, age, scores, createdAt: new Date().toISOString()};
  const submitButton = event.target.querySelector('button[type=submit]');
  submitButton.disabled = true;
  submitButton.classList.add('is-busy');
  message.textContent = 'Отправляем ответ…';
  message.className = 'form-message';

  const local = getLocalResponses();
  local.push(response);
  localStorage.setItem(storageKey, JSON.stringify(local));

  /* Сначала пробуем сервер, но ответ не теряем и при ошибке: он уже в
     localStorage, и человек продолжит в любом случае. */
  let sentToServer = false;
  let serverError = null;
  try {
    await saveResponseToSupabase(response);
    sentToServer = true;
  } catch (error) {
    serverError = error;
  }

  await renderAnalytics(document.querySelector('#analyticsDistrict').value);

  let savedText = 'Спасибо! Ваш ответ сохранён.';
  if (!sentToServer) {
    /* Сети может не быть (открыли файл без интернета) — ответ остался
       в этом браузере. Не выдаём это за сохранение на сервере. */
    savedText = 'Спасибо! Ответ сохранён на этом устройстве. На сервер он не ушёл — ' +
                'проверьте подключение и отправьте снова позже.';
    console.warn('Ответ не отправлен на сервер:', serverError && serverError.message);
  }

  message.textContent = savedText + ' Ниже — как вы оценили город по сравнению с другими участниками.';
  message.className = sentToServer ? 'form-message is-success' : 'form-message is-warning';
  showPersonalResult(response, overallFromSummary);

  event.target.reset();
  document.querySelector('#gender').value = '';
  document.querySelectorAll('[data-gender]').forEach(option => option.classList.remove('selected'));
  updateProgress();

  submitButton.disabled = false;
  submitButton.classList.remove('is-busy');
});

/* ---------------------------------------------------------------- Личный результат */

let overallFromSummary = null;

/* После отправки участник видит, как его оценки соотносятся со средними
   по городу. Это делает прохождение опроса осмысленным для человека,
   а не «тестом в никуда» (замечание руководителя). */
function showPersonalResult(response, citySummary) {
  const box = document.querySelector('#personalResult');
  if (!box) return;

  const mine = DIRECTIONS.map(direction => {
    const values = direction.items.map(item => response.scores[item.key]).filter(Number.isFinite);
    const average = values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;
    const city = citySummary ? Number(citySummary[direction.key]) : null;
    return {name: direction.name, mine: average, city: Number.isFinite(city) ? city : null};
  });

  box.innerHTML =
    '<h3 class="personal-title">Ваша оценка и средняя по городу</h3>' +
    '<div class="personal-grid">' +
    mine.map(row => {
      const mineText = row.mine === null ? '—' : row.mine.toFixed(1).replace('.', ',');
      const cityText = row.city === null ? '—' : row.city.toFixed(1).replace('.', ',');
      const diff = (row.mine !== null && row.city !== null) ? row.mine - row.city : null;
      let note = '';
      let tone = 'same';
      if (diff !== null) {
        if (diff >= 0.5) { note = 'выше среднего'; tone = 'above'; }
        else if (diff <= -0.5) { note = 'ниже среднего'; tone = 'below'; }
        else { note = 'на уровне среднего'; }
      }
      return `<div class="personal-row personal-${tone}">
        <span class="personal-name">${row.name}</span>
        <span class="personal-mine">${mineText}</span>
        <span class="personal-city">${cityText}</span>
        <span class="personal-note">${note}</span>
      </div>`;
    }).join('') +
    '</div>' +
    '<p class="personal-hint">Слева — ваша оценка, справа — средняя по выбранной территории.</p>';

  box.hidden = false;
  box.scrollIntoView({behavior: 'smooth', block: 'center'});
}

/* ---------------------------------------------------------------- Запуск */

document.querySelectorAll('[data-scroll]').forEach(btn =>
  btn.addEventListener('click', () =>
    document.querySelector(btn.dataset.scroll).scrollIntoView({behavior: 'smooth'})));

document.querySelector('#analyticsDistrict').addEventListener('change', e => renderAnalytics(e.target.value));

renderAnalytics();
updateProgress();

const revealItems = document.querySelectorAll('.reveal');
if ('IntersectionObserver' in window) {
  const revealObserver = new IntersectionObserver(entries => entries.forEach(entry => {
    if (entry.isIntersecting) {
      entry.target.classList.add('is-visible');
      revealObserver.unobserve(entry.target);
    }
  }), {threshold: 0.12});
  revealItems.forEach(item => revealObserver.observe(item));
} else {
  revealItems.forEach(item => item.classList.add('is-visible'));
}
