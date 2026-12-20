// Медкарта — интерфейс без сборки и без фреймворка: браузер умеет всё нужное
// (ES-модули, WebCrypto, IndexedDB, service worker). Такой каркас ставится
// одной папкой, не тянет toolchain и не требует npm.

import { buildAliasMap } from './src/aliases.js';
import { BY_ID } from './src/analytes.js';
import { parseBlank } from './src/blank.js';
import { createVault, openVault, exportBackup, importBackup } from './src/crypto/vault.js';
import { applyValueEdit } from './src/edit.js';
import { labOptions, normalizeLab } from './src/labs.js';
import { formatGuess, lostCommaHint } from './src/plausible.js';
import { detectReportKind } from './src/report-kind.js';
import { entitlements, trialState, verifyLicense } from './src/license.js';
import { CONFIG } from './src/config.js';
import { BELARUS_CALENDAR, ageLabel, buildSchedule } from './src/vaccines.js';
import { explainDocument, summaryLine } from './src/interpretation.js';
import { DOC_KINDS, needsMeasurements, kindName, kindShort } from './src/doc-kind.js';
import { BLOOD_GROUPS, RH, normalizeSos, sosIsFilled, sosLines, sosText } from './src/sos.js';
import { courseLine, groupCourses } from './src/meds.js';
import { calendarItems, groupByDate, monthGrid, monthTitle } from './src/calendar.js';
import { filterDocuments, filterSummary } from './src/doc-search.js';
import { answer as assistantAnswer } from './src/assistant.js';
import { formatReminder } from './src/reminder-text.js';
import { manualMeasurement } from './src/manual.js';
import {
  PHOTO_LEVEL_TEXT,
  assessPhoto,
  laplacianVariance,
  paperShareOf,
} from './src/photo-quality.js';
import { buildReminders } from './src/reminders.js';
import { searchAnalytes } from './src/search.js';
import { buildChart } from './src/chart.js';
import { createStore } from './src/store/index.js';
import { createIdbStorage } from './src/store/idb.js';
import { buildSummary, summaryIsEmpty } from './src/summary.js';
import { summaryDocument, summaryMarkup } from './src/summary-html.js';

// Браузерный KDF: WebCrypto не умеет ни scrypt, ни Argon2id без WASM.
// PBKDF2-SHA256 на 600 000 итераций — осознанный компромисс до libsodium.
const KDF = { name: 'pbkdf2', iterations: 600000 };
const ENVELOPE_KEY = 'vault:envelope';

const state = {
  storage: null,
  vault: null,
  store: null,
  profiles: [],
  profile: null,
  parsed: null,
  seriesAnalyte: null,
  summaryDocs: [],
  summarySelected: null,
  summaryPeriod: '12',
  summaryVaccinations: [],
  summarySos: null,
  docId: null,
  editingDocId: null,
  docKindFilter: 'all',
  searchQuery: '',
  favoritesOnly: false,
  license: null,
  trial: null,
  ents: null,
  aliases: [],
  aliasMap: null,
  events: [],
  intervals: {},
};

const $ = (id) => document.getElementById(id);
const FLAG_TEXT = { normal: 'норма', high: 'выше', low: 'ниже', abnormal: 'вне нормы', unknown: '—' };
const TREND_TEXT = { up: 'рост', down: 'снижение', flat: 'без изменений' };

// Навигация: 4 вкладки внизу, вложенные экраны — со стрелкой «назад» в шапке.
const TAB_SCREENS = new Set(['history', 'health', 'summary', 'settings']);
const BACK_TARGET = {
  add: 'history',
  review: 'add',
  doc: 'history',
  manual: 'add',
  vaccines: 'health',
  meds: 'health',
  calendar: 'health',
  sos: 'health',
  events: 'health',
  paywall: 'settings',
  profiles: 'history',
};

function show(screen) {
  for (const section of document.querySelectorAll('.screen')) section.hidden = true;
  $(`screen-${screen}`).hidden = false;

  const authed = Boolean(state.store);
  const isTab = TAB_SCREENS.has(screen);

  $('tabbar').hidden = !authed || !isTab;
  $('btn-lock').hidden = !authed;
  $('btn-back-top').hidden = !(screen in BACK_TARGET);
  // На пустой истории кнопку «+» прячем: там крупная кнопка «Добавить первый анализ».
  $('btn-add-doc').hidden = !(screen === 'history' && state.profile && !state.historyEmpty);

  const chip = $('btn-to-profiles');
  if (chip) {
    chip.hidden = !authed;
    chip.textContent = `${state.profile?.label ?? 'Профиль'} ▾`;
  }

  for (const tab of document.querySelectorAll('#tabbar .tab')) {
    tab.classList.toggle('on', tab.dataset.tab === screen);
  }

  if (screen === 'health') renderHealth();
  window.scrollTo({ top: 0 });
}

/** Карточки раздела «Здоровье» с живыми счётчиками. */
async function renderHealth() {
  if (!state.store || !state.profile) return;
  try {
    const [vaccinations, events] = await Promise.all([
      state.store.listVaccinations(state.profile.id),
      state.store.listEvents(state.profile.id),
    ]);
    const schedule = buildSchedule({ birthDate: profileBirthDate(), records: vaccinations });
    const overdue = schedule.items.filter((item) => item.status === 'overdue').length;
    $('health-vaccines-sub').textContent = overdue
      ? `просрочено: ${overdue} · сделано ${schedule.counts.done ?? 0} из ${schedule.items.length}`
      : `сделано ${schedule.counts.done ?? 0} из ${schedule.items.length}`;
    const active = groupCourses(events).active.length;
    $('health-meds-sub').textContent = active ? `принимаю сейчас: ${active}` : 'курсов нет';
  } catch {
    // счётчики — не критично для входа в раздел
  }
}

function setError(id, message) {
  const el = $(id);
  if (!message) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.hidden = false;
  el.textContent = message;
}

function todayIso() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function fmtDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** ISO-момент → значение для <input type="date"> (местное, без сдвига часового пояса). */
function toDateInput(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Значение для показа: каноническое хранится с полной точностью, округляем только здесь. */
function fmtValue(value, analyteId) {
  if (typeof value === 'string') return value; // качественный показатель: «отрицательно»
  if (value == null || !Number.isFinite(Number(value))) return '—';
  const decimals = BY_ID.get(analyteId)?.decimals;
  const digits = Number.isInteger(decimals) ? decimals : 2;
  return String(Number(Number(value).toFixed(digits)));
}

// ---------------------------------------------------------------- питание

let lockMode = 'login';
let hasEnvelope = false;

/** Два состояния первого экрана: «создать» (новый человек) и «войти» (уже есть). */
function setLockMode(mode) {
  lockMode = mode;
  const register = mode === 'register';

  $('passphrase2-wrap').hidden = !register;
  $('understand-wrap').hidden = !register;
  $('pass-label').textContent = register ? 'Придумайте фразу' : 'Парольная фраза';
  $('passphrase').setAttribute('autocomplete', register ? 'new-password' : 'current-password');
  $('btn-submit').textContent = register ? 'Создать хранилище' : 'Войти';

  $('auth-title').textContent = register ? 'Ваши анализы под рукой' : 'С возвращением';
  $('auth-sub').textContent = register
    ? 'Сфотографируйте бланк — получите историю. Данные остаются на телефоне.'
    : 'Введите фразу, которой зашифрована ваша история.';
  $('auth-benefits').hidden = !register;

  // Ссылка-переключатель нужна только когда хранилища нет: иначе «создать новое»
  // затёрло бы старое вместе с данными.
  const switchBtn = $('btn-switch-mode');
  switchBtn.hidden = mode === 'login' && hasEnvelope;
  switchBtn.textContent = register ? 'У меня уже есть хранилище' : 'У меня нет хранилища — создать';

  $('lock-hint').textContent = register
    ? 'Запомните фразу: восстановить её нельзя даже нам.'
    : '';
  setError('lock-error', null);
}

async function boot() {
  state.storage = await createIdbStorage();

  const envelope = await state.storage.get(ENVELOPE_KEY);
  hasEnvelope = Boolean(envelope);
  // Есть хранилище — по умолчанию «Войти». Нет — «Создать», но переключиться
  // можно всегда: человек мог очистить браузер и хочет войти в старое.
  setLockMode(envelope ? 'login' : 'register');

  $('doc-date').value = todayIso();
  $('lab-options').innerHTML = labOptions()
    .map((label) => `<option value="${escapeHtml(label)}"></option>`)
    .join('');
  $('version').textContent = 'Медкарта, версия ядра 0.3 · данные только на этом устройстве';

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => reg.update()).catch(() => {});
  }
  show('lock');
}

async function openWithVault(vault) {
  state.vault = vault;
  state.store = createStore(vault, state.storage);
  state.aliases = await state.store.getAliases();
  state.aliasMap = buildAliasMap(state.aliases);
  state.intervals = await state.store.getIntervals();
  state.events = await state.store.listEvents();
  await refreshLicense();
  await renderProfiles();
  show('profiles');
}

// ---------------------------------------------------------------- лицензия
//
// Код покупки проверяется офлайн по подписи Ed25519 (см. src/license.js).
// Пробный период стартует при первом запуске: 14 дней или 20 документов.
// При истечении человек НЕ теряет данные — только добавление нового и OCR.

const LICENSE_KEY = 'medcard:license';
const TRIAL_KEY = 'medcard:trial-start';

async function refreshLicense() {
  const code = localStorage.getItem(LICENSE_KEY) ?? '';
  let license = null;

  if (code) {
    const verified = await verifyLicense(code);
    if (verified.valid) license = verified;
  }

  let startedAt = localStorage.getItem(TRIAL_KEY);
  if (!startedAt) {
    startedAt = new Date().toISOString();
    localStorage.setItem(TRIAL_KEY, startedAt);
  }

  const profiles = await state.store.listProfiles();
  const documents = await state.store.listDocuments();
  const trial = trialState({ startedAt, documentsCount: documents.length });

  state.license = license;
  state.trial = trial;
  state.ents = entitlements({
    license,
    trial,
    profilesCount: profiles.length,
    documentsCount: documents.length,
    beta: CONFIG.BETA,
  });

  return state.ents;
}

function planText() {
  if (!state.ents) return 'Проверяю…';
  if (state.ents.plan === 'beta') return `Бета-тест ${CONFIG.VERSION}: всё открыто`;
  if (state.ents.pro) return `Полная версия: ${state.ents.reason}`;
  if (state.ents.plan === 'trial') return `Пробный период: ${state.ents.reason.replace('пробный период: ', '')}`;
  return 'Бесплатный план: 1 профиль, 20 документов';
}

async function openPaywall() {
  setError('paywall-error', null);
  $('license-code').value = localStorage.getItem(LICENSE_KEY) ?? '';
  await refreshLicense();

  const status = [];
  status.push(planText());
  if (!state.ents?.pro) status.push('В пробном периоде доступно всё, дальше — по лимитам.');
  $('paywall-status').textContent = status.join(' · ');

  $('license-info').textContent = state.license
    ? `Активен код: ${state.license.plan === 'subscription' ? `подписка до ${state.license.until}` : 'навсегда'}${state.license.name ? ` · ${state.license.name}` : ''}`
    : 'Кода пока нет.';

  show('paywall');
}

$('btn-open-paywall').addEventListener('click', openPaywall);
// В бете покупка не нужна: прячем вход, чтобы не путать тестировщиков.
if (CONFIG.BETA) $('btn-open-paywall').hidden = true;
$('btn-paywall-back').addEventListener('click', () => show('settings'));

$('btn-activate').addEventListener('click', async () => {
  setError('paywall-error', null);
  const code = $('license-code').value.trim();
  if (!code) {
    setError('paywall-error', 'Вставьте код лицензии');
    return;
  }

  const result = await verifyLicense(code);
  if (!result.valid) {
    setError('paywall-error', `Код не подошёл: ${result.reason}`);
    return;
  }

  localStorage.setItem(LICENSE_KEY, code);
  await refreshLicense();
  await renderProfiles();
  $('plan-status').textContent = planText();
  show('profiles');
});

/** Вход и создание — одна форма, режим решает, что делать. */
async function onSubmitLock(event) {
  event.preventDefault();
  setError('lock-error', null);

  const phrase = $('passphrase').value;
  const submit = $('btn-submit');

  if (lockMode === 'register') {
    if (phrase.length < 8) {
      setError('lock-error', 'Фраза короче 8 символов');
      return;
    }
    if (phrase !== $('passphrase2').value) {
      setError('lock-error', 'Фразы не совпадают');
      return;
    }
    if (!$('understand').checked) {
      setError('lock-error', 'Отметьте, что забытую фразу восстановить нельзя');
      return;
    }

    submit.disabled = true;
    try {
      const vault = await createVault(phrase, { kdf: KDF });
      await state.storage.set(ENVELOPE_KEY, vault.envelope);
      $('passphrase').value = '';
      $('passphrase2').value = '';
      await openWithVault(vault);
    } catch (error) {
      setError('lock-error', error.message);
    } finally {
      submit.disabled = false;
    }
    return;
  }

  submit.disabled = true;
  try {
    const envelope = await state.storage.get(ENVELOPE_KEY);
    if (!envelope) {
      setError('lock-error', 'На этом устройстве хранилища нет — переключитесь на «Создать хранилище»');
      return;
    }
    const vault = await openVault(phrase, envelope);
    $('passphrase').value = '';
    await openWithVault(vault);
  } catch (error) {
    setError('lock-error', error.message);
  } finally {
    submit.disabled = false;
  }
}

function lock() {
  state.vault = null;
  state.store = null;
  state.profiles = [];
  state.profile = null;
  state.parsed = null;
  state.summaryDocs = [];
  state.summarySelected = null;
  state.docId = null;
  $('profile-list').innerHTML = '';
  $('history-docs').innerHTML = '';
  $('series-table').querySelector('tbody').innerHTML = '';
  $('review-table').querySelector('tbody').innerHTML = '';
  $('passphrase').value = '';
  show('lock');
}

// ---------------------------------------------------------------- профили

async function renderProfiles() {
  state.profiles = await state.store.listProfiles();
  const list = $('profile-list');
  list.innerHTML = '';

  // Лимит бесплатного плана: форма добавления прячется, но существующие профили
  // и их данные остаются доступны — человек не теряет ничего, что уже ввёл.
  const canAdd = state.ents ? state.ents.canAddProfile : true;
  const form = $('form-profile');
  const addBtn = $('btn-profile-add');

  if (!canAdd) {
    form.hidden = true;
    addBtn.hidden = true;
    const upsell = document.createElement('div');
    upsell.className = 'card';
    upsell.innerHTML = '<div class="title">Профили сверх лимита</div>'
      + '<div class="sub">В бесплатном плане один профиль. Полная версия снимает ограничение.</div>'
      + '<div class="row"><button class="secondary" data-buy>Полная версия</button></div>';
    upsell.querySelector('[data-buy]').addEventListener('click', openPaywall);
    list.append(upsell);
  } else {
    // Форму показываем по кнопке «Добавить профиль»; при первом запуске
    // (профилей ещё нет) — сразу, чтобы человеку не пришлось искать «+».
    form.hidden = state.profiles.length > 0 && !profileFormOpen;
    addBtn.hidden = state.profiles.length === 0;
  }

  if (!state.profiles.length) {
    const empty = document.createElement('div');
    empty.className = 'card';
    empty.innerHTML = '<div class="title">Профилей пока нет</div><div class="sub">Добавьте первый — например, «Я» или «Мама».</div>';
    list.append(empty);
  }

  for (const profile of state.profiles) {
    const docs = await state.store.listDocuments(profile.id);
    const row = document.createElement('div');
    row.className = 'profile-row';

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'card button-card profile-card';
    open.innerHTML = `
        <span class="profile-meta">
          <b>${escapeHtml(profile.label)}</b>
          <small>${docs.length ? `документов: ${docs.length}` : 'документов пока нет'}</small>
        </span>
        <span class="sub">›</span>`;
    const avatar = document.createElement('span');
    avatar.className = 'avatar';
    avatar.textContent = (profile.label || '?').trim().charAt(0).toUpperCase();
    open.prepend(avatar);
    open.addEventListener('click', () => openProfile(profile));

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'ghost prof-del';
    del.textContent = '×';
    del.title = 'Удалить профиль';
    del.setAttribute('aria-label', `Удалить профиль ${profile.label}`);
    del.addEventListener('click', async () => {
      const tail = docs.length ? ` и его документы (${docs.length})` : '';
      if (!confirm(`Удалить профиль «${profile.label}»${tail}? Другие профили не пострадают.`)) return;
      await state.store.deleteProfile(profile.id);
      if (state.profile?.id === profile.id) state.profile = null;
      await renderProfiles();
    });

    row.append(open, del);
    list.append(row);
  }
}

async function openProfile(profile) {
  state.profile = profile;
  $('history-title').textContent = `История: ${profile.label}`;
  await renderHistory();
  show('history');
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

let profileFormOpen = false;

$('btn-profile-add').addEventListener('click', async () => {
  profileFormOpen = true;
  await renderProfiles();
  $('profile-label').focus();
});

$('btn-profile-add-cancel').addEventListener('click', async () => {
  profileFormOpen = false;
  await renderProfiles();
});

$('form-profile').addEventListener('submit', async (event) => {
  event.preventDefault();
  const label = $('profile-label').value.trim();
  const year = Number($('profile-year').value);
  const first = !state.profiles.length;
  try {
    const profile = await state.store.createProfile({ label, birthYear: Number.isFinite(year) && year ? year : null });
    $('profile-label').value = '';
    $('profile-year').value = '';
    profileFormOpen = false;
    // Первый профиль открываем сразу: человек попадает в историю, а не обратно
    // на почти пустой список.
    if (first) {
      await openProfile(profile);
      return;
    }
    await renderProfiles();
  } catch (error) {
    alert(error.message);
  }
});

// ---------------------------------------------------------------- добавление

$('btn-add-doc').addEventListener('click', async () => {
  await refreshLicense();
  if (!state.ents?.canAddDocument) {
    setError('add-error', null);
    await openPaywall();
    $('paywall-status').textContent = 'Достигнут лимит бесплатного плана. Оформите полную версию — данные никуда не денутся.';
    return;
  }

  $('add-profile-name').textContent = `Профиль: ${state.profile?.label ?? ''}`;
  if (!$('doc-kind').options.length) {
    $('doc-kind').innerHTML = DOC_KINDS.map((k) => `<option value="${k.id}">${k.name}</option>`).join('');
  }
  $('doc-kind').value = 'analysis';
  applyDocKind();
  $('doc-text').value = '';
  $('doc-date').value = todayIso();
  setError('add-error', null);
  show('add');
});

/** Общий финиш разбора: подставить шапку и открыть экран проверки. */
function applyParsed(parsed) {
  const meta = parsed.meta ?? {};
  state.editingDocId = null;
  $('ocr-status').textContent = '';

  // Дату из шапки подставляем только когда она правдоподобна. Реальный случай:
  // в чужом бланке была только дата рождения, и документ уехал на 2002 год —
  // график после этого выглядел сломанным.
  if (meta.date && !meta.suspicious && $('doc-date').value === todayIso()) {
    $('doc-date').value = meta.date;
  }
  if (meta.suspicious) {
    $('ocr-status').textContent = `Дата ${fmtDate(meta.date)} выглядит старой — возможно, это дата рождения или опечатка. Проверьте дату сдачи и поправьте её сами.`;
  } else if (!meta.date && meta.birthDate) {
    $('ocr-status').textContent = 'В бланке нашлась только дата рождения — укажите дату сдачи вручную.';
  }

  if (meta.lab && !$('doc-lab').value.trim()) {
    $('doc-lab').value = normalizeLab(meta.lab.name)?.name ?? meta.lab.name;
  }
  state.parsed = parsed;
  renderReview(parsed);
  show('review');
}

$('btn-parse').addEventListener('click', () => {
  setError('add-error', null);
  const text = $('doc-text').value;
  if (!text.trim()) {
    setError('add-error', 'Вставьте текст бланка');
    return;
  }
  const parsed = parseBlank(text, { aliases: state.aliasMap });
  if (!parsed.measurements.length) {
    const kind = detectReportKind(text);
    setError('add-error', `${kind.title}. ${kind.advice}`);
    return;
  }
  applyParsed(parsed);
});

// ---------------------------------------------------------------- OCR фото
//
// Первое распознавание грузит ~10 МБ данных языка из ./lang и wasm-ядро: это
// один раз на устройство. Дальше service worker отдаёт их из кэша, и OCR идёт
// без сети. Прогресс показываем словами, а не «крутилкой»: на телефоне это
// несколько секунд, и пользователь должен понимать, что идёт работа.
$('btn-ocr').addEventListener('click', async () => {
  setError('add-error', null);
  await refreshLicense();
  if (!state.ents?.canOcr) {
    await openPaywall();
    $('paywall-status').textContent = 'Распознавание фото входит в полную версию. Текст и ручной ввод остаются бесплатными.';
    return;
  }

  // Офлайн без скачанной модели распознавание молча висело бы «Проверяю…»:
  // движок и модели (~40 МБ) берутся из сети при первом запуске.
  if (!navigator.onLine && !(await ocrAssetsCached())) {
    setError('add-error', 'Нет сети, а движок распознавания ещё не скачан. Подключитесь к интернету один раз — дальше распознавание работает офлайн.');
    return;
  }

  if (!photos.length) {
    setError('add-error', 'Сначала добавьте фото бланка');
    return;
  }

  const status = $('ocr-status');
  const button = $('btn-ocr');
  const photo = photos[0];

  // Плохой кадр предупреждаем ДО запуска: OCR на мелком или смазанном фото
  // тратит десятки секунд и почти всегда даёт мусор. Первый клик — предупреждение,
  // второй — осознанное «всё равно попробовать».
  if (photo.quality && photo.quality.ok === false && !photo.quality.confirmed) {
    photo.quality.confirmed = true;
    $('btn-ocr-again').hidden = false;
    status.textContent = photo.quality.hints.join(' ');
    return;
  }

  button.disabled = true;
  status.textContent = 'Готовлю распознавание…';

  try {
    const { prepareForOcr } = await import('./src/ocr/prepare.js');
    const { recognize } = await import('./src/ocr/index.js');

    // Сначала PP-OCR с кириллической моделью: на реальных бланках он узнаёт
    // втрое больше верных полей, чем tesseract. Всё считается в браузере на wasm.
    // Если модели не поднялись (старый телефон без нужного wasm) — тихо
    // переходим на tesseract, чтобы функция не пропала совсем.
    let ocr = null;
    let engine = 'ppocr';
    try {
      const forPpocr = `data:${photo.mime};base64,${photo.data}`;
      status.textContent = 'Распознаю (PP-OCR)…';
      ocr = await recognize({ dataUrl: forPpocr }, { engine: 'ppocr' });
    } catch (ppocrError) {
      engine = 'tesseract';
      const prepared = await prepareForOcr(`data:${photo.mime};base64,${photo.data}`);
      ocr = await recognize(
        { dataUrl: prepared },
        {
          engine: 'tesseract',
          onProgress: (message) => {
            if (message?.status === 'recognizing text') {
              status.textContent = `Распознаю… ${Math.round((message.progress ?? 0) * 100)}%`;
            } else if (message?.status) {
              status.textContent = `Распознаю: ${message.status}…`;
            }
          },
        },
      );
    }

    const { layoutWords } = await import('./src/layout.js');
    const layout = ocr.words.length
      ? layoutWords(ocr.words)
      : { lines: String(ocr.text ?? '').split(/\r?\n/) };

    $('doc-text').value = layout.lines.join('\n');
    status.textContent = `Распознано: ${ocr.words.length} слов. Проверьте текст.`;

    const parsed = parseBlank(layout.lines.join('\n'), { aliases: state.aliasMap });
    if (!parsed.measurements.length) {
      const kind = detectReportKind(layout.lines.join('\n'));
      setError('add-error', `${kind.title}. ${kind.advice}`);
      return;
    }
    applyParsed(parsed);
  } catch (error) {
    status.textContent = '';
    // Текст ошибки приходит из адаптера и уже объясняет причину (нет сервера /
    // движок не загрузился), поэтому не добавляем общих советов.
    setError('add-error', `Распознавание не удалось: ${error.message}`);
  } finally {
    button.disabled = false;
  }
});

function renderReview(parsed) {
  const tbody = $('review-table').querySelector('tbody');
  tbody.innerHTML = '';

  parsed.measurements.forEach((row, index) => {
    const tr = document.createElement('tr');
    if (row.confidence < 0.8) tr.classList.add('low-confidence');
    if (!row.analyteId) tr.classList.add('unknown-analyte');

    const name = row.analyte ? row.analyte.name : `? ${row.nameRaw}`;
    const ref = row.refKind === 'range'
      ? `${row.refLow}–${row.refHigh}`
      : row.refKind === 'max' ? `< ${row.refHigh}`
        : row.refKind === 'min' ? `> ${row.refLow}` : '—';

    // Неизвестная строка: предложить выбрать показатель и запомнить соответствие.
    let lastCell = '<td></td>';
    if (!row.analyteId) {
      const suggestions = searchAnalytes(row.nameRaw, { limit: 8, minScore: 0.25 });
      const options = suggestions
        .map((s) => `<option value="${s.analyte.id}">${escapeHtml(s.analyte.name)}</option>`)
        .join('');
      lastCell = suggestions.length
        ? `<td><select class="map-select" data-row="${index}"><option value="">не знаю</option>${options}</select></td>`
        : '<td><span class="sub">нет похожих</span></td>';
    }

    // Подсказка про потерянную запятую: на реальных фото OCR читает «45,5» как
    // «455». Ничего не исправляем сами — показываем вариант рядом со значением.
    const numeric = Number(row.valueCanonical ?? row.valueNum);
    // В measurement.analyte лежит урезанная копия (id, name, unit) — точность
    // берём из справочника, иначе подсказка молчит.
    const decimals = BY_ID.get(row.analyteId)?.decimals ?? 0;
    const commaHint = Number.isFinite(numeric)
      ? lostCommaHint({ value: numeric, refLow: row.refLow, refHigh: row.refHigh, decimals })
      : null;
    const hintText = commaHint
      ? `может быть ${formatGuess(commaHint.guess, Math.max(1, decimals))}?`
      : '';

    tr.innerHTML = `
      <td>${escapeHtml(name)}${row.confidence < 0.8 ? ' <span class="sub">(сверить)</span>' : ''}</td>
      <td>
        <input data-row="${index}" class="value-input" value="${escapeHtml(row.valueText)}"
          ${hintText ? `title="Возможно, потеряна запятая"` : ''}>
        ${hintText ? `<div class="sub comma-hint">${escapeHtml(hintText)}</div>` : ''}
      </td>
      <td>${escapeHtml(row.unitCanonical ?? row.unitRaw ?? '')}</td>
      <td>${escapeHtml(ref)}</td>
      <td class="flag ${row.flag}">${FLAG_TEXT[row.flag]}</td>
      ${lastCell}`;

    // Флаг пересчитывается сразу при правке значения: пользователь видит
    // последствие своей правки, а не «норму» из распознавания.
    const input = tr.querySelector('input');
    input.addEventListener('input', () => {
      const preview = applyValueEdit(row, input.value);
      const cell = tr.querySelector('.flag');
      cell.className = `flag ${preview.flag}`;
      cell.textContent = FLAG_TEXT[preview.flag];
    });

    tbody.append(tr);
  });
}

$('btn-save-doc').addEventListener('click', async () => {
  const parsed = state.parsed;
  if (!parsed) return;

  const inputs = [...document.querySelectorAll('.value-input')];
  const selects = [...document.querySelectorAll('.map-select')];
  const learned = [];

  const rows = parsed.measurements.map((row, index) => {
    const input = inputs.find((el) => Number(el.dataset.row) === index);
    const valueText = input ? input.value.trim() : row.valueText;

    // Пользователь сопоставил неизвестную строку со справочником — применяем
    // и запоминаем, чтобы в следующий раз эта лаборатория узнавалась сама.
    const select = selects.find((el) => Number(el.dataset.row) === index);
    const mappedId = select?.value;
    if (mappedId && !row.analyteId) {
      const analyte = BY_ID.get(mappedId);
      if (analyte) {
        const remapped = applyValueEdit(
          { ...row, analyteId: analyte.id, analyte, unitCanonical: analyte.unit, valueText: '' },
          valueText,
        );
        learned.push({ name: row.nameRaw, analyteId: analyte.id });
        return remapped;
      }
    }

    return applyValueEdit(row, valueText);
  });

  try {
    // Правка существующего документа: значения меняем на месте, новый документ
    // не создаём — иначе история заполняется дублями одной и той же сдачи.
    if (state.editingDocId) {
      await state.store.updateDocument(state.editingDocId, { measurements: rows });
      for (const item of learned) await state.store.rememberAlias(item.name, item.analyteId);
      const id = state.editingDocId;
      state.editingDocId = null;
      state.parsed = null;
      await renderHistory();
      await openDocument(id);
      show('doc');
      return;
    }

    if (!(await confirmDuplicateDate($('doc-date').value))) return;

    const savedDoc = await state.store.addDocument({
      profileId: state.profile.id,
      measuredAt: $('doc-date').value,
      labId: $('doc-lab').value.trim() || null,
      measurements: rows,
    });
    await attachPhotos(savedDoc.id);

    for (const item of learned) {
      await state.store.rememberAlias(item.name, item.analyteId);
    }
    if (learned.length) {
      state.aliases = await state.store.getAliases();
      state.aliasMap = buildAliasMap(state.aliases);
    }

    state.parsed = null;
    resetHistoryFilters();
    await renderHistory();
    show('history');
  } catch (error) {
    alert(error.message);
  }
});

// ---------------------------------------------------------------- ручной ввод

const manual = { rows: [], selected: null };

function openManual() {
  manual.rows = [];
  manual.selected = null;
  $('manual-search').value = '';
  $('manual-value').value = '';
  $('manual-suggestions').innerHTML = '';
  $('manual-current').hidden = true;
  setError('manual-error', null);
  const lab = $('doc-lab').value.trim();
  $('manual-meta').textContent = `Дата: ${fmtDate($('doc-date').value)}${lab ? ` · ${lab}` : ''}`;
  renderManualRows();
  show('manual');
}

function renderManualRows() {
  const box = $('manual-rows');
  box.innerHTML = '';
  if (!manual.rows.length) {
    box.innerHTML = '<div class="card"><div class="sub">Пока пусто — найдите показатель выше.</div></div>';
    return;
  }
  for (const row of manual.rows) {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <div class="title">${escapeHtml(row.nameRaw)}</div>
      <div class="sub">${escapeHtml(row.valueText)} ${escapeHtml(row.unitCanonical ?? '')} · флаг: ${FLAG_TEXT[row.flag]}</div>`;
    box.append(card);
  }
}

$('btn-manual').addEventListener('click', openManual);
$('btn-manual-back').addEventListener('click', () => show('add'));

$('manual-search').addEventListener('input', () => {
  const query = $('manual-search').value.trim();
  const chips = $('manual-suggestions');
  chips.innerHTML = '';
  manual.selected = null;
  $('manual-current').hidden = true;
  if (query.length < 2) return;

  const found = searchAnalytes(query, { limit: 6 });
  if (!found.length) {
    chips.innerHTML = '<span class="hint">Ничего не нашлось — попробуйте короче</span>';
    return;
  }

  for (const { analyte } of found) {
    const chip = document.createElement('button');
    chip.className = 'chip';
    chip.textContent = analyte.name;
    chip.addEventListener('click', () => {
      manual.selected = analyte;
      $('manual-name').textContent = analyte.name;
      $('manual-unit').value = analyte.unit ?? '';
      $('manual-value').value = '';
      $('manual-current').hidden = false;
      $('manual-value').focus();
    });
    chips.append(chip);
  }
});

$('btn-manual-add').addEventListener('click', () => {
  setError('manual-error', null);
  try {
    const row = manualMeasurement(manual.selected, $('manual-value').value, {
      unit: $('manual-unit').value.trim(),
    });
    manual.rows.push(row);
    $('manual-value').value = '';
    renderManualRows();
  } catch (error) {
    setError('manual-error', error.message);
  }
});

$('btn-manual-save').addEventListener('click', async () => {
  setError('manual-error', null);
  if (!manual.rows.length) {
    setError('manual-error', 'В документе нет ни одного показателя');
    return;
  }
  if (!(await confirmDuplicateDate($('doc-date').value))) return;

  try {
    const savedManual = await state.store.addDocument({
      profileId: state.profile.id,
      measuredAt: $('doc-date').value,
      labId: $('doc-lab').value.trim() || null,
      measurements: manual.rows,
    });
    await attachPhotos(savedManual.id);
    manual.rows = [];
    resetHistoryFilters();
    await renderHistory();
    show('history');
  } catch (error) {
    setError('manual-error', error.message);
  }
});

/** Один и тот же бланк часто фотографируют дважды: предупреждаем, но не запрещаем. */
async function confirmDuplicateDate(dateIso) {
  const sameDate = (await state.store.listDocuments(state.profile.id))
    .filter((doc) => doc.measuredAt.slice(0, 10) === dateIso);
  if (!sameDate.length) return true;
  return confirm(
    `На ${fmtDate(dateIso)} уже есть документ (показателей: ${sameDate[0].measurements.length}). Добавить ещё один?`,
  );
}

// ---------------------------------------------------------------- фото бланка
//
// Снимаем фото, уменьшаем до 1600 px по длинной стороне и держим base64 в памяти
// экрана. На диск уходит только при сохранении и только шифротекстом: страница
// лежит отдельной записью, чтобы история не тянула мегабайты при каждом открытии.

const photos = [];

/** Резкость по уменьшенной копии: считаем быстро и на одном масштабе для всех фото. */
/** Резкость и доля «бумаги» по одной уменьшенной копии: два показателя, один проход. */
function measureFrame(canvas) {
  const w = Math.min(400, canvas.width);
  const h = Math.max(1, Math.round((canvas.height * w) / canvas.width));
  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const ctx = small.getContext('2d');
  ctx.drawImage(canvas, 0, 0, w, h);

  const { data } = ctx.getImageData(0, 0, w, h);
  const gray = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i += 1) {
    const p = i * 4;
    gray[i] = (data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114) | 0;
  }
  return {
    sharpness: laplacianVariance(gray, w, h),
    paperShare: paperShareOf(gray),
  };
}

async function fileToPhoto(file) {
  const bitmap = await createImageBitmap(file);
  const maxSide = 1600;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);

  // Резкость и размеры оцениваем по оригиналу: телефонные снимки после сжатия
  // уже не восстановить, а мутный кадр дешевле переспросить сразу.
  const frame = measureFrame(canvas);
  const quality = assessPhoto({
    width: bitmap.width,
    height: bitmap.height,
    sharpness: frame.sharpness,
    paperShare: frame.paperShare,
  });

  const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
  bitmap.close?.();
  return { mime: 'image/jpeg', data: dataUrl.split(',')[1], width, height, quality };
}

function renderPhotoPreviews() {
  const box = $('photo-preview');
  box.innerHTML = '';
  photos.forEach((photo, index) => {
    const wrap = document.createElement('span');
    wrap.className = 'photo-item';
    wrap.style.display = 'inline-flex';
    wrap.style.alignItems = 'center';
    wrap.style.gap = '6px';

    const img = document.createElement('img');
    img.className = 'photo-thumb';
    img.src = `data:${photo.mime};base64,${photo.data}`;
    img.alt = `Фото бланка ${index + 1}`;
    img.title = photo.quality ? PHOTO_LEVEL_TEXT[photo.quality.level] : '';
    img.addEventListener('click', () => openPhoto(img.src));

    const remove = document.createElement('button');
    remove.className = 'photo-remove';
    remove.type = 'button';
    remove.textContent = '✕';
    remove.title = 'Убрать фото';
    remove.addEventListener('click', () => {
      photos.splice(index, 1);
      renderPhotoPreviews();
    });

    wrap.append(img, remove);
    box.append(wrap);

    // Смазанное или мелкое фото: говорим сразу и что именно сделать.
    if (photo.quality && !photo.quality.ok) {
      const warn = document.createElement('div');
      warn.className = 'error photo-warning';
      warn.textContent = photo.quality.hints.join(' ');
      box.append(warn);
    }
  });
}

function openPhoto(src) {
  $('photo-view-img').src = src;
  $('photo-view').hidden = false;
}

$('photo-view-close').addEventListener('click', () => {
  $('photo-view').hidden = true;
  $('photo-view-img').src = '';
});

// Два разных входа: камера и галерея. Раньше стоял один input с capture,
// и на телефоне он открывал ТОЛЬКО камеру — выбрать готовый снимок было нельзя.
async function addPhotoFiles(fileList) {
  setError('add-error', null);
  const files = [...(fileList ?? [])];
  for (const file of files) {
    try {
      photos.push(await fileToPhoto(file));
    } catch {
      setError('add-error', `Не удалось прочитать файл ${file.name}`);
    }
  }
  renderPhotoPreviews();

  // Фото выбрано — распознаём сразу, без отдельной кнопки «Распознать фото».
  // Порог качества и повторный запуск разбирает сам обработчик OCR.
  $('btn-ocr-again').hidden = true;
  const kind = $('doc-kind')?.value || 'analysis';
  if (photos.length && needsMeasurements(kind)) $('btn-ocr').click();
}

for (const id of ['doc-photo-camera', 'doc-photo-gallery']) {
  const input = $(id);
  if (!input) continue;
  input.addEventListener('change', async (event) => {
    await addPhotoFiles(event.target.files);
    event.target.value = '';
  });
}

/** Прикрепить накопленные фото к сохранённому документу. */
async function attachPhotos(documentId) {
  for (const photo of photos) {
    await state.store.addPage(documentId, { mime: photo.mime, data: photo.data });
  }
  photos.length = 0;
  renderPhotoPreviews();
}

// ---------------------------------------------------------------- события

async function renderEvents() {
  state.events = await state.store.listEvents(state.profile.id);
  const box = $('event-list');
  box.innerHTML = '';

  if (!state.events.length) {
    box.innerHTML = '<div class="card"><div class="sub">Пока нет событий. Добавьте препарат или заметку — даты появятся под графиком динамики.</div></div>';
    return;
  }

  for (const event of state.events) {
    const card = document.createElement('div');
    card.className = 'card button-card';
    const range = event.endAt
      ? `${fmtDate(event.startAt)} — ${fmtDate(event.endAt)}`
      : `с ${fmtDate(event.startAt)}`;
    card.innerHTML = `
      <div>
        <div class="title">${escapeHtml(event.title)}</div>
        <div class="sub">${event.dose ? `${escapeHtml(event.dose)} · ` : ''}${range}</div>
      </div>
      <button class="ghost" data-delete>удалить</button>`;

    card.querySelector('[data-delete]').addEventListener('click', async () => {
      if (!confirm(`Удалить событие «${event.title}»?`)) return;
      await state.store.deleteEvent(event.id);
      await renderEvents();
    });
    box.append(card);
  }
}

$('btn-events').addEventListener('click', async () => {
  setError('event-error', null);
  $('event-title').value = '';
  $('event-dose').value = '';
  $('event-end').value = '';
  $('event-start').value = todayIso();
  await renderEvents();
  show('events');
});

$('btn-events-back').addEventListener('click', () => show('health'));

$('form-event').addEventListener('submit', async (event) => {
  event.preventDefault();
  setError('event-error', null);
  try {
    await state.store.addEvent({
      profileId: state.profile.id,
      title: $('event-title').value,
      dose: $('event-dose').value,
      startAt: $('event-start').value,
      endAt: $('event-end').value || null,
    });
    $('event-title').value = '';
    $('event-dose').value = '';
    $('event-end').value = '';
    await renderEvents();
  } catch (error) {
    setError('event-error', error.message);
  }
});

$('series-interval').addEventListener('change', async () => {
  const analyteId = state.seriesAnalyte;
  if (!analyteId) return;
  const value = $('series-interval').value;
  const months = value === '' ? null : value === 'off' ? 0 : Number(value);
  await state.store.setInterval(analyteId, months);
  state.intervals = await state.store.getIntervals();
  await renderHistory();
});

// ---------------------------------------------------------------- история

/** После сохранения показываем всю историю: фильтр мог остаться на другом типе. */
function resetHistoryFilters() {
  state.docKindFilter = 'all';
  state.searchQuery = '';
  state.favoritesOnly = false;
  const search = $('doc-search');
  if (search) search.value = '';
}

async function renderHistory() {
  const allDocs = await state.store.listDocuments(state.profile.id);
  renderKindFilter(allDocs);
  await renderAskBlock();
  $('ask-block').hidden = allDocs.length === 0;
  const docs = filterDocuments(allDocs, {
    query: state.searchQuery,
    kind: state.docKindFilter,
    favoritesOnly: state.favoritesOnly,
  });
  const isEmpty = allDocs.length === 0;
  state.historyEmpty = isEmpty;
  $('history-empty').hidden = !isEmpty;

  const noMatch = $('history-no-match');
  noMatch.hidden = isEmpty || docs.length > 0;
  if (!noMatch.hidden) {
    noMatch.textContent = `${filterSummary(allDocs.length, docs.length)}. Измените запрос или сбросьте фильтры.`;
  }

  // Пустая история: без поиска и фильтров — только одно понятное действие.
  const searchField = $('doc-search').closest('.search-field');
  if (searchField) searchField.hidden = isEmpty;
  const fab = $('btn-add-doc');
  if (fab && !$('screen-history').hidden) fab.hidden = isEmpty || !state.profile;
  // При фильтре «Заключения» графики анализов не показываем — они не про этот раздел.
  $('series-block').hidden = docs.length === 0 || state.docKindFilter !== 'all' || Boolean(state.searchQuery) || state.favoritesOnly;

  // Лента по месяцам, как у конкурента: человек ищет «тот анализ в июле»,
  // а не строку в плоском списке. Внутри месяца — от новых к старым.
  const list = $('history-docs');
  list.innerHTML = '';

  const groups = new Map();
  for (const doc of docs) {
    const month = monthLabel(doc.measuredAt);
    if (!groups.has(month)) groups.set(month, []);
    groups.get(month).push(doc);
  }

  for (const [month, monthDocs] of groups) {
    const heading = document.createElement('div');
    heading.className = 'month';
    heading.textContent = month;
    list.append(heading);

    for (const doc of monthDocs) {
      const card = document.createElement('div');
      card.className = 'card button-card';
      card.setAttribute('role', 'button');
      card.tabIndex = 0;
      const kind = doc.kind ?? 'analysis';
      const found = doc.measurements.filter((m) => m.flag === 'high' || m.flag === 'low' || m.flag === 'abnormal');
      const line = kind === 'analysis'
        ? `показателей: ${doc.measurements.length}` +
          (found.length ? ` · <span class="flag high">вне нормы: ${found.length}</span>` : ' · всё в норме')
        : escapeHtml(kindName(kind)) + (doc.note ? ' · ' + escapeHtml(doc.note.slice(0, 50)) : '');
      card.innerHTML = `
        <div>
          <div class="title">${fmtDate(doc.measuredAt)}${doc.labId ? ` · ${escapeHtml(doc.labId)}` : ''}</div>
          <div class="sub">${line}</div>
        </div>
        <span class="star ${doc.favorite ? 'on' : ''}" role="button" aria-label="В избранное">${doc.favorite ? '★' : '☆'}</span>
        <span class="sub">→</span>`;
      card.addEventListener('click', async () => {
        try {
          await openDocument(doc.id);
        } catch (error) {
          alert(`Не удалось открыть документ: ${error.message}`);
        }
      });
      card.querySelector('.star').addEventListener('click', async (event) => {
        event.stopPropagation();
        await state.store.updateDocument(doc.id, { favorite: !doc.favorite });
        await renderHistory();
      });
      list.append(card);
    }
  }

  renderChips(docs);
  await renderReminders(docs);
  if (state.seriesAnalyte) await renderSeries(state.seriesAnalyte);
}

/** «Июль 2026» из даты документа. */
function monthLabel(iso) {
  const date = new Date(iso);
  const months = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
    'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
  return `${months[date.getMonth()]} ${date.getFullYear()}`;
}

// ---------------------------------------------------------------- прививки

const VAX_STATUS_LABEL = {
  done: 'сделано',
  due: 'срок пришёл',
  overdue: 'просрочено',
  upcoming: 'ещё рано',
};

function profileBirthDate() {
  const year = Number(state.profile?.birthYear);
  return Number.isFinite(year) && year > 1900 ? `${year}-01-01` : null;
}

async function openVaccines() {
  setError('vaccines-error', null);
  const records = await state.store.listVaccinations(state.profile.id);
  const schedule = buildSchedule({ birthDate: profileBirthDate(), records });

  $('vaccines-sub').textContent = schedule.ageMonths == null
    ? 'Укажите год рождения в профиле, чтобы видеть сроки по возрасту.'
    : `Возраст: ${ageLabel(schedule.ageMonths)} · календарь Беларуси`;

  const summary = $('vaccines-summary');
  summary.innerHTML = `
    <div class="card"><div class="title">${schedule.counts.done ?? 0} сделано</div><div class="sub">из ${schedule.items.length} пунктов календаря</div></div>
    <div class="card"><div class="title">${(schedule.counts.due ?? 0) + (schedule.counts.overdue ?? 0)} требуют внимания</div><div class="sub">${schedule.counts.overdue ?? 0} просрочено</div></div>`;

  const list = $('vaccines-list');
  list.innerHTML = '';
  const order = { overdue: 0, due: 1, upcoming: 2, done: 3 };
  const items = [...schedule.items].sort((a, b) => (order[a.status] - order[b.status]) || (a.ageMonths - b.ageMonths));

  for (const item of items) {
    const row = document.createElement('div');
    row.className = `card vax ${item.status}`;
    const record = records.find((r) => r.vaccineId === item.id);
    row.innerHTML = `
      <div>
        <div class="title">${escapeHtml(item.name)}</div>
        <div class="sub">${ageLabel(item.ageMonths)}${item.note ? ' · ' + escapeHtml(item.note) : ''}${record ? ' · сделано ' + fmtDate(record.doneAt) : ''}</div>
      </div>
      <span class="pill ${item.status}">${VAX_STATUS_LABEL[item.status]}</span>`;
    if (record) {
      const del = document.createElement('button');
      del.className = 'ghost';
      del.textContent = '×';
      del.title = 'Удалить запись';
      del.addEventListener('click', async () => {
        await state.store.deleteVaccination(record.id);
        await openVaccines();
      });
      row.append(del);
    } else if (item.status !== 'upcoming') {
      const mark = document.createElement('button');
      mark.className = 'secondary';
      mark.textContent = 'Отметить';
      mark.addEventListener('click', async () => {
        await state.store.addVaccination({ profileId: state.profile.id, vaccineId: item.id, doneAt: todayIso() });
        await openVaccines();
      });
      row.append(mark);
    }
    list.append(row);
  }

  const select = $('vaccine-id');
  if (!select.options.length) {
    select.innerHTML = BELARUS_CALENDAR
      .map((item) => `<option value="${item.id}">${escapeHtml(item.name)} — ${ageLabel(item.ageMonths)}</option>`)
      .join('');
    $('vaccine-date').value = todayIso();
  }

  show('vaccines');
}

$('btn-vaccines').addEventListener('click', openVaccines);
$('btn-vaccines-back').addEventListener('click', () => show('health'));

$('form-vaccination').addEventListener('submit', async (event) => {
  event.preventDefault();
  setError('vaccines-error', null);
  try {
    await state.store.addVaccination({
      profileId: state.profile.id,
      vaccineId: $('vaccine-id').value,
      doneAt: $('vaccine-date').value,
      series: $('vaccine-series').value,
      clinic: $('vaccine-clinic').value,
    });
    $('vaccine-series').value = '';
    $('vaccine-clinic').value = '';
    await openVaccines();
  } catch (error) {
    setError('vaccines-error', error.message);
  }
});

// ---------------------------------------------------------------- документ

async function openDocument(docId) {
  const doc = await state.store.getDocument(docId);
  if (!doc) {
    await renderHistory();
    return;
  }
  state.docId = doc.id;

  $('doc-title').textContent = fmtDate(doc.measuredAt);
  const docKind = doc.kind ?? 'analysis';
  // Заключение, снимок или рецепт: показателей нет, но текст и фото — есть.
  const hasMeasurements = docKind === 'analysis' && doc.measurements.length > 0;
  $('doc-sub').textContent = [
    doc.labId,
    docKind !== 'analysis' ? kindName(docKind) : `показателей: ${doc.measurements.length}`,
    `внесён ${fmtDate(doc.recordedAt)}`,
    doc.updatedAt ? `исправлен ${fmtDate(doc.updatedAt)}` : null,
  ].filter(Boolean).join(' · ');

  // Форма правки шапки закрыта по умолчанию и заполняется текущими значениями.
  $('doc-edit').hidden = true;
  setError('doc-edit-error', null);
  $('doc-edit-date').value = toDateInput(doc.measuredAt);
  $('doc-edit-lab').value = doc.labId ?? '';

  // Сводка в документе: сколько всего и что вне нормы. Таблица — ниже,
  // потому что человеку сначала нужно «насколько всё плохо», а потом детали.
  const deviations = doc.measurements.filter((m) => m.flag === 'high' || m.flag === 'low' || m.flag === 'abnormal');
  const summary = $('doc-summary');
  summary.innerHTML = !hasMeasurements && docKind !== 'analysis'
    ? `<div class="card doc-summary"><div class="sub">${escapeHtml(doc.note || 'Текста и описания нет')}</div></div>`
    : `
    <div class="card doc-summary">
      <div class="title">${doc.measurements.length} показателей</div>
      <div class="sub">${deviations.length ? `вне нормы: ${deviations.length}` : 'все в пределах референса'}</div>
      ${deviations.length ? `<ul class="dev-list">${deviations.slice(0, 6).map((m) => {
        const name = BY_ID.get(m.analyteId)?.name ?? m.nameRaw;
        const value = m.valueKind === 'qualitative' ? m.valueText : fmtValue(m.valueCanonical ?? m.valueNum, m.analyteId);
        return `<li><span>${escapeHtml(name)}</span><b class="flag ${m.flag}">${escapeHtml(String(value))}</b></li>`;
      }).join('')}</ul>` : ''}
      ${deviations.length > 6 ? `<div class="sub">и ещё ${deviations.length - 6}</div>` : ''}
      <div class="meaning">
        <p>${escapeHtml(summaryLine(explainDocument(doc.measurements)))}</p>
        ${explainDocument(doc.measurements).deviations.slice(0, 4).map((item) => `<p class="sub">${escapeHtml(item.text)}</p>`).join('')}
      </div>
    </div>`;

  // Фото бланка: расшифровываем только сейчас, когда документ открыт.
  const pages = await state.store.listPages(doc.id);
  const photoBox = $('doc-photos');
  photoBox.innerHTML = '';
  if (!pages.length) {
    // Пустой блок не показываем: «фото нет» — это не информация, а шум.
    photoBox.innerHTML = '';
  } else {
    for (const page of pages) {
      const img = document.createElement('img');
      img.className = 'photo-thumb';
      img.src = `data:${page.mime};base64,${page.data}`;
      img.alt = 'Фото бланка';
      img.addEventListener('click', () => openPhoto(img.src));
      photoBox.append(img);
    }
  }

  $('doc-table').closest('.table-wrap').hidden = docKind !== 'analysis';
  const tbody = $('doc-table').querySelector('tbody');
  tbody.innerHTML = '';
  for (const m of doc.measurements) {
    const analyte = m.analyteId ? BY_ID.get(m.analyteId) : null;
    const name = analyte?.name ?? `? ${m.nameRaw}`;
    const value = m.valueKind === 'qualitative' ? m.valueText : fmtValue(m.valueCanonical ?? m.valueNum, m.analyteId);
    const ref = m.refLow != null && m.refHigh != null
      ? `${m.refLow}–${m.refHigh}`
      : m.refHigh != null ? `< ${m.refHigh}`
        : m.refLow != null ? `> ${m.refLow}` : '—';

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${escapeHtml(name)}</td>
      <td>${escapeHtml(value)}</td>
      <td>${escapeHtml(m.unitCanonical ?? m.unitRaw ?? '')}</td>
      <td>${escapeHtml(ref)}</td>
      <td class="flag ${m.flag}">${FLAG_TEXT[m.flag]}</td>`;
    tbody.append(tr);
  }

  show('doc');
}

$('btn-close-doc').addEventListener('click', () => show('history'));

// ---------------------------------------------------------------- правка шапки

$('btn-doc-edit').addEventListener('click', () => {
  setError('doc-edit-error', null);
  $('doc-edit').hidden = !$('doc-edit').hidden;
  if (!$('doc-edit').hidden) $('doc-edit-date').focus();
});

$('btn-doc-edit-cancel').addEventListener('click', () => {
  setError('doc-edit-error', null);
  $('doc-edit').hidden = true;
});

$('btn-doc-edit-save').addEventListener('click', async () => {
  if (!state.docId) return;
  setError('doc-edit-error', null);

  const date = $('doc-edit-date').value;
  if (!date) {
    setError('doc-edit-error', 'Укажите дату сдачи');
    return;
  }

  try {
    await state.store.updateDocument(state.docId, {
      measuredAt: date,
      labId: $('doc-edit-lab').value,
    });
    await openDocument(state.docId);
    await renderHistory();
  } catch (error) {
    setError('doc-edit-error', error.message);
  }
});


$('btn-delete-doc').addEventListener('click', async () => {
  if (!state.docId) return;
  if (!confirm('Удалить этот документ из истории? Он останется в хранилище, но исчезнет из списка.')) return;
  await state.store.deleteDocument(state.docId);
  state.docId = null;
  await renderHistory();
  show('history');
});

function renderChips(docs) {
  const seen = new Map();
  for (const doc of docs) {
    for (const m of doc.measurements) {
      if (!m.analyteId) continue;
      seen.set(m.analyteId, BY_ID.get(m.analyteId)?.name ?? m.analyteId);
    }
  }
  const chips = $('analyte-chips');
  chips.innerHTML = '';
  const ids = [...seen.keys()];
  if (!ids.length) {
    chips.innerHTML = '<span class="hint">Пока нет показателей из справочника</span>';
    return;
  }
  if (!state.seriesAnalyte || !seen.has(state.seriesAnalyte)) state.seriesAnalyte = ids[0];

  for (const id of ids) {
    const chip = document.createElement('button');
    chip.className = `chip${id === state.seriesAnalyte ? ' active' : ''}`;
    chip.textContent = seen.get(id);
    chip.addEventListener('click', async () => {
      state.seriesAnalyte = id;
      await renderHistory();
    });
    chips.append(chip);
  }
}

/**
 * SVG графика: ось времени, полоса референса, точки, вертикальные линии событий.
 * Координаты считает src/chart.js, здесь только рисование.
 */
function chartSvg(chart) {
  if (chart.empty) return '';

  const { padding, axis } = chart;
  const innerW = chart.width - padding.left - padding.right;

  const band = chart.band
    ? `<rect x="${axis.x0}" y="${chart.band.y0}" width="${innerW}" height="${chart.band.y1 - chart.band.y0}" fill="#e7efe9"/>`
    : '';

  const yGrid = chart.yTicks
    .map((t) => `<line x1="${axis.x0}" y1="${t.y}" x2="${axis.x1}" y2="${t.y}" stroke="#eef2f8"/>` +
      `<text x="${axis.x0 - 6}" y="${t.y + 4}" text-anchor="end" font-size="10" fill="#5b6472">${escapeHtml(t.label)}</text>`)
    .join('');

  const xLabels = chart.xTicks
    .map((t) => `<text x="${t.x}" y="${axis.y0 + 16}" text-anchor="${t.anchor ?? 'middle'}" font-size="10" fill="#5b6472">${escapeHtml(t.label)}</text>`)
    .join('');

  const events = chart.eventLines
    .map((line) => `<line x1="${line.x}" y1="${padding.top}" x2="${line.x}" y2="${axis.y0}"
        stroke="#a3561a" stroke-width="1.5" stroke-dasharray="4 4"/>` +
      `<polygon points="${line.x - 5},${padding.top - 6} ${line.x + 5},${padding.top - 6} ${line.x},${padding.top + 2}" fill="#a3561a"/>`)
    .join('');

  const area = chart.area ? `<path d="${chart.area}" fill="#1f3a5f" fill-opacity="0.08"/>` : '';
  const line = `<path d="${chart.path}" fill="none" stroke="#1f3a5f" stroke-width="2" stroke-linejoin="round"/>`;
  const dots = chart.dots
    .map((d) => `<circle cx="${d.x}" cy="${d.y}" r="3" fill="#1f3a5f"/>`)
    .join('');

  return `<svg viewBox="0 0 ${chart.width} ${chart.height}" width="100%" role="img"
      aria-label="Динамика показателя по датам">
      ${band}${yGrid}${events}${area}${line}${dots}${xLabels}
      <line x1="${axis.x0}" y1="${axis.y0}" x2="${axis.x1}" y2="${axis.y0}" stroke="#d7dee8"/>
    </svg>`;
}

async function renderSeries(analyteId) {
  const points = await state.store.series({ profileId: state.profile.id, analyteId });
  const tbody = $('series-table').querySelector('tbody');
  tbody.innerHTML = '';

  const last = [...points].reverse().find((p) => Number.isFinite(p.value));
  const chartBox = $('series-chart');

  if (points.length && last) {
    const chart = buildChart({
      points: points.map((p) => ({ measuredAt: p.measuredAt, value: p.value, flag: p.flag })),
      events: state.events,
      refLow: last.refLow,
      refHigh: last.refHigh,
    });
    chartBox.innerHTML = chartSvg(chart);
  } else {
    chartBox.innerHTML = '';
  }

  for (const point of points) {
    const ref = point.refLow != null && point.refHigh != null
      ? `${point.refLow}–${point.refHigh}`
      : point.refHigh != null ? `до ${point.refHigh}`
        : point.refLow != null ? `от ${point.refLow}` : '—';
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${fmtDate(point.measuredAt)}</td>
      <td>${escapeHtml(point.valueKind === 'qualitative' ? point.valueText : fmtValue(point.value, analyteId))}</td>
      <td>${escapeHtml(point.unit ?? '')}</td>
      <td>${escapeHtml(ref)}</td>
      <td class="flag ${point.flag}">${FLAG_TEXT[point.flag]}</td>`;
    tbody.append(tr);
  }

  renderSeriesEvents(points);
  renderSeriesInterval(analyteId);
}

/**
 * Отметки событий под графиком: не линии на SVG (там шкала по точкам, не по
 * времени), а список дат в том же порядке — честнее, чем нарисовать наугад.
 */
function renderSeriesEvents(points) {
  const box = $('series-events');
  box.innerHTML = '';
  if (!state.events.length) return;

  const from = points.length ? points[0].measuredAt : null;
  const to = points.length ? points[points.length - 1].measuredAt : null;

  // Показываем все события профиля, а не только попавшие в диапазон: препарат,
  // начатый после последнего анализа, всё равно нужно видеть рядом с графиком.
  for (const event of state.events.slice(0, 6)) {
    const start = event.startAt;
    const end = event.endAt ?? start;
    const overlaps = from && to ? start <= to && end >= from : false;

    const row = document.createElement('div');
    row.className = 'event-row';
    const range = event.endAt
      ? `${fmtDate(event.startAt)} — ${fmtDate(event.endAt)}`
      : `с ${fmtDate(event.startAt)}`;
    row.innerHTML = `<span class="event-mark"></span><strong>${escapeHtml(event.title)}</strong>` +
      `${event.dose ? ` · ${escapeHtml(event.dose)}` : ''} · ${range}` +
      `${overlaps ? '' : ' <span class="sub">(вне периода анализов)</span>'}`;
    box.append(row);
  }
}

function renderSeriesInterval(analyteId) {
  const select = $('series-interval');
  const custom = state.intervals[analyteId];
  select.value = custom == null ? '' : custom === null ? 'off' : String(custom);
}


async function renderReminders(documents) {
  const list = buildReminders({
    documents,
    today: new Date().toISOString(),
    intervals: state.intervals,
  });
  const block = $('reminders-block');
  const box = $('reminders');
  box.innerHTML = '';

  // Показываем только то, что уже пора или пора скоро: список «через год»
  // из восьми строк не помогает, он просто шумит.
  const relevant = list
    .filter((item) => item.overdue || (item.daysLeft != null && item.daysLeft <= 60))
    .slice(0, 6);
  block.hidden = relevant.length === 0;
  if (!relevant.length) return;

  for (const item of relevant) {
    const name = BY_ID.get(item.analyteId)?.name ?? item.analyteId;
    const reminder = formatReminder(item.daysLeft);
    const card = document.createElement('div');
    card.className = 'card';
    const when = reminder.tone === 'high'
      ? `<span class="flag high">${escapeHtml(reminder.text)}</span>`
      : `<span class="sub">${escapeHtml(reminder.text)}</span>`;
    card.innerHTML = `
      <div class="title">${escapeHtml(name)}</div>
      <div class="sub">последняя сдача ${fmtDate(item.lastDate)} · следующий срок ${fmtDate(item.dueDate)} ${when}</div>`;
    box.append(card);
  }
}

// ---------------------------------------------------------------- сводка врачу

async function openSummary() {
  state.summaryDocs = await state.store.listDocuments(state.profile.id);
  state.summarySelected = null; // «все показатели» пока пользователь не снял галочки

  // Прививки и SOS — в отчёт: врачу удобно видеть их на том же листе.
  const vax = await state.store.listVaccinations(state.profile.id);
  const names = new Map(BELARUS_CALENDAR.map((item) => [item.id, item.name]));
  state.summaryVaccinations = vax.map((record) => ({
    name: names.get(record.vaccineId) ?? record.vaccineId,
    doneAt: record.doneAt,
    series: record.series,
    clinic: record.clinic,
  }));
  state.summarySos = await state.store.getSos(state.profile.id);
  $('summary-period').value = state.summaryPeriod;
  renderSummaryControls();
  renderSummarySheet();
  show('summary');
}

function summaryFromDate() {
  if (state.summaryPeriod === 'all') return null;
  const months = Number(state.summaryPeriod) || 12;
  const from = new Date();
  from.setMonth(from.getMonth() - months);
  return from.toISOString();
}

function availableAnalytes() {
  const from = summaryFromDate();
  const seen = new Map();
  for (const doc of state.summaryDocs) {
    if (from && Date.parse(doc.measuredAt) < Date.parse(from)) continue;
    for (const m of doc.measurements) {
      if (m.analyteId && !m.deletedAt) seen.set(m.analyteId, BY_ID.get(m.analyteId)?.name ?? m.analyteId);
    }
  }
  return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1], 'ru'));
}

function renderSummaryControls() {
  const chips = $('summary-analytes');
  chips.innerHTML = '';
  const all = availableAnalytes();
  if (!all.length) {
    chips.innerHTML = '<span class="hint">Нет показателей за выбранный период</span>';
    return;
  }
  if (!state.summarySelected) state.summarySelected = new Set(all.map(([id]) => id));

  for (const [id, name] of all) {
    const chip = document.createElement('button');
    chip.className = `chip${state.summarySelected.has(id) ? ' active' : ''}`;
    chip.textContent = name;
    chip.addEventListener('click', () => {
      if (state.summarySelected.has(id)) state.summarySelected.delete(id);
      else state.summarySelected.add(id);
      renderSummaryControls();
      renderSummarySheet();
    });
    chips.append(chip);
  }
}

function renderSummarySheet() {
  const selected = state.summarySelected ? [...state.summarySelected] : null;
  const summary = buildSummary({
    profile: state.profile,
    documents: state.summaryDocs,
    events: state.events,
    from: summaryFromDate(),
    analyteIds: selected && selected.length ? selected : null,
    vaccinations: state.summaryVaccinations,
    sos: state.summarySos,
  });

  const sheet = $('summary-sheet');
  state.summaryCurrent = summary;
  if (summaryIsEmpty(summary)) {
    sheet.innerHTML = `<h1>Сводка анализов · ${escapeHtml(state.profile.label)}</h1>
      <p class="meta">За выбранный период данных нет.</p>
      <div class="disclaimer">Данные сформированы пользователем из личной истории.</div>`;
    return;
  }

  // Разметку печатной сводки отдаёт src/summary-html.js: та же самая, из которой
  // собирается самостоятельный HTML для PDF. Один источник — не разъедется.
  sheet.innerHTML = summaryMarkup(summary);
}

// ---------------------------------------------------------------- настройки

// Самопроверка: какой движок поднялся и сколько стоит распознавание.
// Нужна, чтобы на телефоне можно было получить цифры без консоли разработчика.
/**
 * Скачаны ли движок распознавания и модели в кэш service worker.
 * Нужно, чтобы офлайн не ждать впустую: без кэша движок не загрузится.
 */
async function ocrAssetsCached() {
  if (!('caches' in window)) return true;
  try {
    const det = await caches.match(new URL('./models/ppocr_det.onnx', location.href).href);
    const rec = await caches.match(new URL('./models/ppocr_rec_cyrillic.onnx', location.href).href);
    const ort = await caches.match(new URL('./vendor/ort/ort.webgpu.bundle.min.mjs', location.href).href);
    return Boolean(det && rec && ort);
  } catch {
    return true;
  }
}

$('btn-selftest').addEventListener('click', async () => {
  const out = $('selftest-result');
  const button = $('btn-selftest');
  button.disabled = true;
  out.textContent = 'Проверяю…';

  // Страховка на случай, когда загрузка модуля движка зависает (офлайн без кэша):
  // через 45 секунд пользователь получает понятное сообщение, а не бесконечное «Проверяю…».
  const watchdog = setTimeout(() => {
    if (out.textContent === 'Проверяю…') {
      out.textContent = 'Движок не ответил за 45 секунд — вероятно, нет сети для первой загрузки (~40 МБ). Подключитесь к интернету и нажмите снова.';
      button.disabled = false;
    }
  }, 45000);

  if (!navigator.onLine && !(await ocrAssetsCached())) {
    out.textContent = 'Нет сети, а движок распознавания ещё не скачан. Подключитесь к интернету один раз и нажмите снова — дальше распознавание работает офлайн.';
    clearTimeout(watchdog);
    button.disabled = false;
    return;
  }

  try {
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 200;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#000';
    ctx.font = '30px Arial';
    ctx.fillText('Гемоглобин    145    г/л    130 - 160', 30, 70);
    ctx.fillText('Лейкоциты    6,1    10^9/л    4,0 - 9,0', 30, 140);

    const { recognize } = await import('./src/ocr/index.js');
    const started = Date.now();
    const ocr = await Promise.race([
      recognize({ dataUrl: canvas.toDataURL('image/png') }, { engine: 'ppocr' }),
      new Promise((_, reject) => setTimeout(() => reject(new Error(
        'за 60 секунд движок не ответил — видимо, нет сети для первой загрузки (~40 МБ)',
      )), 60000)),
    ]);
    const seconds = Math.round((Date.now() - started) / 100) / 10;

    const { layoutWords } = await import('./src/layout.js');
    const parsed = parseBlank(layoutWords(ocr.words).lines.join('\n'));

    const gpu = typeof navigator !== 'undefined' && Boolean(navigator.gpu);
    out.textContent = [
      `Движок: ${ocr.engine}, расчёт: ${gpu ? 'WebGPU доступен' : 'только CPU (WebGPU нет)'}`,
      `Время: ${seconds} с на две строки`,
      `Распознано: ${ocr.words.length} строк, показателей найдено: ${parsed.measurements.length}`,
      gpu ? '' : 'Браузер без WebGPU — распознавание будет медленнее, но рабочим.',
    ].filter(Boolean).join(' · ');
  } catch (error) {
    out.textContent = `Не удалось: ${error.message}`;
  } finally {
    clearTimeout(watchdog);
    button.disabled = false;
  }
});

$('btn-backup').addEventListener('click', async () => {
  setError('settings-error', null);
  try {
    const items = await state.store.exportItems();
    const backup = await exportBackup(state.vault, items);
    const blob = new Blob([backup], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `medcard-backup-${todayIso()}.json`;
    link.click();
    URL.revokeObjectURL(url);
    $('backup-info').textContent = `Копия сохранена: ${items.length} записей, ${Math.round(backup.length / 1024)} КБ.`;
  } catch (error) {
    setError('settings-error', error.message);
  }
});

// Восстановление копии: сначала файл, потом фраза — без prompt(), чтобы
// ошибка ввода была видна и не блокировала браузер.
let pendingBackup = null;

$('import-file').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  setError('settings-error', null);
  try {
    pendingBackup = { name: file.name, text: await file.text() };
    $('restore-name').textContent = `Файл: ${file.name}`;
    $('restore-phrase').value = '';
    $('restore-block').hidden = false;
    $('restore-phrase').focus();
  } catch (error) {
    setError('settings-error', error.message);
  } finally {
    event.target.value = '';
  }
});

$('btn-restore-cancel').addEventListener('click', () => {
  pendingBackup = null;
  $('restore-block').hidden = true;
  $('restore-phrase').value = '';
});

$('btn-restore').addEventListener('click', async () => {
  setError('settings-error', null);
  if (!pendingBackup) return;
  const phrase = $('restore-phrase').value;
  if (!phrase) {
    setError('settings-error', 'Введите парольную фразу от копии');
    return;
  }
  if (!confirm('Заменить данные на этом устройстве данными из копии? Текущая история будет потеряна.')) return;

  try {
    const { vault, items } = await importBackup(phrase, pendingBackup.text);

    // Копия принесла своё хранилище: конверт с солью и проверочным блоком тоже
    // её. Если оставить старый конверт, следующая попытка входа выведет не тот
    // ключ — и записи будут выглядеть повреждёнными.
    await state.storage.clear();
    await state.storage.set(ENVELOPE_KEY, vault.envelope);
    for (const item of items) {
      await state.storage.set(item.key, await encryptForCurrent(vault, item));
    }

    state.vault = vault;
    state.store = createStore(vault, state.storage);
    state.aliases = await state.store.getAliases();
    state.aliasMap = buildAliasMap(state.aliases);

    pendingBackup = null;
    $('restore-block').hidden = true;
    $('restore-phrase').value = '';
    $('backup-info').textContent = `Восстановлено записей: ${items.length}.`;
    await renderProfiles();
    show('profiles');
  } catch (error) {
    setError('settings-error', error.message);
  }
});

// Копия расшифровывается, а на диск пишется заново — под тем же ключом записи.
async function encryptForCurrent(vault, item) {
  const { encryptJson } = await import('./src/crypto/vault.js');
  return encryptJson(vault, item.value, item.key);
}

$('btn-wipe').addEventListener('click', async () => {
  if (!confirm('Удалить все данные на этом устройстве? Отменить нельзя.')) return;
  await state.storage.clear();
  lock();
  location.reload();
});

// ---------------------------------------------------------------- навигация

$('lock-form').addEventListener('submit', onSubmitLock);
$('btn-switch-mode').addEventListener('click', () => {
  setLockMode(lockMode === 'register' ? 'login' : 'register');
});
$('btn-reveal').addEventListener('click', () => {
  const input = $('passphrase');
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  $('btn-reveal').textContent = show ? 'скрыть' : 'показать';
});
$('btn-lock').addEventListener('click', lock);
$('btn-settings').addEventListener('click', async () => {
  await refreshLicense();
  $('plan-status').textContent = planText();
  show('settings');
});
$('btn-back-top').addEventListener('click', () => {
  const current = document.querySelector('.screen:not([hidden])')?.id?.replace('screen-', '') ?? 'history';
  const target = BACK_TARGET[current] ?? 'history';
  if (target === 'history' && !state.profile) return;
  show(target);
});

$('tabbar').addEventListener('click', async (event) => {
  const tab = event.target.closest('.tab[data-tab]');
  if (!tab) return;
  const target = tab.dataset.tab;

  if (target === 'history') {
    if (!state.profile) { show('profiles'); return; }
    await renderHistory();
    show('history');
  } else if (target === 'health') {
    if (!state.profile) { show('profiles'); return; }
    show('health');
  } else if (target === 'summary') {
    if (!state.profile) { show('profiles'); return; }
    await openSummary();
  }
});
$('btn-cancel-add').addEventListener('click', () => show('history'));
$('btn-cancel-review').addEventListener('click', () => {
  // Отмена правки существующего документа возвращает в документ, а не в форму.
  const editing = state.editingDocId;
  state.editingDocId = null;
  state.parsed = null;
  if (editing) {
    openDocument(editing).then(() => show('doc'));
    return;
  }
  show('add');
});

$('btn-doc-fix-values').addEventListener('click', async () => {
  if (!state.docId) return;
  const doc = await state.store.getDocument(state.docId);
  if (!doc) return;

  state.editingDocId = doc.id;
  state.parsed = { measurements: doc.measurements.map((row) => ({ ...row })), meta: {} };
  renderReview(state.parsed);
  show('review');
});
$('btn-to-profiles').addEventListener('click', async () => {
  await renderProfiles();
  show('profiles');
});

$('btn-print').addEventListener('click', () => window.print());
$('summary-period').addEventListener('change', () => {
  state.summaryPeriod = $('summary-period').value;
  state.summarySelected = null;
  renderSummaryControls();
  renderSummarySheet();
});

boot();

// ---------------------------------------------------------------- типы документов

/** Поля формы зависят от типа: анализ разбираем, остальное сохраняем как запись. */
function applyDocKind() {
  const kind = $('doc-kind').value || 'analysis';
  const analysis = needsMeasurements(kind);

  // Анализ: сначала способ ввода (фото или текст), текст — по плитке.
  // Заключение/снимок/рецепт: сразу поле текста и «Сохранить документ».
  $('text-block').hidden = analysis;
  $('btn-parse').hidden = !analysis;
  $('btn-save-plain').hidden = analysis;
  if (!analysis) {
    $('doc-text').placeholder = 'Коротко: что за документ, кто врач, что написано';
  }
}

$('btn-toggle-text').addEventListener('click', () => {
  $('text-block').hidden = false;
  $('doc-text').focus();
});

$('btn-ocr-again').addEventListener('click', () => {
  $('btn-ocr-again').hidden = true;
  $('btn-ocr').click();
});

$('doc-kind').addEventListener('change', applyDocKind);

$('btn-save-plain').addEventListener('click', async () => {
  setError('add-error', null);
  try {
    const kind = $('doc-kind').value || 'analysis';
    const text = $('doc-text').value.trim();
    if (!text && !photos.length) {
      setError('add-error', 'Добавьте текст или фото документа');
      return;
    }
    const saved = await state.store.addDocument({
      profileId: state.profile.id,
      measuredAt: $('doc-date').value,
      labId: $('doc-lab').value.trim() || null,
      note: text,
      measurements: [],
      kind,
    });
    await attachPhotos(saved.id);
    $('doc-text').value = '';
    await refreshLicense();
    resetHistoryFilters();
    await renderHistory();
    show('history');
  } catch (error) {
    setError('add-error', error.message);
  }
});

/** Чипы типов документов: показываем только те, что есть у профиля. */
function renderKindFilter(allDocs) {
  const box = $('kind-filter');
  if (!box) return;
  box.innerHTML = '';
  box.className = 'kind-grid';

  if (allDocs.length === 0) {
    box.hidden = true;
    return;
  }

  const counts = new Map();
  for (const doc of allDocs) {
    const kind = doc.kind ?? 'analysis';
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }

  // Категории — плитками, как в медкартах конкурентов: видно, что бывают не
  // только анализы (заключения, снимки, рецепты), и сколько чего.
  const addTile = (id, label, count, extra = '') => {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'kind-tile' + (state.docKindFilter === id && !state.favoritesOnly ? ' on' : '') + extra;
    tile.innerHTML = `<span class="kind-count">${count}</span><span class="kind-name">${escapeHtml(label)}</span>`;
    tile.addEventListener('click', async () => {
      state.docKindFilter = id;
      state.favoritesOnly = false;
      await renderHistory();
    });
    box.append(tile);
  };

  addTile('all', 'Все документы', allDocs.length, ' wide');
  for (const kind of DOC_KINDS) {
    const count = counts.get(kind.id) ?? 0;
    addTile(kind.id, kind.short, count);
  }

  // Избранное — не тип, а отдельная метка, поэтому чип добавляется своим флагом.
  const favorites = allDocs.filter((doc) => doc.favorite).length;
  const favChip = document.createElement('button');
  favChip.type = 'button';
  favChip.className = 'chip fav-chip' + (state.favoritesOnly ? ' on' : '');
  favChip.textContent = '★ Избранное' + (favorites ? ' · ' + favorites : '');
  favChip.addEventListener('click', async () => {
    state.favoritesOnly = !state.favoritesOnly;
    await renderHistory();
  });
  box.append(favChip);
  box.hidden = false;
}

// ---------------------------------------------------------------- копия на экране входа
//
// Если хранилище исчезло (очистили данные браузера, сменили устройство),
// восстановление изнутри настроек недоступно — туда не войти. Поэтому вход из
// копии живёт прямо на первом экране.

let lockBackup = null;

$('btn-lock-import').addEventListener('click', () => $('lock-import-file').click());

$('lock-import-file').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  setError('lock-error', null);
  try {
    lockBackup = { name: file.name, text: await file.text() };
    $('lock-restore-name').textContent = `Файл: ${file.name}`;
    $('lock-restore-phrase').value = '';
    $('lock-restore-block').hidden = false;
    $('lock-restore-phrase').focus();
  } catch (error) {
    setError('lock-error', error.message);
  }
});

$('btn-lock-restore-cancel').addEventListener('click', () => {
  lockBackup = null;
  $('lock-restore-block').hidden = true;
  $('lock-restore-phrase').value = '';
});

$('btn-lock-restore').addEventListener('click', async () => {
  setError('lock-error', null);
  if (!lockBackup) return;
  const phrase = $('lock-restore-phrase').value;
  if (!phrase) {
    setError('lock-error', 'Введите фразу от копии');
    return;
  }

  try {
    const { vault, items } = await importBackup(phrase, lockBackup.text);

    await state.storage.clear();
    await state.storage.set(ENVELOPE_KEY, vault.envelope);
    for (const item of items) {
      await state.storage.set(item.key, await encryptForCurrent(vault, item));
    }

    lockBackup = null;
    $('lock-restore-block').hidden = true;
    $('lock-restore-phrase').value = '';
    await openWithVault(vault);
  } catch (error) {
    setError('lock-error', error.message);
  }
});

// Поиск по истории: перерисовываем на каждый ввод — документов десятки.
$('doc-search').addEventListener('input', async (event) => {
  state.searchQuery = event.target.value;
  await renderHistory();
});

// ---------------------------------------------------------------- SOS-карточка

async function openSos() {
  setError('sos-error', null);
  const saved = await state.store.getSos(state.profile.id);
  const sos = normalizeSos(saved ?? {});

  $('sos-profile').textContent = `Профиль: ${state.profile?.label ?? ''}`;

  if ($('sos-blood').options.length === 1) {
    for (const group of BLOOD_GROUPS) $('sos-blood').add(new Option(group, group));
    for (const rh of RH) $('sos-rh').add(new Option(rh, rh));
  }

  $('sos-blood').value = sos.blood;
  $('sos-rh').value = sos.rh;
  $('sos-allergies').value = sos.allergies;
  $('sos-conditions').value = sos.conditions;
  $('sos-medications').value = sos.medications;
  $('sos-contact-name').value = sos.contactName;
  $('sos-contact-phone').value = sos.contactPhone;
  $('sos-note').value = sos.note;

  const lines = sosLines(sos);
  $('sos-card').innerHTML = lines.length
    ? `<div class="card sos-card">
        <div class="sos-head">SOS</div>
        ${lines.map((line) => `<div class="sos-row"><span class="sub">${escapeHtml(line.label)}</span><b>${escapeHtml(line.value)}</b></div>`).join('')}
      </div>`
    : '<div class="card sos-card"><div class="sub">Карточка пустая. Заполните — и она появится здесь в один тап.</div></div>';

  show('sos');
}

$('btn-sos').addEventListener('click', openSos);
$('btn-sos-back').addEventListener('click', () => show('health'));

$('form-sos').addEventListener('submit', async (event) => {
  event.preventDefault();
  setError('sos-error', null);
  try {
    const sos = normalizeSos({
      blood: $('sos-blood').value,
      rh: $('sos-rh').value,
      allergies: $('sos-allergies').value,
      conditions: $('sos-conditions').value,
      medications: $('sos-medications').value,
      contactName: $('sos-contact-name').value,
      contactPhone: $('sos-contact-phone').value,
      note: $('sos-note').value,
    });
    await state.store.saveSos(state.profile.id, sos);
    await openSos();
  } catch (error) {
    setError('sos-error', error.message);
  }
});

$('btn-sos-copy').addEventListener('click', async () => {
  const saved = await state.store.getSos(state.profile.id);
  const body = sosText(normalizeSos(saved ?? {}));
  try {
    await navigator.clipboard.writeText(body);
    $('btn-sos-copy').textContent = 'Скопировано';
    setTimeout(() => { $('btn-sos-copy').textContent = 'Скопировать текст'; }, 2000);
  } catch {
    setError('sos-error', body);
  }
});

// ---------------------------------------------------------------- «Спросить у истории»
//
// Без чата и без слова «ИИ»: четыре готовых вопроса, ответ — по сохранённым
// данным. Свободного ввода нет намеренно: вопрос «не по шаблону» превращался
// бы в «не понял», и это хуже, чем отсутствие чата.

const ASK_QUESTIONS = [
  ['Что вне нормы', 'что вне нормы'],
  ['Что изменилось', 'что изменилось'],
  ['Что пора пересдать', 'что пора пересдать'],
  ['Что я сдаю чаще', 'какие показатели я сдаю чаще всего'],
];

async function renderAskBlock() {
  const box = $('ask-chips');
  box.innerHTML = '';
  for (const [label, query] of ASK_QUESTIONS) {
    const chip = document.createElement('button');
    chip.className = 'chip';
    chip.textContent = label;
    chip.addEventListener('click', async () => {
      const docs = await state.store.listDocuments(state.profile.id);
      const text = assistantAnswer(query, { docs, intervals: state.intervals ?? {} });
      const box = $('ask-answer');
      box.hidden = false;
      box.innerHTML = `<div class="sub" style="margin-bottom:6px">${label}</div><div>${escapeHtml(text)}</div>`;
      box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
    box.append(chip);
  }
}

// Самостоятельный HTML для отправки: печатается в PDF из любого браузера,
// открывается даже без нашего приложения.
$('btn-summary-html').addEventListener('click', () => {
  if (!state.summaryCurrent) return;
  const html = summaryDocument(state.summaryCurrent);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `medcard-сводка-${todayIso()}.html`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
});

// ---------------------------------------------------------------- лекарства

async function openMeds() {
  setError('med-error', null);
  const events = await state.store.listEvents(state.profile.id);
  const groups = groupCourses(events);

  $('meds-summary').innerHTML = `
    <div class="card"><div class="title">${groups.active.length} принимаю сейчас</div><div class="sub">${groups.finished.length ? `завершено: ${groups.finished.length}` : 'завершённых нет'}</div></div>`;

  const box = $('meds-list');
  box.innerHTML = '';

  const section = (title, list) => {
    if (!list.length) return;
    const h = document.createElement('h3');
    h.textContent = title;
    box.append(h);
    for (const event of list) {
      const card = document.createElement('div');
      card.className = 'card button-card';
      card.innerHTML = `
        <div>
          <div class="title">${escapeHtml(event.title)}${event.dose ? ` · ${escapeHtml(event.dose)}` : ''}</div>
          <div class="sub">${escapeHtml(courseLine(event))}</div>
        </div>`;
      const del = document.createElement('button');
      del.className = 'ghost';
      del.textContent = '×';
      del.title = 'Убрать из списка';
      del.addEventListener('click', async () => {
        await state.store.deleteEvent(event.id);
        await openMeds();
      });
      card.append(del);
      box.append(card);
    }
  };

  section('Принимаю сейчас', groups.active);
  section('Запланировано', groups.planned);
  section('Завершено', groups.finished);

  if (!groups.active.length && !groups.planned.length && !groups.finished.length) {
    box.innerHTML = '<div class="card"><div class="sub">Лекарств пока нет. Добавьте препарат — даты появятся и под графиком динамики.</div></div>';
  }

  if (!$('med-start').value) $('med-start').value = todayIso();
  show('meds');
}

$('btn-meds').addEventListener('click', openMeds);
$('btn-meds-back').addEventListener('click', () => show('health'));

$('form-med').addEventListener('submit', async (event) => {
  event.preventDefault();
  setError('med-error', null);
  try {
    await state.store.addEvent({
      profileId: state.profile.id,
      kind: 'drug',
      title: $('med-title').value,
      dose: $('med-dose').value,
      startAt: $('med-start').value,
      endAt: $('med-end').value || null,
    });
    $('med-title').value = '';
    $('med-dose').value = '';
    $('med-end').value = '';
    await openMeds();
  } catch (error) {
    setError('med-error', error.message);
  }
});

// ---------------------------------------------------------------- календарь здоровья

const calState = { year: null, month: null, selected: null, items: [] };

async function openCalendar(y = null, m = null) {
  const now = new Date();
  calState.year = y ?? now.getFullYear();
  calState.month = m ?? now.getMonth();
  if (y === null) calState.selected = null;

  const [events, docs, vaccinations] = await Promise.all([
    state.store.listEvents(state.profile.id),
    state.store.listDocuments(state.profile.id),
    state.store.listVaccinations(state.profile.id),
  ]);

  calState.items = calendarItems({
    events,
    intervals: state.intervals ?? {},
    docs,
    vaccinations,
    vaccineCalendar: BELARUS_CALENDAR,
    birthDate: profileBirthDate(),
  });

  renderCalendar();
  show('calendar');
}

function renderCalendar() {
  $('cal-title').textContent = monthTitle(calState.year, calState.month);
  const grouped = groupByDate(calState.items);
  const grid = $('cal-grid');
  grid.innerHTML = '';

  for (const label of ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']) {
    const cell = document.createElement('div');
    cell.className = 'cal-wd';
    cell.textContent = label;
    grid.append(cell);
  }

  for (const week of monthGrid(calState.year, calState.month)) {
    for (const day of week) {
      const cell = document.createElement('button');
      cell.className = 'cal-day'
        + (day.inMonth ? '' : ' out')
        + (day.isToday ? ' today' : '')
        + (day.date === calState.selected ? ' sel' : '');
      cell.innerHTML = `<span>${day.day}</span>${grouped.has(day.date) ? '<i class="cal-dot"></i>' : ''}`;
      cell.addEventListener('click', () => {
        calState.selected = day.date;
        renderCalendar();
      });
      grid.append(cell);
    }
  }

  const dayBox = $('cal-day');
  const selected = calState.selected;
  if (!selected) {
    dayBox.innerHTML = '<div class="card"><div class="sub">Выберите день — покажу, что на него приходится.</div></div>';
    return;
  }
  const list = grouped.get(selected) ?? [];
  dayBox.innerHTML = list.length
    ? `<div class="card"><div class="title">${fmtDate(selected)}</div>${list.map((item) => `<div class="cal-item ${item.kind}">${escapeHtml(item.title)}</div>`).join('')}</div>`
    : `<div class="card"><div class="sub">${fmtDate(selected)} — ничего не запланировано</div></div>`;
}

$('btn-calendar').addEventListener('click', () => openCalendar());
$('btn-calendar-back').addEventListener('click', () => show('health'));
$('cal-prev').addEventListener('click', () => {
  const prev = new Date(calState.year, calState.month - 1, 1);
  openCalendar(prev.getFullYear(), prev.getMonth());
});
$('cal-next').addEventListener('click', () => {
  const next = new Date(calState.year, calState.month + 1, 1);
  openCalendar(next.getFullYear(), next.getMonth());
});

// ---------------------------------------------------------------- приватность и установка
//
// Счётчик внешних запросов — не декорация: берём реальные Resource Timing
// текущей страницы. Если бы приложение ходило на сервер, это было бы видно.

function renderPrivacy() {
  const countEl = $('privacy-count');
  const detailEl = $('privacy-detail');
  if (!countEl || !detailEl) return;

  let external = 0;
  try {
    for (const entry of performance.getEntriesByType('resource')) {
      const origin = new URL(entry.name, location.href).origin;
      if (origin !== location.origin) external += 1;
    }
  } catch {
    external = 0;
  }

  countEl.textContent = external === 0
    ? 'Внешних запросов: 0'
    : `Внешних запросов: ${external}`;
  detailEl.textContent = external === 0
    ? 'За эту сессию приложение не обращалось ни к одному чужому серверу.'
    : 'Проверьте список запросов в средствах разработчика — это не должно повторяться.';

  const installEl = $('install-state');
  if (installEl) {
    const standalone = window.matchMedia?.('(display-mode: standalone)')?.matches
      || window.navigator.standalone === true;
    installEl.textContent = standalone
      ? 'Приложение уже открыто как установленное.'
      : 'Сейчас открыто в браузере — иконку можно добавить по инструкции выше.';
  }
}

$('btn-settings').addEventListener('click', renderPrivacy);

// Кнопка в пустом состоянии истории ведёт к тому же действию, что и «+».
if ($('btn-first-doc')) $('btn-first-doc').addEventListener('click', () => $('btn-add-doc').click());

