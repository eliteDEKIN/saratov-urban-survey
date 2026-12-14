/* ============================================================================
   Городская среда — админ-панель.

   Анкета перешла с 6 широких вопросов на 13 узких пунктов (см. app.js).
   Здесь те же 13 ключей, сгруппированные в 6 направлений: так же, как
   считает публичная аналитика и SQL-функция get_public_survey_summary.
   ============================================================================ */

const SUPABASE_URL = 'https://lkmretqwoyjxntxhwbye.supabase.co';
const SUPABASE_KEY = 'sb_publishable_3NWCpLdSaCF46SUeQ-i7jA_ROJrzESy';
const HEADERS = {apikey: SUPABASE_KEY, 'Content-Type': 'application/json', 'Content-Profile': 'public', 'Accept-Profile': 'public'};

/* 6 направлений × их пункты. Порядок и смысл совпадают с app.js. */
const DIRECTIONS = [
  {key: 'transport',   name: 'Транспорт',       items: ['bus_service', 'tram_service', 'stop_condition']},
  {key: 'roads',       name: 'Дороги',          items: ['road_pavement', 'sidewalk']},
  {key: 'landscaping', name: 'Благоустройство', items: ['courtyard', 'park', 'park_capacity']},
  {key: 'safety',      name: 'Безопасность',    items: ['street_safety_day', 'street_safety_night']},
  {key: 'lighting',    name: 'Освещение',       items: ['lighting_street']},
  {key: 'ecology',     name: 'Экология',        items: ['air_quality', 'green_space']}
];

/* Подписи пунктов — для таблицы и экспорта. */
const ITEM_LABELS = {
  bus_service: 'Автобусы',
  tram_service: 'Трамваи и троллейбусы',
  stop_condition: 'Остановки',
  road_pavement: 'Проезжая часть',
  sidewalk: 'Тротуары',
  courtyard: 'Двор',
  park: 'Парки',
  park_capacity: 'Места для отдыха',
  street_safety_day: 'Безопасность днём',
  street_safety_night: 'Безопасность ночью',
  lighting_street: 'Освещение улиц',
  air_quality: 'Качество воздуха',
  green_space: 'Зелёные насаждения'
};

const ALL_ITEM_KEYS = DIRECTIONS.flatMap(direction => direction.items);

const districts = ['Волжский', 'Октябрьский', 'Фрунзенский', 'Ленинский', 'Заводской', 'Кировский'];
const ageGroups = [['14–17', 14, 17], ['18–24', 18, 24], ['25–34', 25, 34], ['35–44', 35, 44], ['45–54', 45, 54], ['55–64', 55, 64], ['65+', 65, 100]];

const loginView = document.querySelector('#loginView');
const dashboardView = document.querySelector('#dashboardView');
const loginMessage = document.querySelector('#loginMessage');

let allRows = [];
let charts = {};
let currentPage = 1;
let activeSettings = 'topics';

const prefs = JSON.parse(localStorage.getItem('sarAdminChartSettings') || '{}');

/* ---------------------------------------------------------------- Статус и ошибки */

function setSystemStatus(text, type = 'info') {
  const box = document.querySelector('#systemStatus');
  const badge = document.querySelector('#systemStatusBadge');
  box.textContent = text;
  badge.textContent = type === 'ok' ? 'Готово' : type === 'error' ? 'Ошибка' : 'Проверка';
  badge.className = `status-badge status-${type}`;
}

function describeError(error) {
  const msg = String(error.message || error);
  if (msg.includes('401') || msg.includes('JWT')) return 'Сессия истекла. Войдите снова.';
  if (msg.includes('403')) return 'Доступ запрещён RLS. Проверьте UUID в public.admin_users.';
  if (msg.includes('404')) return 'Таблица или Data API недоступны.';
  if (msg.includes('PGRST204')) return 'В таблице нет одной из новых колонок. Выполните supabase-migration-v2.sql.';
  return msg;
}

function clearSession() {
  localStorage.removeItem('sarAdminAccessToken');
  localStorage.removeItem('sarAdminRefreshToken');
  localStorage.removeItem('sarAdminUserId');
  dashboardView.classList.add('hidden');
  loginView.classList.remove('hidden');
}

async function refreshSession() {
  const refresh = localStorage.getItem('sarAdminRefreshToken');
  if (!refresh) return false;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: {apikey: SUPABASE_KEY, 'Content-Type': 'application/json'},
    body: JSON.stringify({refresh_token: refresh})
  });
  if (!r.ok) return false;
  const d = await r.json();
  localStorage.setItem('sarAdminAccessToken', d.access_token);
  if (d.refresh_token) localStorage.setItem('sarAdminRefreshToken', d.refresh_token);
  return true;
}

async function api(path, retry = true) {
  const token = localStorage.getItem('sarAdminAccessToken');
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: {...HEADERS, ...(token ? {Authorization: `Bearer ${token}`} : {})}
  });
  if (r.status === 401 && retry && await refreshSession()) return api(path, false);
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
}

async function login(email, password) {
  const r = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {apikey: SUPABASE_KEY, 'Content-Type': 'application/json'},
    body: JSON.stringify({email, password})
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.msg || d.message || 'Не удалось войти');
  localStorage.setItem('sarAdminAccessToken', d.access_token);
  localStorage.setItem('sarAdminRefreshToken', d.refresh_token);
  localStorage.setItem('sarAdminUserId', d.user.id);
  await showDashboard();
}

/* ---------------------------------------------------------------- Фильтры */

function ageGroup(age) {
  const n = Number(age);
  return ageGroups.find(([, min, max]) => n >= min && n <= max)?.[0] || 'Не указано';
}

function selectedDistricts() {
  return [...document.querySelectorAll('#districtFilter input:checked')].map(input => input.value);
}

function filteredRows() {
  const period = document.querySelector('#periodFilter').value;
  const gender = document.querySelector('#genderFilter').value;
  const age = document.querySelector('#ageFilter').value;
  const selected = selectedDistricts();
  const now = Date.now();
  const from = document.querySelector('#dateFrom').value;
  const to = document.querySelector('#dateTo').value;

  return allRows.filter(row => {
    const date = new Date(row.created_at);
    const districtOk = !selected.length || selected.includes(row.district);
    const genderOk = gender === 'all' || row.gender === gender;
    const group = ageGroup(row.age);
    const ageOk = age === 'all' || group === ageGroups.find(([label]) => label.replace('–', '-') === age)?.[0];

    let periodOk = true;
    if (period === '7' || period === '30') periodOk = date >= new Date(now - Number(period) * 86400000);
    if (period === 'custom') {
      periodOk = (!from || date >= new Date(`${from}T00:00:00`)) && (!to || date <= new Date(`${to}T23:59:59`));
    }
    return districtOk && genderOk && ageOk && periodOk;
  });
}

/* ---------------------------------------------------------------- Средние */

function mean(values) {
  const good = values.filter(Number.isFinite);
  return good.length ? good.reduce((a, b) => a + b, 0) / good.length : null;
}

/* Оценка из строки базы. NULL (ответ «не пользуюсь») не должен стать нулём:
   Number(null) === 0, и это занизило бы средние. */
function toScore(value) {
  if (value === null || value === undefined || value === '') return NaN;
  return Number(value);
}

/* Оценка ответа по направлению: среднее его пунктов. */
function directionScore(row, direction) {
  return mean(direction.items.map(key => toScore(row[key])));
}

/* Общая оценка ответа: среднее всех 13 пунктов, которые он заполнил. */
function avg(row) {
  return mean(ALL_ITEM_KEYS.map(key => toScore(row[key])));
}

/* Средняя оценка направления по выборке (только по тем, кто на него ответил). */
function directionMean(rows, direction) {
  return mean(rows.map(row => directionScore(row, direction)));
}

/* Средний индекс по выборке — среднее по направлениям, у которых есть данные. */
function overallMean(rows) {
  return mean(DIRECTIONS.map(direction => directionMean(rows, direction)));
}

function makeDateMap(rows) {
  const map = {};
  rows.forEach(row => {
    const day = new Date(row.created_at).toLocaleDateString('ru-RU');
    (map[day] ??= []).push(row);
  });
  return Object.entries(map).sort((a, b) => new Date(a[0]) - new Date(b[0]));
}

/* ---------------------------------------------------------------- Графики */

function chartOptions(type, key) {
  const p = prefs[key] || {};
  const trend = key === 'trend';
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {display: p.legend !== 'none', position: p.legend === 'bottom' ? 'bottom' : 'top', labels: {color: 'rgba(20,33,29,.65)'}},
      tooltip: {callbacks: {label: c => `${c.dataset.label || c.label}: ${c.formattedValue}`}}
    },
    scales: (type === 'doughnut' || type === 'polarArea') ? {} : {
      x: {ticks: {color: 'rgba(20,33,29,.55)'}, grid: {display: false}},
      y: trend
        ? {beginAtZero: true, position: 'left', ticks: {precision: 0, color: 'rgba(20,33,29,.55)'}, grid: {color: p.grid === false ? 'transparent' : 'rgba(20,33,29,.1)'}}
        : {beginAtZero: true, ticks: {precision: key === 'age' ? 0 : undefined, color: 'rgba(20,33,29,.55)'}, grid: {color: p.grid === false ? 'transparent' : 'rgba(20,33,29,.1)'}},
      y1: trend
        ? {beginAtZero: true, min: 1, max: 5, position: 'right', grid: {drawOnChartArea: false}, ticks: {color: '#2f7d5b'}}
        : {display: false}
    }
  };
}

const valueLabelsPlugin = {
  id: 'valueLabels',
  afterDatasetsDraw(chart) {
    const p = prefs[chart.canvas.dataset.chartKey] || {};
    if (!p.values) return;
    const {ctx} = chart;
    ctx.save();
    ctx.fillStyle = '#14211d';
    ctx.font = '11px Manrope, sans-serif';
    ctx.textAlign = 'center';
    chart.data.datasets.forEach((dataset, index) => {
      chart.getDatasetMeta(index).data.forEach((element, i) => {
        const value = dataset.data[i];
        if (value == null) return;
        const text = typeof value === 'number'
          ? (Number.isInteger(value) ? String(value) : Number(value).toFixed(1).replace('.', ','))
          : value;
        const pos = element.tooltipPosition();
        ctx.fillText(text, pos.x, pos.y - 8);
      });
    });
    ctx.restore();
  }
};

function draw(id, type, data, key) {
  const canvas = document.querySelector(`#${id}`);
  const empty = document.querySelector(`[data-empty="${key}"]`);
  const enough = filteredRows().length >= 5;
  canvas.dataset.chartKey = key;
  canvas.style.display = enough ? 'block' : 'none';
  empty.classList.toggle('visible', !enough);
  if (charts[key]) charts[key].destroy();
  if (!enough) return;

  const p = prefs[key] || {};
  const allowedTypes = key === 'gender' ? ['doughnut', 'polarArea'] : key === 'trend' ? ['line', 'bar'] : ['bar', 'line'];
  const currentType = p.type && allowedTypes.includes(p.type) ? p.type : type;
  const tint = p.color || '#14211d';

  data.datasets.forEach(dataset => {
    if (dataset.backgroundColor === '#fff' || dataset.backgroundColor === '#ffffff') {
      dataset.backgroundColor = currentType === 'line' ? `${tint}33` : tint;
    }
    if (dataset.borderColor === '#fff' || dataset.borderColor === '#ffffff') dataset.borderColor = tint;
  });

  charts[key] = new Chart(canvas, {type: currentType, data, options: chartOptions(currentType, key), plugins: [valueLabelsPlugin]});
}

function renderCharts(rows) {
  const dateRows = makeDateMap(rows);

  /* Динамика: число ответов и средняя оценка по дням. */
  draw('trendChart', 'line', {
    labels: dateRows.map(([day]) => day),
    datasets: [
      {
        label: 'Ответов',
        data: dateRows.map(([, group]) => group.length),
        borderColor: '#14211d',
        backgroundColor: 'rgba(20,33,29,.12)',
        tension: .35,
        yAxisID: 'count'
      },
      {
        label: 'Средняя оценка',
        data: dateRows.map(([, group]) => mean(group.map(avg))),
        borderColor: '#2f7d5b',
        tension: .35,
        yAxisID: 'y1'
      }
    ]
  }, 'trend');

  /* Средние по направлениям. */
  draw('topicsChart', 'bar', {
    labels: DIRECTIONS.map(direction => direction.name),
    datasets: [{
      label: 'Средняя оценка',
      data: DIRECTIONS.map(direction => directionMean(rows, direction)),
      backgroundColor: '#14211d',
      borderRadius: 8
    }]
  }, 'topics');

  /* Сравнение районов. */
  const byDistrict = {};
  rows.forEach(row => (byDistrict[row.district] ??= []).push(row));
  const districtPairs = Object.entries(byDistrict)
    .map(([name, group]) => [name, overallMean(group)])
    .filter(([, value]) => value !== null)
    .sort((a, b) => b[1] - a[1]);

  draw('districtsChart', 'bar', {
    labels: districtPairs.map(([name]) => name),
    datasets: [{
      label: 'Средняя оценка',
      data: districtPairs.map(([, value]) => value),
      backgroundColor: '#2f7d5b',
      borderRadius: 8
    }]
  }, 'districts');

  /* Пол. */
  const genders = ['Мужской', 'Женский'];
  draw('genderChart', 'doughnut', {
    labels: genders,
    datasets: [{
      label: 'Ответы',
      data: genders.map(g => rows.filter(r => r.gender === g).length),
      backgroundColor: ['#14211d', '#2f7d5b'],
      borderColor: '#ffffff',
      borderWidth: 4
    }]
  }, 'gender');

  /* Возраст. */
  draw('ageChart', 'bar', {
    labels: ageGroups.map(([label]) => label),
    datasets: [{
      label: 'Ответы',
      data: ageGroups.map(([label]) => rows.filter(r => ageGroup(r.age) === label).length),
      backgroundColor: '#7c6bc4',
      borderRadius: 8
    }]
  }, 'age');
}

/* ---------------------------------------------------------------- KPI и таблица */

function periodRows() {
  const period = document.querySelector('#periodFilter').value;
  const now = Date.now();
  const from = document.querySelector('#dateFrom').value;
  const to = document.querySelector('#dateTo').value;
  return allRows.filter(row => {
    const date = new Date(row.created_at);
    if (period === '7') return date >= new Date(now - 7 * 86400000);
    if (period === '30') return date >= new Date(now - 30 * 86400000);
    if (period === 'custom') return (!from || date >= new Date(`${from}T00:00:00`)) && (!to || date <= new Date(`${to}T23:59:59`));
    return true;
  });
}

function renderKpis(rows) {
  document.querySelector('#kpiTotal').textContent = allRows.length.toLocaleString('ru-RU');
  document.querySelector('#kpiPeriod').textContent = periodRows().length.toLocaleString('ru-RU');

  const average = overallMean(rows);
  document.querySelector('#kpiAverage').textContent = average === null ? '—' : average.toFixed(1).replace('.', ',');

  const byDistrict = {};
  rows.forEach(r => (byDistrict[r.district] ??= []).push(r));

  const ranked = Object.entries(byDistrict)
    .map(([name, group]) => [name, overallMean(group)])
    .filter(([, value]) => value !== null)
    .sort((a, b) => b[1] - a[1]);

  const best = ranked[0];
  const worst = ranked[ranked.length - 1];
  document.querySelector('#kpiBest').textContent = best ? `${best[0]} · ${best[1].toFixed(1).replace('.', ',')}` : '—';
  document.querySelector('#kpiWorst').textContent = worst ? `${worst[0]} · ${worst[1].toFixed(1).replace('.', ',')}` : '—';
}

function renderTable(rows) {
  const pageRows = rows.slice((currentPage - 1) * 10, currentPage * 10);

  document.querySelector('#recentRows').innerHTML = pageRows.map(row => {
    const cells = DIRECTIONS.map(direction => {
      const value = directionScore(row, direction);
      return `<td>${value === null ? '—' : value.toFixed(1).replace('.', ',')}</td>`;
    }).join('');
    return `<tr><td>${new Date(row.created_at).toLocaleDateString('ru-RU')}</td>` +
           `<td>${row.district}</td><td>${row.gender}</td><td>${ageGroup(row.age)}</td>${cells}</tr>`;
  }).join('');

  /* Заголовки строятся из тех же DIRECTIONS, чтобы таблица и график не расходились. */
  const head = document.querySelector('#recentHead');
  if (head) {
    head.innerHTML = '<tr><th>Дата</th><th>Район</th><th>Пол</th><th>Возрастная группа</th>' +
      DIRECTIONS.map(direction => `<th>${direction.name}</th>`).join('') + '</tr>';
  }

  const pages = Math.max(1, Math.ceil(rows.length / 10));
  document.querySelector('#pageLabel').textContent = `${Math.min(currentPage, pages)} / ${pages}`;
  document.querySelector('#prevPage').disabled = currentPage <= 1;
  document.querySelector('#nextPage').disabled = currentPage >= pages;
}

function render() {
  const rows = filteredRows();
  const label = document.querySelector('#adminFilterLabel');
  if (label) label.textContent = `${rows.length} ответов`;
  renderKpis(rows);
  renderCharts(rows);
  renderTable(rows);
  setSystemStatus(`Подключение работает. Загружено ответов: ${allRows.length}. В текущей выборке: ${rows.length}.`, 'ok');
}

function buildDistricts() {
  document.querySelector('#districtFilter').innerHTML = districts
    .map(d => `<label><input type="checkbox" value="${d}">${d}</label>`).join('');
  document.querySelectorAll('#districtFilter input').forEach(i =>
    i.addEventListener('change', () => { currentPage = 1; render(); }));
}

/* ---------------------------------------------------------------- Настройки графиков */

function openSettings(key) {
  activeSettings = key;
  document.querySelector('#settingsOverlay').classList.add('open');

  document.querySelector('#settingChart').innerHTML =
    ['trend', 'topics', 'districts', 'gender', 'age'].map(k => `<option value="${k}">${k}</option>`).join('');
  document.querySelector('#settingChart').value = key;

  const typeOptions = key === 'gender'
    ? [['doughnut', 'Кольцо'], ['polarArea', 'Область']]
    : key === 'trend'
      ? [['line', 'Линия'], ['bar', 'Столбцы']]
      : [['bar', 'Столбцы'], ['line', 'Линия']];

  document.querySelector('#settingType').innerHTML =
    typeOptions.map(([value, label]) => `<option value="${value}">${label}</option>`).join('');

  const p = prefs[key] || {};
  document.querySelector('#settingType').value = typeOptions.some(([value]) => value === p.type) ? p.type : typeOptions[0][0];
  document.querySelector('#settingValues').checked = Boolean(p.values);
  document.querySelector('#settingLegend').value = p.legend || 'top';
  document.querySelector('#settingGrid').checked = p.grid !== false;
  document.querySelector('#settingColor').value = p.color || '#14211d';
}

function saveSettings() {
  const key = document.querySelector('#settingChart').value;
  prefs[key] = {
    type: document.querySelector('#settingType').value,
    values: document.querySelector('#settingValues').checked,
    legend: document.querySelector('#settingLegend').value,
    grid: document.querySelector('#settingGrid').checked,
    color: document.querySelector('#settingColor').value
  };
  localStorage.setItem('sarAdminChartSettings', JSON.stringify(prefs));
  activeSettings = key;
  document.querySelector('#settingsOverlay').classList.remove('open');
  render();
}

/* ---------------------------------------------------------------- Экспорт */

function exportRows(format) {
  const rows = filteredRows();
  if (!rows.length) { setSystemStatus('Нет ответов для выгрузки.', 'error'); return; }

  const data = rows.map(row => {
    const out = {
      'Дата': new Date(row.created_at).toLocaleString('ru-RU'),
      'Район': row.district,
      'Пол': row.gender,
      'Возрастная_группа': ageGroup(row.age)
    };
    DIRECTIONS.forEach(direction => {
      ALL_ITEM_KEYS_SET(direction).forEach(key => { out[ITEM_LABELS[key]] = row[key] ?? ''; });
    });
    out['Индекс'] = (() => {
      const value = overallMean([row]);
      return value === null ? '' : value.toFixed(2).replace('.', ',');
    })();
    return out;
  });

  if (format === 'xlsx') {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(data), 'Ответы');
    XLSX.writeFile(book, 'saratov-survey-responses.xlsx');
    return;
  }

  const keys = Object.keys(data[0]);
  const csv = [keys.join(';'), ...data.map(row =>
    keys.map(k => `"${String(row[k] ?? '').replaceAll('"', '""')}"`).join(';'))].join('\r\n');
  const blob = new Blob(['\ufeff' + csv], {type: 'text/csv;charset=utf-8'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'saratov-survey-responses.csv';
  a.click();
  URL.revokeObjectURL(a.href);
}

function ALL_ITEM_KEYS_SET(direction) { return direction.items; }

/* ---------------------------------------------------------------- Загрузка */

async function loadResponses() {
  setSystemStatus('Проверяю права администратора…');
  try {
    const admins = await api('admin_users?select=user_id');
    if (!admins.length) throw new Error('Ваш пользователь не добавлен в public.admin_users');

    const columns = ['id', 'gender', 'age', 'district', 'created_at', 'questionnaire_version', ...ALL_ITEM_KEYS].join(',');
    allRows = await api(`survey_responses?select=${columns}&order=created_at.desc`);
    render();
  } catch (e) {
    console.error(e);
    setSystemStatus(describeError(e), 'error');
  }
}

async function showDashboard() {
  loginView.classList.add('hidden');
  dashboardView.classList.remove('hidden');
  buildDistricts();
  await loadResponses();
}

/* ---------------------------------------------------------------- События */

document.querySelector('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  loginMessage.textContent = 'Выполняю вход…';
  try {
    await login(document.querySelector('#loginEmail').value, document.querySelector('#loginPassword').value);
  } catch (error) {
    loginMessage.textContent = describeError(error);
    loginMessage.style.color = '#b02a2a';
  }
});

document.querySelector('#logoutButton').addEventListener('click', clearSession);

document.querySelector('#periodFilter').addEventListener('change', () => {
  const custom = document.querySelector('#periodFilter').value === 'custom';
  document.querySelector('#dateFrom').classList.toggle('hidden', !custom);
  document.querySelector('#dateTo').classList.toggle('hidden', !custom);
  currentPage = 1;
  render();
});

['#genderFilter', '#ageFilter', '#dateFrom', '#dateTo'].forEach(selector =>
  document.querySelector(selector).addEventListener('change', () => { currentPage = 1; render(); }));

document.querySelector('#resetFilters').addEventListener('click', () => {
  document.querySelector('#periodFilter').value = 'all';
  document.querySelector('#genderFilter').value = 'all';
  document.querySelector('#ageFilter').value = 'all';
  document.querySelector('#dateFrom').value = '';
  document.querySelector('#dateTo').value = '';
  document.querySelectorAll('#districtFilter input').forEach(i => { i.checked = false; });
  currentPage = 1;
  render();
});

document.querySelector('#prevPage').addEventListener('click', () => {
  if (currentPage > 1) { currentPage--; renderTable(filteredRows()); }
});

document.querySelector('#nextPage').addEventListener('click', () => {
  if (currentPage < Math.ceil(filteredRows().length / 10)) { currentPage++; renderTable(filteredRows()); }
});

/* Делегирование клика: кнопки настроек есть у каждого графика. */
document.addEventListener('click', event => {
  const button = event.target.closest('.chart-settings');
  if (button) { event.preventDefault(); openSettings(button.dataset.chart); }
});

document.querySelector('#applySettings').addEventListener('click', saveSettings);
document.querySelector('#closeSettings').addEventListener('click', () => document.querySelector('#settingsOverlay').classList.remove('open'));
document.querySelector('#cancelSettings').addEventListener('click', () => document.querySelector('#settingsOverlay').classList.remove('open'));
document.querySelector('#settingsOverlay').addEventListener('click', event => {
  if (event.target.id === 'settingsOverlay') event.currentTarget.classList.remove('open');
});

document.querySelector('#csvExport').addEventListener('click', () => exportRows('csv'));
document.querySelector('#xlsxExport').addEventListener('click', () => exportRows('xlsx'));

/* ============================================================================
   ВРЕМЕННЫЙ ОТЛАДОЧНЫЙ РЕЖИМ — удалить после проверки адаптива.
   Адрес admin.html?__audit=1 открывает панель на выдуманных ответах, не
   обращаясь к Supabase. Нужен, чтобы проверять вёрстку без реальной базы.
   ============================================================================ */
if (new URLSearchParams(location.search).get('__audit') === '1') {
  (function auditMode() {
    const DIRS = [
      ['Транспорт', ['bus_service', 'tram_service', 'stop_condition']],
      ['Дороги', ['road_pavement', 'sidewalk']],
      ['Благоустройство', ['courtyard', 'park', 'park_capacity']],
      ['Безопасность', ['street_safety_day', 'street_safety_night']],
      ['Освещение', ['lighting_street']],
      ['Экология', ['air_quality', 'green_space']]
    ];
    const KEYS = DIRS.flatMap(([, items]) => items);
    const DISTRICTS = ['Волжский', 'Октябрьский', 'Фрунзенский', 'Ленинский', 'Заводской', 'Кировский'];
    const rows = [];
    for (let i = 0; i < 22; i++) {
      const row = {
        id: 'demo-' + i,
        gender: i % 2 ? 'Мужской' : 'Женский',
        age: 16 + (i * 7) % 60,
        district: DISTRICTS[i % DISTRICTS.length],
        created_at: new Date(Date.now() - i * 1.7 * 86400000).toISOString(),
        questionnaire_version: 2
      };
      KEYS.forEach((key, j) => { row[key] = 1 + ((i + j * 3) % 5); });
      rows.push(row);
    }
    loginView.classList.add('hidden');
    dashboardView.classList.remove('hidden');
    buildDistricts();
    allRows = rows;
    render();
    setSystemStatus('Отладочный режим: 22 выдуманных ответа, Supabase не используется.', 'ok');
  })();
} else if (localStorage.getItem('sarAdminAccessToken')) showDashboard();
