// Оценка качества фото бланка до сохранения.
//
// Зачем: эксперимент на реальных снимках показал, что при чистом входе конвейер
// даёт 90%, а на мутном фото — 26%. Значит дешевле не пускать плохой кадр, чем
// потом править каждое поле руками.
//
// Здесь только арифметика и пороги (проверяются тестами); само измерение —
// в браузере: дисперсия лапласиана по яркости и размеры картинки.

const MIN_MEGAPIXELS = 0.6;
const MIN_PAPER_SHARE = 0.35;

/**
 * @param {{width:number,height:number,sharpness:number,paperShare?:number}} input
 *   paperShare — доля кадра, занятая светлой «бумагой» (0..1);
 * @returns {{level:'good'|'soft'|'blurry'|'small'|'far', ok:boolean, hints:string[]}}
 */
export function assessPhoto({ width, height, sharpness, paperShare = null }) {
  const hints = [];
  const megapixels = (Number(width) || 0) * (Number(height) || 0) / 1_000_000;
  const score = Number(sharpness) || 0;
  const share = paperShare == null ? null : Number(paperShare);

  if (megapixels < MIN_MEGAPIXELS) {
    hints.push('Мелкое фото: снимите ближе, чтобы бланк занимал кадр целиком.');
    return { level: 'small', ok: false, hints };
  }

  if (share != null && share < MIN_PAPER_SHARE) {
    hints.push('Бланк занимает малую часть кадра: подойдите ближе, оставьте по краям немного стола.');
    return { level: 'far', ok: false, hints };
  }

  if (score < 60) {
    hints.push('Похоже на смазанное фото: держите телефон неподвижно и снимите заново.');
    hints.push('Проверьте, что цифры читаются на экране без увеличения.');
    return { level: 'blurry', ok: false, hints };
  }

  if (score < 120) {
    hints.push('Резкость на грани: лучше переснять при более ярком свете.');
    return { level: 'soft', ok: true, hints };
  }

  return { level: 'good', ok: true, hints };
}

/** Доля «бумаги»: светлые пиксели выше порога Оцу. */
export function paperShareOf(gray) {
  if (!gray || !gray.length) return 0;

  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i += 1) hist[gray[i]] += 1;

  const total = gray.length;
  let sum = 0;
  for (let t = 0; t < 256; t += 1) sum += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 128;
  for (let t = 0; t < 256; t += 1) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const between = wB * wF * (sumB / wB - (sum - sumB) / wF) ** 2;
    if (between > best) {
      best = between;
      threshold = t;
    }
  }

  let bright = 0;
  for (let t = threshold + 1; t < 256; t += 1) bright += hist[t];
  return bright / total;
}

/** Дисперсия лапласиана по яркости — стандартная дешёвая мера резкости. */
export function laplacianVariance(gray, width, height) {
  if (!gray || width < 3 || height < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  let count = 0;

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const value = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - width] - gray[i + width];
      sum += value;
      sumSq += value * value;
      count += 1;
    }
  }

  if (!count) return 0;
  const mean = sum / count;
  return Math.max(0, sumSq / count - mean * mean);
}

export const PHOTO_LEVEL_TEXT = {
  good: 'резкость хорошая',
  soft: 'резкость на грани',
  blurry: 'похоже на смазанное',
  small: 'мелкое фото',
  far: 'бланк далеко',
};
