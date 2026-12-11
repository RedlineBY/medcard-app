// Мини-график динамики: SVG-путь из точек. Без библиотек и canvas —
// чтобы работало офлайн и печаталось в PDF без растеризации.

/**
 * @param {Array<{value:number|null}>} points
 * @param {{width?:number,height?:number,padding?:number,refLow?:number|null,refHigh?:number|null}} options
 */
export function buildSparkline(points, options = {}) {
  const width = options.width ?? 120;
  const height = options.height ?? 32;
  const pad = options.padding ?? 3;
  const nums = (points ?? []).filter((p) => Number.isFinite(p?.value));
  if (!nums.length) return { path: null, band: null, dots: [], min: null, max: null };

  const values = nums.map((p) => p.value);
  const bounds = [...values];
  if (Number.isFinite(options.refLow)) bounds.push(options.refLow);
  if (Number.isFinite(options.refHigh)) bounds.push(options.refHigh);

  let min = Math.min(...bounds);
  let max = Math.max(...bounds);
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const span = max - min;
  min -= span * 0.05;
  max += span * 0.05;

  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  const x = (i) => pad + (nums.length === 1 ? innerW / 2 : (i * innerW) / (nums.length - 1));
  const y = (v) => pad + innerH - ((v - min) / (max - min)) * innerH;
  const round = (n) => Math.round(n * 10) / 10;

  const dots = nums.map((p, i) => ({ x: round(x(i)), y: round(y(p.value)), value: p.value }));
  const path = dots.map((d, i) => `${i === 0 ? 'M' : 'L'}${d.x} ${d.y}`).join(' ');

  let band = null;
  if (Number.isFinite(options.refLow) && Number.isFinite(options.refHigh)) {
    band = { y0: round(y(options.refHigh)), y1: round(y(options.refLow)) };
  }

  return { path, band, dots, min, max, width, height };
}
