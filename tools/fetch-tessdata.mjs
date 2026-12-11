// Скачать обученные данные для русского и английского в app/lang.
// Нужно один раз: без них tesseract.js тянет ~20 МБ с CDN при каждом новом
// браузере, а приложение обещает работу без сети.

import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';

const LANG_DIR = path.join(process.cwd(), 'lang');
const BASE = 'https://tessdata.projectnaptha.com/4.0.0';
const LANGS = ['rus', 'eng'];

fs.mkdirSync(LANG_DIR, { recursive: true });

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    https.get(url, (res) => {
      if (res.statusCode !== 200) {
        reject(new Error(`${url} → ${res.statusCode}`));
        res.resume();
        return;
      }
      res.pipe(file);
      file.on('finish', () => file.close(() => resolve(fs.statSync(dest).size)));
    }).on('error', reject);
  });
}

for (const lang of LANGS) {
  const dest = path.join(LANG_DIR, `${lang}.traineddata.gz`);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 1000) {
    console.log(`${lang}: уже есть (${Math.round(fs.statSync(dest).size / 1024)} КБ)`);
    continue;
  }
  const size = await download(`${BASE}/${lang}.traineddata.gz`, dest);
  console.log(`${lang}: скачано ${Math.round(size / 1024)} КБ → ${dest}`);
}
