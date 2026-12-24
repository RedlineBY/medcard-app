// Smoke-тесты Медкарты в настоящем Chromium (Playwright).
//
// Запуск: приложение должно быть на http://127.0.0.1:8777/ (python3 -m http.server),
// затем в папке e2e: npm install && npx playwright install chromium && node smoke.mjs
//
// Что проверяет (то, что юнит-тесты не ловят):
//   первый запуск → хранилище → профиль → добавление анализа текстом →
//   документ → отчёт → здоровье → поиск/категории → перезагрузка → офлайн.
//
// Если шаг упал — сохраняет скриншот fail-<время>-<шаг>.png и выходит с кодом 1.

import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:8777/';
const PHRASE = 'e2e-фраза-2026-12';
const SHOT_DIR = process.env.SHOT_DIR ?? '.';

let failed = 0;
let stepIndex = 0;
let page = null;
let context = null;
let browser = null;

async function step(name, fn) {
  stepIndex += 1;
  const started = Date.now();
  try {
    await fn();
    console.log(`✓ ${name} (${((Date.now() - started) / 1000).toFixed(1)} с)`);
  } catch (error) {
    failed += 1;
    console.error(`✗ ${name}\n  ${error.message.split('\n')[0]}`);
    if (page) {
      const file = `${SHOT_DIR}/fail-${Date.now()}-${stepIndex}.png`;
      await page.screenshot({ path: file, fullPage: true }).catch(() => {});
      console.error(`  скриншот: ${file}`);
      const visible = await page.evaluate(() =>
        [...document.querySelectorAll('.screen')].filter((s) => !s.hidden).map((s) => s.id)).catch(() => []);
      console.error('  экраны:', visible.join(', '));
    }
  }
}

const visible = (selector, timeout = 15000) =>
  page.locator(selector).first().waitFor({ state: 'visible', timeout });

const screenVisible = (id) => visible(`#screen-${id}`);

try {
  browser = await chromium.launch();
  context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: 'ru-RU',
    deviceScaleFactor: 2,
  });
  page = await context.newPage();

  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await step('первый запуск: экран входа', async () => {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await screenVisible('lock');
    assert.ok((await page.locator('#auth-title').innerText()).length > 3);
  });

  await step('создать хранилище', async () => {
    await page.fill('#passphrase', PHRASE);
    await page.fill('#passphrase2', PHRASE);
    await page.check('#understand');
    await page.click('#btn-submit');
    await screenVisible('profiles');
  });

  await step('создать первый профиль → сразу история', async () => {
    await page.fill('#profile-label', 'Я');
    await page.click('#form-profile button[type="submit"]');
    await screenVisible('history');
  });

  await step('пустая история: одна кнопка, без поиска и категорий', async () => {
    await visible('#history-empty');
    assert.ok(await page.locator('#btn-first-doc').isVisible());
    assert.ok(!(await page.locator('#doc-search').isVisible()), 'поиск не должен показываться на пустой истории');
    assert.ok(!(await page.locator('#kind-filter').isVisible()), 'категории не должны показываться на пустой истории');
  });

  await step('добавить анализ текстом', async () => {
    await page.click('#btn-first-doc');
    await screenVisible('add');
    await page.click('#btn-toggle-text');
    await page.fill('#doc-text', 'Гемоглобин    150    г/л    131 - 172\nЛимфоциты, %    52.2    %    19 - 37');
    await page.click('#btn-parse');
    await screenVisible('review');
    await page.click('#btn-save-doc');
    await screenVisible('history');
    await page.waitForSelector('#history-docs .card');
  });

  await step('документ открывается и показывает показатели', async () => {
    await page.locator('#history-docs .card').first().click();
    await screenVisible('doc');
    const summary = await page.locator('#doc-summary').innerText();
    assert.match(summary, /показател/i);
    assert.match((await page.locator('#doc-table').innerText()), /Гемоглобин/);
  });

  await step('категории документов: плитки с цифрами', async () => {
    await page.click('#btn-back-top');
    await screenVisible('history');
    await page.waitForSelector('#kind-filter .kind-tile');
    const tiles = await page.locator('#kind-filter .kind-tile').count();
    assert.ok(tiles >= 6, `ожидали минимум 6 плиток, есть ${tiles}`);
  });

  await step('поиск находит и не находит', async () => {
    await page.fill('#doc-search', 'лимфоцит');
    await page.waitForFunction(() => document.querySelectorAll('#history-docs .card').length === 1);
    await page.fill('#doc-search', 'несуществующий-запрос');
    await page.waitForSelector('#history-no-match', { state: 'visible' });
    await page.fill('#doc-search', '');
    await page.waitForFunction(() => document.querySelectorAll('#history-docs .card').length >= 1);
  });

  await step('вкладка «Здоровье»: прививки открываются и закрываются', async () => {
    await page.click('#tabbar [data-tab="health"]');
    await screenVisible('health');
    await page.click('#btn-vaccines');
    await screenVisible('vaccines');
    await page.click('#btn-vaccines-back');
    await screenVisible('health');
  });

  await step('вкладка «Отчёт» открывается (при пустой SOS-карточке)', async () => {
    await page.click('#tabbar [data-tab="history"]');
    await screenVisible('history');
    await page.click('#tabbar [data-tab="summary"]');
    await screenVisible('summary');
    const sheet = await page.locator('#summary-sheet').innerText();
    assert.match(sheet, /Сводка анализов/);
    // Таблицы сводки на телефоне должны прокручиваться внутри листа, а не
    // растягивать страницу по горизонтали (баг 24.12.2026).
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, `страница шире экрана на ${overflow}px`);
  });

  await step('после перезагрузки: вход по фразе и данные на месте', async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await screenVisible('lock');
    await page.fill('#passphrase', PHRASE);
    await page.click('#btn-submit');
    await screenVisible('profiles');
    await page.locator('#profile-list .profile-card').first().click();
    await screenVisible('history');
    await page.waitForSelector('#history-docs .card');
  });

  await step('офлайн: оболочка открывается из service worker', async () => {
    await page.waitForFunction(() => navigator.serviceWorker?.ready);
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await screenVisible('lock');
    await page.fill('#passphrase', PHRASE);
    await page.click('#btn-submit');
    await screenVisible('profiles');
    await context.setOffline(false);
  });

  await step('ошибок в консоли страницы нет', async () => {
    assert.deepEqual(pageErrors, [], pageErrors.join('\n'));
  });
} catch (error) {
  failed += 1;
  console.error('Сбой запуска Playwright:', error.message);
} finally {
  if (context) await context.setOffline(false).catch(() => {});
  if (browser) await browser.close().catch(() => {});
}

console.log(failed ? `\nПРОВАЛЕНО шагов: ${failed}` : '\nВсе шаги прошли');
process.exit(failed ? 1 : 0);
