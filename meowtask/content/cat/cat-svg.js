/*
 * Linh vật của MeowTask – thiết kế gốc, vẽ bằng SVG thuần.
 *
 * Mọi con vật dùng CHUNG một bộ khung (đầu, mắt mở / cười / ngủ, thân, chân, khăn quàng, chân vẫy,
 * zzz, lấp lánh) với cùng tên class, nên CSS (cat.css) tạo chuyển động cho mọi trạng thái
 * is-idle / is-hover / is-happy / is-sleeping mà không cần viết riêng cho từng con.
 * Mỗi con chỉ khác: bảng màu, tai, đuôi, hoa văn trên mặt, mũi, mõm, ria.
 */
(function (root) {
  'use strict';

  const LINE_W = 2.4;

  /* ------------------------------ từng con vật ------------------------------ */

  const SPECIES = {
    cat: {
      label: 'Mèo', name: 'Miu', sound: 'Meow!',
      C: { line: '#7a5a46', fur: '#fff6e6', patch: '#e9bf8f', innerEar: '#f6c1c4', blush: '#f6aeb4', eye: '#4a3428' },
      tail: (C) => `
    <path d="M84 100 C 104 100, 110 84, 104 70 C 101 63, 94 64, 96 71 C 100 82, 96 91, 82 92 Z"
          fill="${C.fur}" stroke="${C.line}" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M100 66.5 C 103 69, 104 73, 103.5 76 L 97 74 C 97.2 71, 97 68.5, 96 67 C 97 65.6, 98.8 65.6, 100 66.5 Z" fill="${C.patch}"/>`,
      earL: (C) => `
      <path d="M27 46 L 30 17 C 30.5 13.5, 33.5 13, 36 15 L 52 30 Z" fill="${C.patch}" stroke="${C.line}" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M32.5 37 L 34 22 L 44.5 31 Z" fill="${C.innerEar}"/>`,
      earR: (C) => `
      <path d="M93 46 L 90 17 C 89.5 13.5, 86.5 13, 84 15 L 68 30 Z" fill="${C.fur}" stroke="${C.line}" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M87.5 37 L 86 22 L 75.5 31 Z" fill="${C.innerEar}"/>`,
      markings: (C) => `
    <!-- mảng lông caramel trên đầu -->
    <path d="M30.5 42 C 34 32, 44 27, 54 26.2 C 50 32, 44 38, 36 43.5 C 34 44.5, 31 44, 30.5 42 Z" fill="${C.patch}"/>
    <path d="M57 26 L 59 33 M63 26 L 61 33" stroke="${C.patch}" stroke-width="2.4" stroke-linecap="round"/>`,
      nose: () => `
    <path d="M57.4 63.6 h5.2 c .8 0 1.2 .9 .7 1.5 l -2.6 2.6 c -.4 .4 -1 .4 -1.4 0 l -2.6 -2.6 c -.5 -.6 -.1 -1.5 .7 -1.5 Z" fill="#e58f98"/>`,
      whiskers: true
    },

    dog: {
      label: 'Chó', name: 'Lu', sound: 'Gâu gâu!',
      C: { line: '#76563f', fur: '#f8e8d0', patch: '#c98d59', innerEar: '#f6c1c4', blush: '#f4a9ae', eye: '#43301f' },
      blushX: [38.5, 81.5],
      tail: (C) => `
    <path d="M84 99 C 96 97, 102 87, 100.5 77 C 100 72.5, 94.5 72.5, 94.8 77.5 C 95.2 85, 91 90.5, 83 91.5 Z"
          fill="${C.patch}" stroke="${C.line}" stroke-width="2.4" stroke-linejoin="round"/>`,
      // tai cụp: vẽ SAU mặt để rủ xuống hai bên má
      front: true,
      earL: (C) => `
      <path d="M40 31 C 27 25, 14 35, 14.5 52 C 15 62, 22 68.5, 28.5 64.5 C 33.5 61, 33 47, 42 35.5 Z"
            fill="${C.patch}" stroke="${C.line}" stroke-width="2.4" stroke-linejoin="round"/>`,
      earR: (C) => `
      <path d="M80 31 C 93 25, 106 35, 105.5 52 C 105 62, 98 68.5, 91.5 64.5 C 86.5 61, 87 47, 78 35.5 Z"
            fill="${C.patch}" stroke="${C.line}" stroke-width="2.4" stroke-linejoin="round"/>`,
      markings: (C) => `
    <ellipse cx="76.5" cy="55" rx="10.5" ry="9.5" fill="${C.patch}" opacity=".45"/>
    <path d="M60 25.5 C 64 25.5, 66 29, 63.5 33 C 61.8 35.5, 58.2 35.5, 56.5 33 C 54 29, 56 25.5, 60 25.5 Z" fill="${C.patch}" opacity=".7"/>`,
      muzzle: () => `
    <ellipse cx="60" cy="69" rx="12.5" ry="8.6" fill="#fffaf1"/>`,
      nose: () => `
    <ellipse cx="60" cy="64.6" rx="4.8" ry="3.5" fill="#43301f"/>
    <ellipse cx="58.6" cy="63.5" rx="1.5" ry=".9" fill="#fff" opacity=".75"/>`,
      whiskers: false
    },

    otter: {
      label: 'Rái cá', name: 'Bông', sound: 'Ụt ịt!',
      C: { line: '#664531', fur: '#b98761', patch: '#946546', face: '#f6e7d1', innerEar: '#946546', blush: '#f0a3a3', eye: '#33241a' },
      tail: (C) => `
    <path d="M84 102 C 100 105, 112 99, 114.5 88 C 115.5 83.5, 111 82.5, 109 86 C 105 93, 96 95.5, 84 94 Z"
          fill="${C.fur}" stroke="${C.line}" stroke-width="2.4" stroke-linejoin="round"/>`,
      earL: (C) => `
      <circle cx="31.5" cy="38" r="7.5" fill="${C.fur}" stroke="${C.line}" stroke-width="2.4"/>
      <circle cx="31.8" cy="38.6" r="3.6" fill="${C.patch}"/>`,
      earR: (C) => `
      <circle cx="88.5" cy="38" r="7.5" fill="${C.fur}" stroke="${C.line}" stroke-width="2.4"/>
      <circle cx="88.2" cy="38.6" r="3.6" fill="${C.patch}"/>`,
      markings: (C) => `
    <path d="M60 57.5 C 74 57.5, 86 61.5, 88.5 69.5 C 90 77.5, 77 82.5, 60 82.5 C 43 82.5, 30 77.5, 31.5 69.5 C 34 61.5, 46 57.5, 60 57.5 Z" fill="${C.face}"/>
    <path d="M47 30 C 52 27.5, 68 27.5, 73 30" fill="none" stroke="${C.patch}" stroke-width="2.4" stroke-linecap="round" opacity=".55"/>`,
      nose: () => `
    <path d="M55.2 62.4 h9.6 c 1.4 0 2.1 1.5 1.2 2.5 l -3.8 3.7 c -.9 .9 -2.4 .9 -3.3 0 l -3.8 -3.7 c -.9 -1 -.2 -2.5 1.2 -2.5 Z" fill="#33241a"/>`,
      whiskers: true,
      belly: (C) => `<ellipse cx="60" cy="95" rx="15" ry="9" fill="${C.face}"/>`,
      paw: 'patch'
    },

    rabbit: {
      label: 'Thỏ', name: 'Mochi', sound: 'Chíp chíp!',
      C: { line: '#7a5a46', fur: '#fffdf8', patch: '#efdccb', innerEar: '#f6c1c4', blush: '#f6aeb4', eye: '#4a3428' },
      tail: (C) => `
    <circle cx="89" cy="100" r="8.5" fill="${C.fur}" stroke="${C.line}" stroke-width="2.4"/>
    <path d="M85 98 q 3 -3 6 0" fill="none" stroke="${C.patch}" stroke-width="2" stroke-linecap="round"/>`,
      earL: (C) => `
      <path d="M43.5 33 C 35 19, 32.5 4, 39.5 1.5 C 46.5 -0.5, 52.5 14, 52.5 29.5 Z" fill="${C.fur}" stroke="${C.line}" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M44 26 C 39.5 16, 38.5 8, 41.2 6.6 C 44 5.4, 47.5 15, 48 25 Z" fill="${C.innerEar}"/>`,
      earR: (C) => `
      <path d="M76.5 33 C 85 19, 87.5 4, 80.5 1.5 C 73.5 -0.5, 67.5 14, 67.5 29.5 Z" fill="${C.fur}" stroke="${C.line}" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M76 26 C 80.5 16, 81.5 8, 78.8 6.6 C 76 5.4, 72.5 15, 72 25 Z" fill="${C.innerEar}"/>`,
      markings: () => '',
      nose: () => `
    <ellipse cx="60" cy="64.6" rx="3.2" ry="2.4" fill="#e58f98"/>`,
      whiskers: true
    },

    panda: {
      label: 'Gấu trúc', name: 'Đậu', sound: 'Ư ử~',
      C: { line: '#463b37', fur: '#fffdfa', patch: '#463b37', innerEar: '#6a5c56', blush: '#f6aeb4', eye: '#120d0b', eyeArc: '#fffaf2' },
      tail: (C) => `
    <circle cx="88" cy="101" r="6.5" fill="${C.fur}" stroke="${C.line}" stroke-width="2.4"/>`,
      earL: (C) => `
      <circle cx="33" cy="35" r="9.5" fill="${C.patch}" stroke="${C.line}" stroke-width="2.4"/>
      <circle cx="33.5" cy="36" r="4.4" fill="${C.innerEar}"/>`,
      earR: (C) => `
      <circle cx="87" cy="35" r="9.5" fill="${C.patch}" stroke="${C.line}" stroke-width="2.4"/>
      <circle cx="86.5" cy="36" r="4.4" fill="${C.innerEar}"/>`,
      markings: (C) => `
    <!-- vẽ bằng path (không dùng transform: cat.css đặt transform-box: fill-box làm lệch tâm xoay) -->
    <path d="M37 51 C 40 45.5, 47.5 46, 51 50 C 54.5 54.5, 53.5 63, 48 66.5 C 42.5 69.5, 35.5 65.5, 35 59 C 34.8 56, 35.5 53.5, 37 51 Z" fill="${C.patch}"/>
    <path d="M83 51 C 80 45.5, 72.5 46, 69 50 C 65.5 54.5, 66.5 63, 72 66.5 C 77.5 69.5, 84.5 65.5, 85 59 C 85.2 56, 84.5 53.5, 83 51 Z" fill="${C.patch}"/>`,
      nose: (C) => `
    <ellipse cx="60" cy="65" rx="4.2" ry="2.9" fill="${C.patch}"/>`,
      whiskers: false,
      paw: 'patch',
      bellyLine: false
    },

    fox: {
      label: 'Cáo', name: 'Cam', sound: 'Hí hí!',
      C: { line: '#7a4a30', fur: '#f2a35f', patch: '#5b3a2a', face: '#fff6ea', innerEar: '#fff1e2', blush: '#f49a8f', eye: '#3a2418' },
      tail: (C) => `
    <path d="M84 100 C 104 104, 117 88, 110.5 69.5 C 107.5 61.5, 98 62, 99 70 C 101 82, 96 92, 82 92 Z"
          fill="${C.fur}" stroke="${C.line}" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M110.4 69.4 C 107.5 61.6, 98.2 62.1, 99.1 70.1 C 99.6 73.5, 101.8 75.6, 104.2 76 C 107.2 75.8, 109.8 73.3, 110.4 69.4 Z" fill="${C.face}"/>`,
      earL: (C) => `
      <path d="M28 48 L 26.5 13.5 C 26.5 9.5, 30.5 8.5, 33.5 10.5 L 54 30 Z" fill="${C.fur}" stroke="${C.line}" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M26.9 22.5 L 26.5 13.5 C 26.5 9.5, 30.5 8.5, 33.5 10.5 L 39.5 16.2 Z" fill="${C.patch}"/>
      <path d="M32 40 L 31.5 22 L 46 32 Z" fill="${C.innerEar}"/>`,
      earR: (C) => `
      <path d="M92 48 L 93.5 13.5 C 93.5 9.5, 89.5 8.5, 86.5 10.5 L 66 30 Z" fill="${C.fur}" stroke="${C.line}" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M93.1 22.5 L 93.5 13.5 C 93.5 9.5, 89.5 8.5, 86.5 10.5 L 80.5 16.2 Z" fill="${C.patch}"/>
      <path d="M88 40 L 88.5 22 L 74 32 Z" fill="${C.innerEar}"/>`,
      markings: (C) => `
    <path d="M60 60.5 C 66 67, 80 63, 95.2 61.2 C 94.5 74.5, 81 82.2, 60 82.2 C 39 82.2, 25.5 74.5, 24.8 61.2 C 40 63, 54 67, 60 60.5 Z" fill="${C.face}"/>`,
      nose: () => `
    <path d="M57 63.4 h6 c .9 0 1.4 1 .8 1.7 l -3 2.8 c -.5 .4 -1.1 .4 -1.6 0 l -3 -2.8 c -.6 -.7 -.1 -1.7 .8 -1.7 Z" fill="#3a2418"/>`,
      whiskers: false,
      belly: (C) => `<ellipse cx="60" cy="96" rx="14" ry="8.5" fill="${C.face}"/>`
    }
  };

  const ORDER = ['cat', 'dog', 'otter', 'rabbit', 'panda', 'fox'];

  /* ------------------------------ bộ khung chung ------------------------------ */

  const NOTE = '#ffe28a';
  const SCARF = '#9fbf9a';
  const SCARF_DARK = '#86a882';

  function build(id) {
    const sp = SPECIES[id] || SPECIES.cat;
    const C = sp.C;
    const eyeArc = C.eyeArc || C.eye;
    const paw = sp.paw ? C[sp.paw] : C.fur;
    const [bx1, bx2] = sp.blushX || [36.5, 83.5];
    const ears = `
    <g class="mt-ear mt-ear-left">${sp.earL(C)}
    </g>
    <g class="mt-ear mt-ear-right">${sp.earR(C)}
    </g>`;
    const belly = sp.belly
      ? sp.belly(C)
      : sp.bellyLine === false ? '' : `<path d="M50 92 C 52 99, 68 99, 70 92" fill="none" stroke="${C.patch}" stroke-width="2" stroke-linecap="round" opacity=".7"/>`;
    const pawLines = paw === C.fur ? C.line : 'rgba(255,255,255,.55)';

    return `
<svg class="mt-cat-svg" data-species="${id}" viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <ellipse class="mt-shadow" cx="60" cy="113" rx="30" ry="4.5" fill="#5b4030" opacity=".16"/>

  <g class="mt-tail">${sp.tail(C)}
  </g>

  <g class="mt-body">
    <path d="M32 106 C 28 88, 38 74, 60 74 C 82 74, 92 88, 88 106 C 86 111, 34 111, 32 106 Z"
          fill="${C.fur}" stroke="${C.line}" stroke-width="${LINE_W}" stroke-linejoin="round"/>
    ${belly}
    <g class="mt-paw mt-paw-left">
      <ellipse cx="48" cy="107" rx="8" ry="5.2" fill="${paw}" stroke="${C.line}" stroke-width="2.2"/>
      <path d="M46 104.5 v4 M50 104.5 v4" stroke="${pawLines}" stroke-width="1.2" stroke-linecap="round" opacity=".5"/>
    </g>
    <g class="mt-paw mt-paw-right">
      <ellipse cx="72" cy="107" rx="8" ry="5.2" fill="${paw}" stroke="${C.line}" stroke-width="2.2"/>
      <path d="M70 104.5 v4 M74 104.5 v4" stroke="${pawLines}" stroke-width="1.2" stroke-linecap="round" opacity=".5"/>
    </g>
  </g>

  <g class="mt-head">${sp.front ? '' : ears}
    <path d="M60 25 C 85 25, 98 38, 98 56 C 98 74, 82 84, 60 84 C 38 84, 22 74, 22 56 C 22 38, 35 25, 60 25 Z"
          fill="${C.fur}" stroke="${C.line}" stroke-width="${LINE_W}"/>${sp.markings(C)}${sp.front ? ears : ''}

    <g class="mt-eyes mt-eyes-open">
      <g class="mt-eye"><ellipse cx="45" cy="57" rx="4.6" ry="5.6" fill="${C.eye}"/><circle cx="46.6" cy="54.8" r="1.6" fill="#fff"/></g>
      <g class="mt-eye"><ellipse cx="75" cy="57" rx="4.6" ry="5.6" fill="${C.eye}"/><circle cx="76.6" cy="54.8" r="1.6" fill="#fff"/></g>
    </g>
    <g class="mt-eyes mt-eyes-happy" fill="none" stroke="${eyeArc}" stroke-width="2.8" stroke-linecap="round">
      <path d="M39.5 59 Q 45 51.5, 50.5 59"/>
      <path d="M69.5 59 Q 75 51.5, 80.5 59"/>
    </g>
    <g class="mt-eyes mt-eyes-sleep" fill="none" stroke="${eyeArc}" stroke-width="2.6" stroke-linecap="round">
      <path d="M39.5 57 Q 45 62, 50.5 57"/>
      <path d="M69.5 57 Q 75 62, 80.5 57"/>
    </g>

    <ellipse class="mt-blush" cx="${bx1}" cy="67" rx="6" ry="3.6" fill="${C.blush}" opacity=".75"/>
    <ellipse class="mt-blush" cx="${bx2}" cy="67" rx="6" ry="3.6" fill="${C.blush}" opacity=".75"/>
${sp.muzzle ? sp.muzzle(C) : ''}${sp.nose(C)}
    <path class="mt-mouth" d="M53.5 69.5 Q 56.8 73, 60 69.4 Q 63.2 73, 66.5 69.5" fill="none" stroke="${C.line}" stroke-width="2" stroke-linecap="round"/>
    <path class="mt-mouth-open" d="M55.5 69.5 Q 60 77.5, 64.5 69.5 Z" fill="#d9707c" stroke="${C.line}" stroke-width="1.8" stroke-linejoin="round"/>
${sp.whiskers ? `
    <g stroke="${C.line}" stroke-width="1.3" stroke-linecap="round" opacity=".55">
      <path d="M27 63 L 16 61 M27 67.5 L 17 69"/>
      <path d="M93 63 L 104 61 M93 67.5 L 103 69"/>
    </g>` : ''}
  </g>

  <!-- khăn quàng xanh dịu + "giấy note" nhỏ – điểm nhấn liên quan tới Todo -->
  <g class="mt-scarf">
    <path d="M36 79.5 C 48 86, 72 86, 84 79.5 L 85 85 C 72 91.5, 48 91.5, 35 85 Z" fill="${SCARF}" stroke="${C.line}" stroke-width="2" stroke-linejoin="round"/>
    <g class="mt-tag">
      <rect x="53" y="86" width="14" height="13" rx="2.2" fill="${NOTE}" stroke="${C.line}" stroke-width="1.8" transform="rotate(-6 60 92)"/>
      <path d="M56.2 92.4 l 2.6 2.6 l 5 -5.4" fill="none" stroke="${SCARF_DARK}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" transform="rotate(-6 60 92)"/>
    </g>
  </g>

  <!-- chân vẫy (chỉ hiện khi hover) -->
  <g class="mt-wave-paw">
    <path d="M84 86 C 92 80, 96 72, 98 64" fill="none" stroke="${C.line}" stroke-width="10.5" stroke-linecap="round"/>
    <path d="M84 86 C 92 80, 96 72, 98 64" fill="none" stroke="${paw}" stroke-width="6.2" stroke-linecap="round"/>
    <circle cx="98.6" cy="61.6" r="6.6" fill="${paw}" stroke="${C.line}" stroke-width="2.2"/>
    <circle cx="98.6" cy="62.6" r="2" fill="${sp.paw ? 'rgba(255,255,255,.35)' : C.innerEar}"/>
  </g>

  <g class="mt-zzz" fill="${C.line}" font-family="Georgia, serif" font-weight="700">
    <text class="mt-z mt-z1" x="92" y="30" font-size="12">z</text>
    <text class="mt-z mt-z2" x="100" y="20" font-size="9">z</text>
    <text class="mt-z mt-z3" x="106" y="12" font-size="7">z</text>
  </g>

  <g class="mt-sparkles" fill="${NOTE}" stroke="#d9a94a" stroke-width="1">
    <path class="mt-spark mt-spark1" d="M14 30 l 2 5 l 5 2 l -5 2 l -2 5 l -2 -5 l -5 -2 l 5 -2 Z"/>
    <path class="mt-spark mt-spark2" d="M104 34 l 1.6 4 l 4 1.6 l -4 1.6 l -1.6 4 l -1.6 -4 l -4 -1.6 l 4 -1.6 Z"/>
    <path class="mt-spark mt-spark3" d="M20 84 l 1.3 3.2 l 3.2 1.3 l -3.2 1.3 l -1.3 3.2 l -1.3 -3.2 l -3.2 -1.3 l 3.2 -1.3 Z"/>
  </g>
</svg>`;
  }

  const cache = {};
  const svg = (id) => {
    const k = SPECIES[id] ? id : 'cat';
    return (cache[k] = cache[k] || build(k));
  };

  const mascots = {
    ORDER,
    DEFAULT: 'cat',
    has: (id) => !!SPECIES[id],
    svg,
    /** { id, label: 'Mèo', name: 'Miu', full: 'Mèo Miu', sound } */
    info(id) {
      const k = SPECIES[id] ? id : 'cat';
      const s = SPECIES[k];
      return { id: k, label: s.label, name: s.name, full: `${s.label} ${s.name}`, sound: s.sound, noun: s.label.toLowerCase() };
    },
    list: () => ORDER.map((id) => mascots.info(id))
  };

  root.MeowTask = root.MeowTask || {};
  root.MeowTask.mascots = mascots;
  root.MeowTask.catSvg = svg('cat'); // giữ tương thích
})(typeof globalThis !== 'undefined' ? globalThis : this);
