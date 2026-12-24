// Сводка для врача в виде HTML. Одна разметка на два применения:
//   • приложение вставляет её в экран и печатает через window.print();
//   • утилита собирает самостоятельный HTML и печатает headless-Chrome в PDF.
//
// Печать — способ отдать данные без сервера: PDF собирается браузером, ничего
// не уходит в сеть, а файл остаётся у пользователя (ТЗ §11).

import { sosLines } from './sos.js';

const FLAG_TEXT = { normal: 'норма', high: 'выше', low: 'ниже', abnormal: 'вне нормы', unknown: '—' };
const TREND_TEXT = { up: 'рост', down: 'снижение', flat: 'без изменений' };

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function fmtValue(row) {
  if (row == null) return '—';
  if (typeof row === 'string') return row;
  return String(Number(Number(row).toFixed(3)));
}

function refText(point) {
  if (!point) return '—';
  if (point.refLow != null && point.refHigh != null) return `${point.refLow}–${point.refHigh}`;
  if (point.refHigh != null) return `< ${point.refHigh}`;
  if (point.refLow != null) return `> ${point.refLow}`;
  return '—';
}

/** Разметка сводки: заголовок, отклонения, показатели, документы, дисклеймер. */
export function summaryMarkup(summary) {
  const period = summary.period.from
    ? `${fmtDate(summary.period.from)} — ${fmtDate(summary.period.to)}`
    : 'всё время';

  const deviations = summary.deviations.length
    ? summary.deviations.map((d) => `<tr>
        <td>${escapeHtml(d.name)}</td>
        <td>${escapeHtml(fmtValue(d.value))}</td>
        <td>${escapeHtml(d.unit ?? '')}</td>
        <td>${escapeHtml(d.refText)}</td>
        <td class="flag ${d.flag}">${FLAG_TEXT[d.flag]}</td>
        <td>${fmtDate(d.date)}</td>
      </tr>`).join('')
    : '<tr><td colspan="6" class="sub">Отклонений от референса нет</td></tr>';

  const analytes = summary.analytes.map((a) => `<tr>
      <td>${escapeHtml(a.name)}</td>
      <td>${a.latest ? escapeHtml(fmtValue(a.latest.value)) : '—'}</td>
      <td>${escapeHtml(a.unit ?? '')}</td>
      <td>${escapeHtml(a.refText)}</td>
      <td>${a.latest ? fmtDate(a.latest.date) : '—'}</td>
      <td>${TREND_TEXT[a.trend] ?? '—'}</td>
    </tr>`).join('');

  const documents = summary.documents
    .map((d) => `<li>${fmtDate(d.date)}${d.lab ? ` · ${escapeHtml(d.lab)}` : ''} — показателей: ${d.count}</li>`)
    .join('');

  // Приём препаратов печатаем до исходных документов: врачу важно видеть даты
  // рядом с отклонениями, но без наших выводов о причине.
  const events = (summary.events ?? []).length
    ? `<h3>Приём препаратов и события</h3>
       <ul>${summary.events.map((event) => `<li>${fmtDate(event.startAt)}${event.endAt
      ? ` — ${fmtDate(event.endAt)}`
      : ' — по настоящее'} · ${escapeHtml(event.title)}${event.dose ? `, ${escapeHtml(event.dose)}` : ''}</li>`).join('')}</ul>`
    : '';

  // Прививки и SOS — рядом с препаратами: врач видит их на одном листе.
  const vaccinations = (summary.vaccinations ?? []).length
    ? `<h3>Прививки (по записям пользователя)</h3>
       <ul>` + summary.vaccinations.map((item) => `<li>` + fmtDate(item.doneAt) + (item.series ? ' · серия ' + escapeHtml(item.series) : '') + (item.clinic ? ' · ' + escapeHtml(item.clinic) : '') + ' — ' + escapeHtml(item.name) + '</li>').join('') + '</ul>'
    : '';

  const sosRows = sosLines(summary.sos);
  const sos = sosRows.length
    ? `<h3>SOS-карточка (по словам пользователя)</h3>
       <div class="sheet-scroll"><table><tbody>` + sosRows.map((line) => `<tr><td>` + escapeHtml(line.label) + '</td><td>' + escapeHtml(line.value) + '</td></tr>').join('') + '</tbody></table></div>'
    : '';

  return `
    <h1>Сводка анализов · ${escapeHtml(summary.profile.label)}</h1>
    <p class="meta">Период: ${period} · сформировано ${fmtDate(summary.generatedAt)}</p>
    <h3>Отклонения от референса</h3>
    <div class="sheet-scroll">
    <table>
      <thead><tr><th>Показатель</th><th>Значение</th><th>Ед.</th><th>Референс</th><th>Флаг</th><th>Дата</th></tr></thead>
      <tbody>${deviations}</tbody>
    </table>
    </div>
    <h3>Показатели</h3>
    <div class="sheet-scroll">
    <table>
      <thead><tr><th>Показатель</th><th>Последнее</th><th>Ед.</th><th>Референс</th><th>Дата</th><th>Динамика</th></tr></thead>
      <tbody>${analytes}</tbody>
    </table>
    </div>
    ${events}
    ${vaccinations}
    ${sos}
    <h3>Исходные документы</h3>
    <ul>${documents}</ul>
    <div class="disclaimer">
      Данные сформированы пользователем из личной истории анализов.
      Не являются медицинским документом и не заменяют заключение врача.
    </div>`;
}

/** Самостоятельная страница для печати в PDF (без оболочки приложения). */
export function summaryDocument(summary) {
  // Прививки и SOS — рядом с препаратами: врач видит их на одном листе.
  const vaccinations = (summary.vaccinations ?? []).length
    ? `<h3>Прививки (по записям пользователя)</h3>
       <ul>` + summary.vaccinations.map((item) => `<li>` + fmtDate(item.doneAt) + (item.series ? ' · серия ' + escapeHtml(item.series) : '') + (item.clinic ? ' · ' + escapeHtml(item.clinic) : '') + ' — ' + escapeHtml(item.name) + '</li>').join('') + '</ul>'
    : '';

  const sosRows = sosLines(summary.sos);
  const sos = sosRows.length
    ? `<h3>SOS-карточка (по словам пользователя)</h3>
       <table><tbody>` + sosRows.map((line) => `<tr><td>` + escapeHtml(line.label) + '</td><td>' + escapeHtml(line.value) + '</td></tr>').join('') + '</tbody></table>'
    : '';

  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<title>Сводка для врача · ${escapeHtml(summary.profile.label)}</title>
<style>
  @page { size: A4; margin: 18mm 16mm; }
  body { font: 12px/1.45 "Segoe UI", Roboto, Arial, sans-serif; color: #16202b; margin: 0; }
  h1 { font-size: 18px; color: #1f3a5f; margin: 0 0 4px; }
  h3 { font-size: 13px; margin: 16px 0 6px; }
  .meta { color: #5b6472; font-size: 11px; margin: 0 0 14px; }
  table { border-collapse: collapse; width: 100%; font-size: 11px; page-break-inside: auto; }
  th, td { border-bottom: 1px solid #d7dee8; padding: 5px 6px; text-align: left; }
  th { background: #eef2f8; color: #5b6472; font-weight: 600; }
  tr { page-break-inside: avoid; }
  .flag.high, .flag.abnormal { color: #a4232b; font-weight: 700; }
  .flag.low { color: #2e5a88; font-weight: 700; }
  .flag.normal { color: #1f7a4d; }
  .sub { color: #5b6472; }
  ul { margin: 0; padding-left: 18px; }
  .disclaimer { margin-top: 18px; padding-top: 8px; border-top: 1px solid #d7dee8; color: #5b6472; font-size: 10px; }
</style>
</head>
<body>
${summaryMarkup(summary)}
</body>
</html>`;
}
