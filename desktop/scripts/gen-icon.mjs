// Генерация иконки приложения/установщика из векторного логотипа.
// SVG → PNG (несколько размеров) → ICO. Без внешних бинарей (resvg — нативный,
// но ставится prebuilt'ом из npm).
import { Resvg } from '@resvg/resvg-js';
import pngToIco from 'png-to-ico';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SVG = path.join(__dirname, '..', '..', 'web', 'public', 'logo.svg');
const OUT_DIR = path.join(__dirname, '..', 'build');
fs.mkdirSync(OUT_DIR, { recursive: true });

const svg = fs.readFileSync(SVG);

function renderPng(size) {
  const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: size } });
  return resvg.render().asPng();
}

// PNG 512 — для будущих macOS/Linux сборок.
fs.writeFileSync(path.join(OUT_DIR, 'icon.png'), renderPng(512));

// ICO для Windows — набор размеров.
const sizes = [256, 128, 64, 48, 32, 16];
const buffers = sizes.map(renderPng);
const ico = await pngToIco(buffers);
fs.writeFileSync(path.join(OUT_DIR, 'icon.ico'), ico);

console.log('✅ Иконки готовы:', OUT_DIR);
