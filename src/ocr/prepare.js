// Подготовка картинки к OCR.
//
// Зачем: скриншот бланка бывает мелким (800×400), но чётким. Текст в нём
// читается, просто буквы мелкие для tesseract — он оценивает «135 dpi» и
// рассыпает строки. Увеличение такой картинки в 2–3 раза помогает, в отличие от
// апскейла размытого фото (там оно только добавляет времени).

export const OCR_TARGET_SHORT_SIDE = 1400;

/** Во сколько раз увеличить, чтобы короткая сторона дотянула до целевой. */
export function upscaleFactor(width, height) {
  const short = Math.min(Number(width) || 0, Number(height) || 0);
  if (!short) return 1;
  const factor = Math.ceil(OCR_TARGET_SHORT_SIDE / short);
  return Math.min(3, Math.max(1, factor));
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('не удалось прочитать картинку'));
    image.src = dataUrl;
  });
}

/** Увеличить картинку, если она мелкая. В Node (без DOM) возвращает как есть. */
export async function prepareForOcr(dataUrl) {
  if (typeof document === 'undefined') return dataUrl;

  const image = await loadImage(dataUrl);
  const factor = upscaleFactor(image.naturalWidth, image.naturalHeight);
  if (factor === 1) return dataUrl;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.naturalWidth * factor);
  canvas.height = Math.round(image.naturalHeight * factor);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}
