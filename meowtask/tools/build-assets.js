/*
 * Xuất mascot ra file SVG tĩnh (assets/cat/) từ nguồn duy nhất content/cat/cat-svg.js.
 * Chạy: node tools/build-assets.js
 * (Icon PNG được tạo bằng tools/make-icons.py từ meowtask-cat-head.svg.)
 */
const fs = require('fs');
const path = require('path');

globalThis.MeowTask = {};
require('../content/cat/cat-svg.js');

const ROOT = path.join(__dirname, '..');
const base = globalThis.MeowTask.catSvg.trim().replace('class="mt-cat-svg" ', '');

const VARIANTS = ['mt-eyes-open', 'mt-mouth', 'mt-eyes-happy', 'mt-eyes-sleep', 'mt-mouth-open', 'mt-wave-paw', 'mt-zzz', 'mt-sparkles', 'mt-paw-right'];
const STATES = {
  idle: ['mt-eyes-open', 'mt-mouth', 'mt-paw-right'],
  hover: ['mt-eyes-open', 'mt-mouth', 'mt-wave-paw'],
  happy: ['mt-eyes-happy', 'mt-mouth-open', 'mt-sparkles', 'mt-paw-right'],
  sleeping: ['mt-eyes-sleep', 'mt-mouth', 'mt-zzz', 'mt-paw-right']
};

function render(visible) {
  let svg = base;
  VARIANTS.filter((c) => !visible.includes(c)).forEach((c) => {
    // thêm display="none" cho nhóm có class chứa đúng tên biến thể
    svg = svg.replace(new RegExp(`class="([^"]*\\b${c}(?![\\w-])[^"]*)"`), 'class="$1" display="none"');
  });
  return svg;
}

const outDir = path.join(ROOT, 'assets', 'cat');
fs.mkdirSync(outDir, { recursive: true });
Object.entries(STATES).forEach(([name, visible]) => {
  fs.writeFileSync(path.join(outDir, `meowtask-cat-${name}.svg`), render(visible) + '\n');
});
fs.writeFileSync(path.join(outDir, 'meowtask-cat-head.svg'),
  render(STATES.idle).replace('viewBox="0 0 120 120"', 'viewBox="14 8 92 92"') + '\n');
console.log('Đã xuất SVG vào', outDir);
