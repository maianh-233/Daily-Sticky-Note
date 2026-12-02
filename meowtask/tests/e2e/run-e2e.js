/*
 * Kiểm thử end-to-end MeowTask trên trình duyệt THẬT (Edge hoặc Chrome/Chromium) với extension thật.
 * Điều khiển qua Chrome DevTools Protocol – không cần cài thêm thư viện.
 *
 * Chạy:  node tests/e2e/run-e2e.js [--browser "<đường dẫn msedge.exe|chrome>"] [--shots <thư mục ảnh>]
 * Edge/Chromium: nạp extension bằng --load-extension.
 * Google Chrome (v137+ bỏ qua --load-extension): tự chuyển sang --remote-debugging-pipe + CDP Extensions.loadUnpacked.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const EXT = path.resolve(__dirname, '..', '..');
const args = process.argv.slice(2);
const argVal = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const BROWSER = argVal('--browser') || [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/microsoft-edge', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].find((p) => fs.existsSync(p));
const SHOTS = argVal('--shots') || path.join(__dirname, 'screenshots');
const W = 1280, H = 800;

globalThis.MeowTask = {};
require('../../storage/schema.js');
const S = globalThis.MeowTask.schema;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, cond, info) {
  results.push({ name, ok: !!cond, info });
  console.log(`${cond ? '  ✔' : '  ✘'} ${name}${!cond && info !== undefined ? '  → ' + JSON.stringify(info) : ''}`);
}

/* ---------------- trang thử nghiệm: CSS "phá" giao diện + CSP chặt + phím tắt ---------------- */
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Trang thử</title>
<style>*{font-size:30px!important;font-family:serif!important;box-sizing:content-box!important}
div{display:flex!important;padding:20px!important}button{background:red!important;color:yellow!important}
meowtask-root{display:none!important}body{height:3000px}</style></head>
<body><h1>Trang web thử nghiệm</h1><p>Nội dung trang.</p>
<script>window.__keys=0;document.addEventListener('keydown',function(){window.__keys++});</script></body></html>`;

function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        // CSP chặt: không cho style inline => kiểm tra extension không phụ thuộc style inline
        'Content-Security-Policy': "default-src 'self'; style-src 'self' 'sha256-" +
          require('crypto').createHash('sha256').update(PAGE.match(/<style>([\s\S]*?)<\/style>/)[1]).digest('base64') +
          "'; script-src 'unsafe-inline'"
      });
      res.end(PAGE);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

/* ---------------- CDP tối giản ---------------- */
class CDP {
  /** transport: WebSocket (Edge, --load-extension) hoặc pipe (Chrome, Extensions.loadUnpacked) */
  constructor({ ws, pipe }) {
    this.id = 0;
    this.pending = new Map();
    this.handlers = [];
    const onText = (text) => {
      const msg = JSON.parse(text);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      } else if (msg.method) this.handlers.forEach((h) => h(msg));
    };
    if (ws) {
      this.ws = new WebSocket(ws);
      this.ws.onmessage = (m) => onText(m.data);
      this._write = (t) => this.ws.send(t);
    } else {
      let buf = '';
      pipe.read.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        let i;
        while ((i = buf.indexOf('\0')) >= 0) { onText(buf.slice(0, i)); buf = buf.slice(i + 1); }
      });
      this._write = (t) => pipe.write.write(t + '\0');
    }
  }
  open() { return this.ws ? new Promise((r, j) => { this.ws.onopen = r; this.ws.onerror = j; }) : Promise.resolve(); }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    this._write(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  on(h) { this.handlers.push(h); }
}

async function main() {
  if (!BROWSER) throw new Error('Không tìm thấy trình duyệt. Dùng --browser <đường dẫn>.');
  fs.mkdirSync(SHOTS, { recursive: true });
  const server = await startServer();
  const URL = `http://127.0.0.1:${server.address().port}/page.html`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meowtask-e2e-'));
  // Google Chrome (bản thường) bỏ qua --load-extension từ v137 → dùng pipe + Extensions.loadUnpacked.
  const usePipe = /chrome(\.exe)?$/i.test(BROWSER) && !/edge/i.test(BROWSER);
  const common = ['--headless=new', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', `--window-size=${W},${H}`];
  const proc = usePipe
    ? spawn(BROWSER, [...common, '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', 'about:blank'],
      { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
    : spawn(BROWSER, [...common, '--remote-debugging-port=0', `--load-extension=${EXT}`, `--disable-extensions-except=${EXT}`, 'about:blank'],
      { stdio: 'ignore' });
  cleanup = () => { try { proc.kill(); server.close(); } catch (_) { /* ignore */ } };

  let cdp;
  if (usePipe) {
    cdp = new CDP({ pipe: { write: proc.stdio[3], read: proc.stdio[4] } });
    const r = await cdp.send('Extensions.loadUnpacked', { path: EXT });
    console.log('  (Chrome: nạp extension qua CDP Extensions.loadUnpacked, id=' + r.id + ')');
  } else {
    let port;
    for (let i = 0; i < 60 && !port; i++) {
      await sleep(250);
      try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch (_) { /* chờ */ }
    }
    const ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    cdp = new CDP({ ws: ver.webSocketDebuggerUrl });
  }
  await cdp.open();

  const errors = [];
  cdp.on((m) => {
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value || a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !/favicon/.test(m.params.entry.url || '')) errors.push(m.params.entry.text);
  });

  // tìm service worker của extension
  let sw;
  for (let i = 0; i < 40 && !sw; i++) {
    const { targetInfos } = await cdp.send('Target.getTargets');
    sw = targetInfos.find((t) => t.type === 'service_worker' && t.url.endsWith('/background/service-worker.js'));
    if (!sw) await sleep(250);
  }
  check('Extension được nạp, service worker chạy', !!sw);
  const swSession = (await cdp.send('Target.attachToTarget', { targetId: sw.targetId, flatten: true })).sessionId;
  await cdp.send('Runtime.enable', {}, swSession);
  const storage = async () => (await cdp.send('Runtime.evaluate', {
    expression: 'chrome.storage.local.get(null)', awaitPromise: true, returnByValue: true
  }, swSession)).result.value;

  /* ---------- mở tab ---------- */
  async function openTab(url) {
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const sid = (await cdp.send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
    for (const d of ['Runtime.enable', 'Page.enable', 'DOM.enable', 'Log.enable']) await cdp.send(d, {}, sid);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false }, sid);
    await cdp.send('Page.navigate', { url }, sid);
    const t = makeTab(sid, targetId);
    await t.waitFor('.mt-app.is-ready');
    return t;
  }

  function makeTab(sid, targetId) {
    const send = (m, p) => cdp.send(m, p, sid);
    const tab = {
      sid, targetId, send,
      async shadow() {
        const { root } = await send('DOM.getDocument', { depth: -1, pierce: true });
        const find = (n) => {
          if (n.nodeName === 'MEOWTASK-ROOT') return n;
          for (const c of n.children || []) { const r = find(c); if (r) return r; }
          return null;
        };
        const host = find(root);
        return host && host.shadowRoots && host.shadowRoots[0] ? host.shadowRoots[0].nodeId : 0;
      },
      async node(sel) {
        const sh = await tab.shadow();
        if (!sh) return 0;
        return (await send('DOM.querySelector', { nodeId: sh, selector: sel })).nodeId;
      },
      async count(sel) {
        const sh = await tab.shadow();
        return sh ? (await send('DOM.querySelectorAll', { nodeId: sh, selector: sel })).nodeIds.length : 0;
      },
      async call(sel, fn, ...a) {
        const nodeId = await tab.node(sel);
        if (!nodeId) throw new Error('Không thấy phần tử ' + sel);
        const { object } = await send('DOM.resolveNode', { nodeId });
        const r = await send('Runtime.callFunctionOn', {
          objectId: object.objectId, functionDeclaration: fn.toString(),
          arguments: a.map((value) => ({ value })), returnByValue: true, awaitPromise: true
        });
        return r.result.value;
      },
      async exists(sel) { return !!(await tab.node(sel)); },
      async waitFor(sel, ms = 5000) {
        const end = Date.now() + ms;
        while (Date.now() < end) { if (await tab.exists(sel).catch(() => false)) return true; await sleep(100); }
        return false;
      },
      async center(sel) {
        const nodeId = await tab.node(sel);
        const { model } = await send('DOM.getBoxModel', { nodeId });
        const q = model.border;
        return { x: (q[0] + q[4]) / 2, y: (q[1] + q[5]) / 2 };
      },
      async mouse(type, x, y, extra = {}) {
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, pointerType: 'mouse', ...extra });
      },
      async click(sel) {
        await tab.call(sel, function () { this.scrollIntoView({ block: 'nearest' }); });
        const c = await tab.center(sel);
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x, y: c.y, button: 'none', buttons: 0 });
        await tab.mouse('mousePressed', c.x, c.y);
        await tab.mouse('mouseReleased', c.x, c.y);
        await sleep(120);
      },
      async type(sel, text) {
        await tab.call(sel, function () { this.focus(); });
        await send('Input.insertText', { text });
      },
      async setValue(sel, v) {
        await tab.call(sel, function (val) { this.value = val; this.dispatchEvent(new Event('input', { bubbles: true })); }, v);
      },
      async text(sel) { return tab.call(sel, function () { return this.textContent.replace(/\s+/g, ' ').trim(); }); },
      async cls(sel) { return tab.call(sel, function () { return this.className; }); },
      async evalPage(expr) { return (await send('Runtime.evaluate', { expression: expr, returnByValue: true })).result.value; },
      async shot(name) {
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(data, 'base64'));
      }
    };
    return tab;
  }

  const panelOpen = async (t) => /\bis-open\b/.test(await t.cls('.mt-panel'));
  const tasks = async () => (await storage()).meow_tasks || [];

  /* =============================== KỊCH BẢN =============================== */
  console.log('\n[1] Chú mèo');
  const t1 = await openTab(URL);
  await sleep(400);
  const st0 = await storage();
  check('Schema được khởi tạo (schemaVersion=3)', st0.meow_meta && st0.meow_meta.schemaVersion === 3, st0.meow_meta);
  const catW = await t1.call('.mt-cat', function () { return getComputedStyle(this).width; });
  check('CSS được cô lập bằng Shadow DOM (mèo 84px dù trang ép font 30px, CSP chặt, ẩn meowtask-root)', catW === '84px', catW);
  const hostVisible = await t1.evalPage("getComputedStyle(document.querySelector('meowtask-root')).display");
  check('Host không bị CSS của trang ẩn đi', hostVisible === 'block', hostVisible);
  const cat0 = await t1.center('.mt-cat');
  const vw = await t1.evalPage('document.documentElement.clientWidth'); // trừ thanh cuộn của trang
  const vh = await t1.evalPage('document.documentElement.clientHeight');
  check('Vị trí mặc định: góc dưới bên phải (né thanh cuộn)', Math.abs(cat0.x - (vw - 16 - 42)) < 3 && Math.abs(cat0.y - (vh - 16 - 42)) < 3, { cat0, vw, vh });
  await t1.shot('01-idle');

  await t1.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cat0.x, y: cat0.y, button: 'none' });
  await sleep(700);
  check('Hover: mèo chuyển trạng thái is-hover', /is-hover/.test(await t1.cls('.mt-cat')));
  check('Hover: hiện bong bóng thoại', /is-visible/.test(await t1.cls('.mt-bubble')) && (await t1.text('.mt-bubble')).length > 3, await t1.text('.mt-bubble'));
  await t1.shot('02-hover');

  console.log('\n[2] Mở / đóng bảng');
  await t1.click('.mt-cat');
  await sleep(500);
  check('Click lần 1: mở bảng Todo', await panelOpen(t1));
  check('Bong bóng thoại ẩn khi mở bảng', !/is-visible/.test(await t1.cls('.mt-bubble')));
  check('Mèo chuyển sang Happy khi mở bảng', /is-happy/.test(await t1.cls('.mt-cat')));
  await sleep(600);
  check('Không tự đóng lại sau 1 lần click', await panelOpen(t1));
  check('Ngày hiển thị đúng tiếng Việt', (await t1.text('.mt-date')) === S.formatLongDate(new Date()), await t1.text('.mt-date'));
  const btnColor = await t1.call('[data-act="add"]', function () { return getComputedStyle(this).color; });
  check('Chữ trên nút chính đủ tương phản (màu sáng trên nền nâu)', btnColor === 'rgb(255, 250, 242)', btnColor);
  await t1.shot('03-panel-empty');
  await t1.click('.mt-cat');
  await sleep(400);
  check('Click lần 2: đóng bảng', !(await panelOpen(t1)));
  await t1.click('.mt-cat');
  await sleep(400);
  await t1.click('.mt-header [data-act="close"]');
  await sleep(300);
  const cat1 = await t1.center('.mt-cat');
  check('Nút đóng riêng hoạt động, mèo giữ nguyên vị trí', !(await panelOpen(t1)) && cat1.x === cat0.x && cat1.y === cat0.y);

  console.log('\n[3] Thêm công việc');
  await t1.click('.mt-cat');
  await sleep(350);
  await t1.click('[data-act="add"]');
  await sleep(300);
  check('Mở biểu mẫu thêm công việc', await t1.exists('.mt-sheet.is-open .mt-form'));
  await t1.click('.mt-form [data-act="save"]');
  await sleep(300);
  check('Không cho lưu khi thiếu tiêu đề (hiện lỗi)', (await t1.text('[data-err="title"]')).length > 0 && (await tasks()).length === 0);

  await t1.type('#mt-f-title', 'Viết báo cáo tuần');
  const keysBefore = await t1.evalPage('window.__keys');
  await t1.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', text: 'a' });
  await t1.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA' });
  check('Gõ phím trong MeowTask không kích hoạt phím tắt của website', (await t1.evalPage('window.__keys')) === keysBefore);
  await t1.setValue('#mt-f-title', 'Viết báo cáo tuần');
  await t1.click('[data-quick="0"]');
  await t1.setValue('#mt-f-time', '23:59');
  await t1.click('.mt-seg-high span');
  const longNotes = 'Yêu cầu:\n- Tổng hợp số liệu\n- Gửi trước 17h\n\n' + Array.from({ length: 60 }, (_, i) => `Dòng ghi chú số ${i + 1}: nội dung khá dài để kiểm tra cuộn.`).join('\n');
  await t1.setValue('#mt-f-notes', longNotes);
  await t1.shot('04-form');
  await t1.click('.mt-form [data-act="save"]');
  await sleep(600);
  let ts = await tasks();
  const today = S.dateKey(new Date());
  check('Lưu công việc vào chrome.storage.local', ts.length === 1 && ts[0].title === 'Viết báo cáo tuần', ts.map((t) => t.title));
  check('Lưu đúng deadline, giờ, ưu tiên, ghi chú dài nhiều dòng',
    ts[0] && ts[0].deadlineDate === today && ts[0].deadlineTime === '23:59' && ts[0].priority === 'high' && ts[0].notes === longNotes);
  check('Biểu mẫu đóng và danh sách cập nhật', !(await t1.exists('.mt-sheet.is-open')) && (await t1.count('.mt-task')) === 1);

  const addQuick = async (title, setup) => {
    await t1.click('[data-act="add"]');
    await sleep(250);
    await t1.setValue('#mt-f-title', title);
    if (setup) await setup();
    await t1.click('.mt-form [data-act="save"]');
    await sleep(500);
  };
  const y = new Date(); y.setDate(y.getDate() - 1);
  await addQuick('Gọi điện cho khách hàng', async () => { await t1.click('[data-quick="1"]'); await t1.click('.mt-seg-low span'); });
  await addQuick('Nộp hồ sơ (quá hạn)', async () => { await t1.setValue('#mt-f-date', S.dateKey(y)); await t1.setValue('#mt-f-time', '09:00'); });
  await addQuick('Đọc sách 20 phút (không deadline)');
  ts = await tasks();
  check('Tạo được 4 công việc (có/không deadline, quá hạn, sắp tới)', ts.length === 4, ts.length);
  const ovText = await t1.text('.mt-overview');
  check('Tổng quan hôm nay: Tổng 3, quá hạn 1, 0%', /Tổng\s*3/.test(ovText) && /Quá hạn\s*1/.test(ovText) && /0\s*%/.test(ovText), ovText);
  check('Việc quá hạn có dấu hiệu nhận biết', (await t1.count('.mt-task.is-overdue')) === 1);
  const tabsFit = await t1.call('.mt-tabs', function () { return this.scrollWidth <= this.clientWidth + 1; });
  check('Thanh chế độ xem hiển thị đủ 5 tab (kể cả số đếm), không tràn', tabsFit);
  await t1.shot('05-list-today');

  console.log('\n[4] Hoàn thành / bỏ hoàn thành');
  const firstSel = `.mt-task[data-id="${ts[0].id}"]`;
  const tBefore = Date.now();
  await t1.click(`${firstSel} .mt-check`);
  await sleep(600);
  ts = await tasks();
  const t0 = ts.find((t) => t.title === 'Viết báo cáo tuần');
  check('Đánh dấu hoàn thành: trạng thái completed + thời gian thực', t0.status === 'completed' && t0.completedAt >= tBefore - 1000 && t0.completedAt <= Date.now() + 1000);
  check('Hiển thị "Đã hoàn thành lúc …" trong danh sách', (await t1.text(`${firstSel} .mt-done-at`)).includes('Đã hoàn thành lúc ' + S.formatDateTime(t0.completedAt)));
  check('Tiến độ cập nhật (1/3 = 33%)', /33\s*%/.test(await t1.text('.mt-ov-percent')), await t1.text('.mt-ov-percent'));
  await t1.shot('06-completed');
  await t1.click(`${firstSel} .mt-check`);
  await sleep(600);
  const t0b = (await tasks()).find((t) => t.id === t0.id);
  check('Bỏ đánh dấu: về pending và xóa thời gian hoàn thành', t0b.status === 'pending' && t0b.completedAt === null);

  console.log('\n[5] Chỉnh sửa');
  await t1.click(`${firstSel} [data-act="edit"]`);
  await sleep(300);
  check('Form sửa hiển thị dữ liệu hiện tại', (await t1.call('#mt-f-title', function () { return this.value; })) === 'Viết báo cáo tuần');
  await t1.setValue('#mt-f-title', 'Viết báo cáo tuần (bản cuối)');
  await sleep(1100);
  await t1.click('.mt-form [data-act="save"]');
  await sleep(600);
  ts = await tasks();
  const ed = ts.find((t) => t.id === t0.id);
  check('Sửa không tạo task mới, giữ ngày tạo, cập nhật ngày sửa',
    ts.length === 4 && ed.title === 'Viết báo cáo tuần (bản cuối)' && ed.createdAt === t0.createdAt && ed.updatedAt > ed.createdAt);

  console.log('\n[6] Xem chi tiết');
  await t1.click(`${firstSel} [data-act="details"]`);
  await sleep(350);
  check('Mở màn hình chi tiết', await t1.exists('.mt-sheet.is-open .mt-details'));
  const scrollable = await t1.call('.mt-notes-full', function () { return this.scrollHeight > this.clientHeight + 20 && getComputedStyle(this).overflowY === 'auto'; });
  check('Ghi chú dài có thanh cuộn riêng', scrollable);
  const full = await t1.call('.mt-notes-full', function () { return this.textContent; });
  check('Hiển thị toàn bộ ghi chú nhiều dòng', full === longNotes);
  const panelH = await t1.call('.mt-panel', function () { return this.getBoundingClientRect().height; });
  check('Ghi chú dài không làm vỡ bố cục (bảng giữ chiều cao)', panelH <= 600, panelH);
  const dText = await t1.text('.mt-details');
  check('Chi tiết có ngày tạo, cập nhật, deadline, ưu tiên, trạng thái', ['Ngày tạo', 'Cập nhật', 'Deadline', 'Mức ưu tiên', 'Trạng thái'].every((k) => dText.includes(k)));
  await t1.shot('07-details');
  await t1.click('.mt-details [data-act="edit"]');
  await sleep(300);
  check('Có nút chỉnh sửa ngay trong màn hình chi tiết', await t1.exists('.mt-sheet.is-open .mt-form'));
  await t1.click('.mt-form [data-act="cancel"]');
  await sleep(350);
  check('Hủy sửa quay lại màn hình chi tiết', await t1.exists('.mt-sheet.is-open .mt-details'));
  await t1.click('.mt-details [data-act="close"]');
  await sleep(300);

  console.log('\n[7] Xóa');
  const delId = ts.find((t) => t.title.startsWith('Đọc sách')).id;
  await t1.click(`.mt-task[data-id="${delId}"] [data-act="delete"]`);
  await sleep(250);
  check('Hiện hộp thoại xác nhận trước khi xóa', await t1.exists('.mt-dialog'));
  await t1.shot('08-confirm-delete');
  await t1.click('.mt-dialog [data-r="0"]');
  await sleep(300);
  check('Bấm Hủy: không xóa', (await tasks()).length === 4);
  await t1.click(`.mt-task[data-id="${delId}"] [data-act="delete"]`);
  await sleep(250);
  await t1.click('.mt-dialog [data-r="1"]');
  await sleep(500);
  check('Xác nhận: xóa khỏi storage & danh sách', (await tasks()).length === 3 && !(await t1.exists(`.mt-task[data-id="${delId}"]`)));

  console.log('\n[8] Chế độ xem');
  for (const [view, expect] of [['upcoming', 1], ['overdue', 1], ['completed', 0], ['all', 3], ['today', 2]]) {
    await t1.click(`[data-view="${view}"]`);
    await sleep(200);
    const n = await t1.count('.mt-task');
    check(`Chế độ "${view}" hiển thị ${expect} việc`, n === expect, n);
  }
  await t1.click('[data-view="all"]');
  await sleep(200);
  await t1.shot('09-all');
  await t1.click('[data-view="today"]');

  console.log('\n[9] Kéo thả & lưu vị trí');
  const c = await t1.center('.mt-cat');
  await t1.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x, y: c.y, button: 'none' });
  await t1.mouse('mousePressed', c.x, c.y);
  for (let i = 1; i <= 12; i++) await t1.mouse('mouseMoved', c.x + (200 - c.x) * i / 12, c.y + (200 - c.y) * i / 12);
  await t1.mouse('mouseReleased', 200, 200);
  await sleep(500);
  const moved = await t1.center('.mt-cat');
  check('Kéo thả mèo tới vị trí mới', Math.abs(moved.x - 200) < 3 && Math.abs(moved.y - 200) < 3, moved);
  check('Kéo thả không làm bật/tắt bảng', await panelOpen(t1));
  const ui = (await storage()).meow_ui;
  check('Lưu vị trí mèo vào storage', ui && ui.catPos && ui.catPos.fx < 0.2, ui && ui.catPos);
  const pr = await t1.call('.mt-panel', function () { const r = this.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; });
  check('Bảng đi theo mèo và nằm trọn trong màn hình', pr[0] >= 0 && pr[1] >= 0 && pr[2] <= W && pr[3] <= H, pr);
  await t1.shot('10-dragged');

  console.log('\n[10] Tải lại trang & đồng bộ nhiều tab');
  await t1.send('Page.reload', {});
  await sleep(300);
  await t1.waitFor('.mt-app.is-ready');
  await sleep(400);
  const after = await t1.center('.mt-cat');
  check('Sau khi tải lại: mèo giữ vị trí', Math.abs(after.x - 200) < 3 && Math.abs(after.y - 200) < 3, after);
  check('Sau khi tải lại: trạng thái bảng (đang mở) được giữ', await panelOpen(t1));
  check('Sau khi tải lại: dữ liệu còn nguyên', (await t1.count('.mt-task')) === 2);
  check('Bảng tự mở lại khi tải trang KHÔNG giành focus của website',
    (await t1.evalPage("document.activeElement === document.querySelector('meowtask-root')")) === false);
  await t1.evalPage("document.querySelector('meowtask-root').remove()");
  await sleep(200);
  check('Website xoá phần tử của MeowTask → mèo tự gắn lại', await t1.evalPage("!!document.querySelector('meowtask-root')"));

  const t2 = await openTab(URL);
  await sleep(500);
  check('Tab thứ 2: cùng dữ liệu & trạng thái', (await panelOpen(t2)) && (await t2.count('.mt-task')) === 2);
  const someId = (await tasks()).find((t) => t.title.startsWith('Nộp hồ sơ')).id;
  await t2.click(`.mt-task[data-id="${someId}"] .mt-check`);
  await sleep(700);
  check('Hoàn thành ở tab 2 → tab 1 tự cập nhật', /is-done/.test(await t1.cls(`.mt-task[data-id="${someId}"]`)));
  await t2.click('.mt-cat');
  await sleep(500);
  check('Đóng bảng ở tab 2 → trạng thái đồng bộ sang tab 1', !(await panelOpen(t1)));

  console.log('\n[11] Phím tắt & màn hình nhỏ');
  await t1.send('Emulation.setDeviceMetricsOverride', { width: 420, height: 520, deviceScaleFactor: 1, mobile: false });
  await sleep(400);
  await t1.click('.mt-cat');
  await sleep(400);
  const pr2 = await t1.call('.mt-panel', function () { const r = this.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; });
  check('Màn hình nhỏ 420×520: bảng không tràn', pr2[0] >= 0 && pr2[1] >= 0 && pr2[2] <= 420 && pr2[3] <= 520, pr2);
  await t1.shot('11-small');
  await t1.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(300);
  check('Esc đóng bảng', !(await panelOpen(t1)));

  console.log('\n[12] Popup');
  await t1.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  const extId = sw.url.split("/")[2];
  const { targetId: popTarget } = await cdp.send('Target.createTarget', { url: `chrome-extension://${extId}/popup/popup.html` });
  const popSid = (await cdp.send('Target.attachToTarget', { targetId: popTarget, flatten: true })).sessionId;
  await cdp.send('Runtime.enable', {}, popSid);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 560, deviceScaleFactor: 1, mobile: false }, popSid);
  await sleep(800);
  const pe = async (expr) => (await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, popSid)).result.value;
  const popTotal = await pe("document.getElementById('pp-total').textContent");
  check('Popup hiển thị thống kê hôm nay từ storage', popTotal === '2', popTotal);
  const { data: popShot } = await cdp.send('Page.captureScreenshot', { format: 'png' }, popSid);
  fs.writeFileSync(path.join(SHOTS, '12-popup.png'), Buffer.from(popShot, 'base64'));
  await pe("document.getElementById('pp-visible').click()");
  await sleep(500);
  check('Popup: tắt "Hiện mèo" → mèo ẩn trên trang', /is-hidden/.test(await t1.cls('.mt-app')));
  await pe("document.getElementById('pp-visible').click()");
  await sleep(500);
  check('Popup: bật lại → mèo hiện', !/is-hidden/.test(await t1.cls('.mt-app')));

  // chọn linh vật khác (v1.6)
  check('Popup: có 6 bạn đồng hành để chọn, đang chọn Mèo', (await pe("document.querySelectorAll('input[name=mascot]').length")) === 6 &&
    (await pe("document.querySelector('input[name=mascot]:checked').value")) === 'cat');
  const sp0 = await t1.call('.mt-cat', function () { return this.getBoundingClientRect().left; });
  await pe("document.querySelector('input[name=mascot][value=otter]').click()");
  await sleep(600);
  const species = await t1.call('.mt-cat-svg', function () { return this.dataset.species; });
  check('Chọn Rái cá → con vật trên trang đổi ngay, không cần tải lại', species === 'otter', species);
  check('Đổi con vật giữ nguyên vị trí & tiêu đề theo tên mới', (await t1.call('.mt-cat', function () { return this.getBoundingClientRect().left; })) === sp0 &&
    /Rái cá Bông/.test(await t1.call('.mt-cat', function () { return this.title; })));
  check('Popup: chữ đổi theo con vật ("Hiện rái cá trên các trang web")', /Hiện rái cá trên/.test(await pe("document.getElementById('pp-visible').closest('label').textContent")));
  const { data: popShot2 } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: 320, height: 1100, scale: 1 } }, popSid);
  fs.writeFileSync(path.join(SHOTS, '12b-popup-mascot.png'), Buffer.from(popShot2, 'base64'));
  await t1.shot('12c-otter-page');
  for (const m of ['dog', 'rabbit', 'panda', 'fox']) {
    await pe(`document.querySelector('input[name=mascot][value=${m}]').click()`);
    await sleep(350);
    check(`Chọn ${m} → hiện đúng con vật`, (await t1.call('.mt-cat-svg', function () { return this.dataset.species; })) === m);
  }
  await pe("document.querySelector('input[name=mascot][value=cat]').click()");
  await sleep(400);
  check('Chọn lại Mèo', (await t1.call('.mt-cat-svg', function () { return this.dataset.species; })) === 'cat');
  await pe("document.getElementById('pp-reset').click()");
  await sleep(500);
  const back = await t1.center('.mt-cat');
  const vw2 = await t1.evalPage('document.documentElement.clientWidth');
  check('Popup: đưa mèo về góc dưới bên phải', Math.abs(back.x - (vw2 - 58)) < 3, back);
  await cdp.send('Target.closeTarget', { targetId: popTarget });

  console.log('\n[13] Trạng thái ngủ');
  // đưa chuột ra khỏi linh vật: bước trước để chuột nằm đúng chỗ con vật vừa được vẽ lại => trình duyệt coi là đang rê chuột
  await t1.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 200, y: 300, button: 'none', buttons: 0 });
  await sleep(150);
  await cdp.send('Runtime.evaluate', {
    expression: "chrome.storage.local.get('meow_settings').then(d => chrome.storage.local.set({ meow_settings: { ...d.meow_settings, sleepAfterMinutes: 0.02 } }))",
    awaitPromise: true
  }, swSession);
  await sleep(2200);
  await t1.shot('13-sleeping');
  check('Không thao tác một lúc → mèo chuyển sang Sleeping', /is-sleeping/.test(await t1.cls('.mt-cat')));
  await t1.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 300, y: 300, button: 'none' });
  await sleep(200);
  check('Có thao tác trên trang → mèo thức dậy', !/is-sleeping/.test(await t1.cls('.mt-cat')));
  await cdp.send('Runtime.evaluate', {
    expression: "chrome.storage.local.get('meow_settings').then(d => chrome.storage.local.set({ meow_settings: { ...d.meow_settings, sleepAfterMinutes: 2 } }))",
    awaitPromise: true
  }, swSession);

  console.log('\n[13b] Lịch hẹn & nhắc việc (v1.1)');
  if (!(await panelOpen(t1))) { await t1.click('.mt-cat'); await sleep(400); }
  await t1.click('[data-act="add"]');
  await sleep(300);
  check('Mục Địa điểm ẩn khi loại là Công việc', await t1.call('[data-only="event"]', function () { return this.hidden; }));
  check('Chưa có giờ → ô Nhắc bị khóa', await t1.call('#mt-f-remind', function () { return this.disabled; }));
  await t1.click('.mt-seg-kind input[value="event"]');
  await sleep(150);
  check('Chọn Lịch hẹn → hiện ô Địa điểm', !(await t1.call('[data-only="event"]', function () { return this.hidden; })));
  await t1.type('#mt-f-title', 'Tiếp khách công ty ABC');
  await t1.type('#mt-f-location', 'Nhà hàng Sen');
  const tmr = new Date(); tmr.setDate(tmr.getDate() + 1);
  await t1.setValue('#mt-f-date', S.dateKey(tmr));
  await t1.setValue('#mt-f-time', '09:00');
  await sleep(100);
  check('Có giờ → ô Nhắc tự chọn "Trước 1 giờ" cho lịch hẹn', (await t1.call('#mt-f-remind', function () { return this.value; })) === '60');
  await t1.shot('13b-event-form');
  await t1.click('.mt-form [data-act="save"]');
  await sleep(600);
  const ev = (await tasks()).find((x) => x.title === 'Tiếp khách công ty ABC');
  check('Lưu lịch hẹn với kind/location/remindBefore', ev && ev.kind === 'event' && ev.location === 'Nhà hàng Sen' && ev.remindBefore === 60, ev);
  await t1.click('[data-view="all"]').catch(() => {});
  await sleep(300);
  check('Danh sách hiển thị nhãn Lịch hẹn + địa điểm', (await t1.count('.mt-chip-event')) >= 1 && (await t1.exists('.mt-location')));
  await t1.shot('13b-event-list');

  const swEval = async (expression) => (await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, swSession)).result.value;
  check('Alarm kiểm tra nhắc việc mỗi phút đã được đặt', !!(await swEval("chrome.alarms.get('meow:tick').then(a => a && a.periodInMinutes)")));
  const notified = await swEval(`(async () => {
    const d = new Date(Date.now() + 10 * 60000);
    const pad = (n) => String(n).padStart(2, '0');
    const r = await MeowTask.repo.create({ title: 'Gọi điện cho khách', deadlineDate: MeowTask.schema.dateKey(d),
      deadlineTime: pad(d.getHours()) + ':' + pad(d.getMinutes()), remindBefore: 15 });
    await checkReminders();
    const all = await chrome.notifications.getAll();
    const st = (await chrome.storage.local.get('meow_notify')).meow_notify || {};
    return { id: r.task.id, shown: !!all['meow:task:' + r.task.id], fired: !!(st.fired || {})[r.task.id] };
  })()`);
  check('Việc sắp đến giờ → service worker gửi thông báo nhắc', notified && notified.fired && notified.shown, notified);
  const badge = await swEval('chrome.action.getBadgeText({})');
  check('Biểu tượng extension hiện số việc hôm nay', /^\d+$/.test(badge || ''), badge);

  console.log('\n[13c] Lịch lặp lại (v1.2)');
  if (!(await panelOpen(t1))) { await t1.click('.mt-cat'); await sleep(400); }
  await t1.click('[data-act="add"]');
  await sleep(300);
  check('Chưa chọn ngày → ô Lặp lại bị khóa', await t1.call('#mt-f-repeat', function () { return this.disabled; }));
  await t1.setValue('#mt-f-title', 'Họp giao ban');
  const todayKey = S.dateKey(new Date());
  await t1.setValue('#mt-f-date', todayKey);
  await sleep(100);
  const weeklyLabel = await t1.call('#mt-f-repeat', function () { return [...this.options].find((o) => o.value === 'weekly').textContent; });
  check('Nhãn lặp theo ngày đã chọn ("Hằng tuần vào Thứ …")', /^Hằng tuần vào /.test(weeklyLabel), weeklyLabel);
  await t1.call('#mt-f-repeat', function () { this.value = 'weekly'; this.dispatchEvent(new Event('change', { bubbles: true })); });
  await sleep(100);
  check('Gợi ý ngày của lần kế tiếp', /lần sau/.test(await t1.text('[data-hint="repeat"]')), await t1.text('[data-hint="repeat"]'));
  await t1.shot('13c-repeat-form');
  await t1.click('.mt-form [data-act="save"]');
  await sleep(600);
  const rep = (await tasks()).find((x) => x.title === 'Họp giao ban');
  check('Lưu mục lặp hằng tuần', rep && rep.repeat === 'weekly' && rep.repeatAnchor === todayKey, rep);
  await t1.click('[data-view="all"]').catch(() => {});
  await sleep(300);
  check('Danh sách có biểu tượng lặp lại', await t1.exists(`.mt-task[data-id="${rep && rep.id}"] .mt-repeat-ico`));
  await t1.click(`.mt-task[data-id="${rep.id}"] .mt-check`);
  await sleep(700);
  const afterDone = await tasks();
  const series = afterDone.find((x) => x.id === rep.id);
  const doneCopy = afterDone.find((x) => x.seriesId === rep.id);
  const nextWeek = new Date(); nextWeek.setDate(nextWeek.getDate() + 7);
  check('Tick xong → mục chuyển sang tuần sau', series && series.status === 'pending' && series.deadlineDate === S.dateKey(nextWeek), series && series.deadlineDate);
  check('Tick xong → có bản "đã xong" của lần này', doneCopy && doneCopy.status === 'completed' && doneCopy.deadlineDate === todayKey);
  await t1.shot('13c-repeat-list');
  await t1.click(`.mt-task[data-id="${rep.id}"] [data-act="details"]`);
  await sleep(350);
  await t1.click('[data-act="skip"]');
  await sleep(600);
  const skipped = (await tasks()).find((x) => x.id === rep.id);
  const twoWeeks = new Date(); twoWeeks.setDate(twoWeeks.getDate() + 14);
  check('Chi tiết → "Bỏ qua lần này" chuyển thêm 1 tuần', skipped.deadlineDate === S.dateKey(twoWeeks), skipped.deadlineDate);
  await t1.shot('13c-repeat-details');
  await t1.click('.mt-details [data-act="close"]');
  await sleep(300);

  console.log('\n[13d] Sao lưu & khôi phục (v1.3)');
  const { targetId: opTarget } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const opSid = (await cdp.send('Target.attachToTarget', { targetId: opTarget, flatten: true })).sessionId;
  for (const d of ['Runtime.enable', 'Page.enable', 'DOM.enable', 'Log.enable']) await cdp.send(d, {}, opSid);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false }, opSid);
  const dlDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meowtask-dl-'));
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dlDir }).catch(() => {});
  await cdp.send('Page.navigate', { url: `chrome-extension://${extId}/options/options.html` }, opSid);
  const opEval = async (expr) => (await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, opSid)).result.value;
  const opWait = async (expr, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await opEval(expr).catch(() => false)) return true; await sleep(100); } return false; };
  await opWait("document.getElementById('op-summary') && /mục/.test(document.getElementById('op-summary').textContent)");
  const before = (await tasks()).length;
  check('Trang sao lưu hiển thị số mục hiện có', (await opEval("document.getElementById('op-summary').textContent")).includes(`${before} mục`));
  check('Chưa từng sao lưu → hiện lời nhắc', await opEval("!document.getElementById('op-remind').hidden"));
  await opEval("window.confirm = () => true; document.getElementById('op-export-json').click(); true");
  await opWait("document.getElementById('op-remind').hidden", 3000);
  check('Tải sao lưu → ghi nhận thời điểm, ẩn lời nhắc', Number.isFinite((await storage()).meow_settings.lastExportAt) && await opEval("document.getElementById('op-remind').hidden"));
  let dlFile = null;
  for (let i = 0; i < 30 && !dlFile; i++) { await sleep(100); dlFile = fs.readdirSync(dlDir).find((f) => /^meowtask-sao-luu-.*\.json$/.test(f)); }
  if (dlFile) {
    const exported = JSON.parse(fs.readFileSync(path.join(dlDir, dlFile), 'utf8'));
    check('File .json tải về chứa đủ công việc', exported.app === 'meowtask-backup' && exported.tasks.length === before, { file: dlFile, n: exported.tasks.length });
  } else {
    check('File .json tải về chứa đủ công việc', false, 'không thấy file trong ' + dlDir);
  }

  const backupFile = path.join(dlDir, 'nhap-thu.json');
  const now0 = Date.now();
  const mkT = (id, title, extra) => ({ id, title, deadlineDate: S.dateKey(new Date()), deadlineTime: null, priority: 'medium', kind: 'task', location: '', remindBefore: null, repeat: 'none', repeatAnchor: null, notes: '', status: 'pending', createdAt: now0, updatedAt: now0, completedAt: null, history: [], ...extra });
  fs.writeFileSync(backupFile, JSON.stringify({ app: 'meowtask-backup', format: 1, schemaVersion: 3, exportedAt: new Date().toISOString(), tasks: [
    mkT('imp-1', 'Sinh nhật sếp', { kind: 'event', repeat: 'yearly', repeatAnchor: S.dateKey(new Date()) }),
    mkT('imp-2', 'Gửi hợp đồng cho khách')
  ] }));
  const { root: opRoot } = await cdp.send('DOM.getDocument', { depth: 1 }, opSid);
  const { nodeId: fileNode } = await cdp.send('DOM.querySelector', { nodeId: opRoot.nodeId, selector: '#op-file' }, opSid);
  await cdp.send('DOM.setFileInputFiles', { nodeId: fileNode, files: [backupFile] }, opSid);
  await opWait("!document.getElementById('op-preview').hidden");
  check('Chọn file → xem trước "Thêm 2 mục mới"', /Thêm 2 mục mới/.test(await opEval("document.getElementById('op-merge-desc').textContent")), await opEval("document.getElementById('op-merge-desc').textContent"));
  await cdp.send('Page.captureScreenshot', { format: 'png' }, opSid).then(({ data }) => fs.writeFileSync(path.join(SHOTS, '13d-backup-preview.png'), Buffer.from(data, 'base64')));
  await opEval("document.getElementById('op-import').click(); true");
  await sleep(800);
  const afterImport = await tasks();
  check('Khôi phục (gộp) → thêm 2 mục, giữ nguyên mục cũ', afterImport.length === before + 2 && afterImport.some((x) => x.title === 'Sinh nhật sếp' && x.repeat === 'yearly'), afterImport.length);
  check('Trang trong tab khác tự cập nhật sau khi khôi phục', await t1.waitFor('.mt-task[data-id="imp-2"]', 3000) || (await t1.click('[data-view="all"]').then(() => t1.waitFor('.mt-task[data-id="imp-2"]', 2000))));
  await opWait("[...document.querySelectorAll('#op-snaps small')].some(s => /Trước khi khôi phục/.test(s.textContent))");
  await cdp.send('Page.captureScreenshot', { format: 'png' }, opSid).then(({ data }) => fs.writeFileSync(path.join(SHOTS, '13d-backup-page.png'), Buffer.from(data, 'base64')));
  await opEval("[...document.querySelectorAll('#op-snaps li')].find(li => /Trước khi khôi phục/.test(li.textContent)).querySelector('button').click(); true");
  await sleep(800);
  const afterRestore = await tasks();
  check('Quay lại bản sao "Trước khi khôi phục" → về đúng dữ liệu cũ', afterRestore.length === before && !afterRestore.some((x) => x.id === 'imp-1'), afterRestore.length);
  await cdp.send('Target.closeTarget', { targetId: opTarget });
  try { fs.rmSync(dlDir, { recursive: true, force: true }); } catch (_) { /* ignore */ }

  console.log('\n[13e] Thêm nhanh (v1.4)');
  const cmds = await swEval("chrome.commands.getAll().then(c => c.map(x => x.name))");
  check('Đăng ký phím tắt "quick-add"', Array.isArray(cmds) && cmds.includes('quick-add'), cmds);
  if (await panelOpen(t1)) { await t1.click('.mt-header [data-act="close"]'); await sleep(300); }
  await cdp.send('Target.activateTarget', { targetId: t1.targetId });
  const openQuick = () => swEval("chrome.tabs.query({}).then(ts => Promise.all(ts.map(t => chrome.tabs.sendMessage(t.id, { type: 'meow:quick-add' }).catch(() => null)))).then(r => r.filter(x => x && x.ok).length)");
  const qaOpen = async () => t1.call('.mt-qa', function () { return !this.hidden; });
  await openQuick();
  await sleep(300);
  check('Phím tắt → mở thanh Thêm nhanh', await qaOpen());
  check('Ô nhập được focus sẵn', await t1.call('.mt-qa-input', function () { return this.getRootNode().activeElement === this; }));
  await t1.type('.mt-qa-input', 'Tiếp khách XYZ mai 9h @Quán Cà phê !cao');
  await sleep(150);
  const chipText = await t1.text('.mt-qa-chips');
  check('Xem trước hiểu đúng: tên, Lịch hẹn, 09:00, địa điểm, ưu tiên', /Tiếp khách XYZ/.test(chipText) && /Lịch hẹn/.test(chipText) && /09:00/.test(chipText) && /Quán Cà phê/.test(chipText) && /Cao/.test(chipText), chipText);
  await t1.shot('13e-quick-add');
  const keysBeforeQa = await t1.evalPage('window.__keys');
  await t1.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await t1.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await sleep(700);
  const qt = (await tasks()).find((x) => x.title === 'Tiếp khách XYZ');
  const tmr2 = new Date(); tmr2.setDate(tmr2.getDate() + 1);
  check('Enter → lưu lịch hẹn đúng dữ liệu', qt && qt.kind === 'event' && qt.deadlineDate === S.dateKey(tmr2) && qt.deadlineTime === '09:00' && qt.location === 'Quán Cà phê' && qt.priority === 'high' && qt.remindBefore === 60, qt);
  check('Phím gõ trong thanh Thêm nhanh không lọt ra website', (await t1.evalPage('window.__keys')) === keysBeforeQa);
  check('Hiện xác nhận đã thêm', /Đã thêm/.test(await t1.text('.mt-qa-msg')));
  await sleep(1600);
  check('Tự đóng sau khi lưu', !(await qaOpen()));

  await openQuick();
  await sleep(300);
  await t1.type('.mt-qa-input', 'Gửi báo giá thứ 6 !thấp');
  await t1.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 2 });
  await t1.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 2 });
  await sleep(600);
  check('Ctrl+Enter → mở form chi tiết đã điền sẵn', await panelOpen(t1) && (await t1.call('#mt-f-title', function () { return this.value; })) === 'Gửi báo giá' &&
    (await t1.call('.mt-seg-low input', function () { return this.checked; })), await t1.call('#mt-f-title', function () { return this.value; }).catch(() => null));
  await t1.shot('13e-quick-form');
  await t1.click('.mt-form [data-act="save"]');
  await sleep(600);
  const fr = (await tasks()).find((x) => x.title === 'Gửi báo giá');
  check('Lưu từ form điền sẵn', fr && fr.priority === 'low' && new Date(fr.deadlineDate + 'T00:00').getDay() === 5, fr);

  await openQuick();
  await sleep(300);
  await t1.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(200);
  check('Esc đóng thanh Thêm nhanh', !(await qaOpen()));

  console.log('\n[13f] Đồng bộ giữa các máy (v1.5)');
  const { targetId: syTarget } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const sySid = (await cdp.send('Target.attachToTarget', { targetId: syTarget, flatten: true })).sessionId;
  for (const d of ['Runtime.enable', 'Page.enable', 'Log.enable']) await cdp.send(d, {}, sySid);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false }, sySid);
  await cdp.send('Page.navigate', { url: `chrome-extension://${extId}/options/options.html` }, sySid);
  const syEval = async (expr) => (await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, sySid)).result.value;
  const syWait = async (expr, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await syEval(expr).catch(() => false)) return true; await sleep(150); } return false; };
  await syWait("document.body.dataset.ready === '1'");
  check('Đồng bộ mặc định tắt', await syEval("!document.getElementById('op-sync-on').checked && document.getElementById('op-sync-body').hidden"));
  await syEval("document.getElementById('op-sync-on').click(); true");
  const synced = await syWait("/Đã đồng bộ/.test(document.getElementById('op-sync-status').textContent)");
  const localCount = (await tasks()).length;
  const remoteMeta = await swEval("chrome.storage.sync.get('mt_meta').then(d => d.mt_meta)");
  const syStatus = await swEval("chrome.storage.local.get('meow_sync_status').then(d => d.meow_sync_status)");
  check('Bật đồng bộ → đẩy dữ liệu lên tài khoản', synced && remoteMeta && remoteMeta.count === localCount && remoteMeta.n >= 1, { synced, remoteMeta, localCount, syStatus, ui: await syEval("document.getElementById('op-sync-status').textContent") });
  check('Hiện máy này trong danh sách & dung lượng đã dùng', await syEval("/máy này/.test(document.getElementById('op-devices').textContent) && /KB/.test(document.getElementById('op-sync-usage').textContent)"));
  await syEval("document.getElementById('op-device-name').value = 'Máy công ty'; document.getElementById('op-device-form').requestSubmit(); true");
  await sleep(1200);
  check('Đặt tên máy', /Máy công ty/.test(await swEval("chrome.storage.sync.get('mt_devices').then(d => JSON.stringify(d.mt_devices))")));
  await syEval("document.getElementById('op-sync').scrollIntoView(); true");
  await sleep(200);
  await cdp.send('Page.captureScreenshot', { format: 'png' }, sySid).then(({ data }) => fs.writeFileSync(path.join(SHOTS, '13f-sync.png'), Buffer.from(data, 'base64')));

  // "máy nhà" gửi lên: thêm 1 lịch hẹn + xóa 1 mục có sẵn
  const victim = (await tasks()).find((x) => x.title === 'Gửi báo giá');
  const pushed = await swEval(`(async () => {
    const SY = MeowTask.sync, S = MeowTask.schema;
    const cur = await SY.decodeRemote(await chrome.storage.sync.get(null));
    const t = S.createTask({ title: 'Lịch từ máy nhà', kind: 'event', deadlineDate: S.dateKey(new Date(Date.now() + 2 * 86400000)), deadlineTime: '19:00', location: 'Nhà hàng Biển' }).task;
    const tombs = { ...cur.data.tombs, ${JSON.stringify(victim ? victim.id : 'none')}: Date.now() + 1000 };
    const tasksR = cur.data.tasks.filter((x) => x.id !== ${JSON.stringify(victim ? victim.id : 'none')}).concat(t);
    const b = await SY.buildRemote(tasksR, tombs);
    const old = await chrome.storage.sync.get('mt_meta');
    const obj = { mt_meta: { v: 1, rev: old.mt_meta.rev + 1, hash: b.hash, n: b.chunks.length, chars: b.chars, count: b.count, device: { id: 'may-nha', name: 'Máy nhà' }, at: Date.now() } };
    b.chunks.forEach((c, i) => { obj['mt_c' + i] = c; });
    const dv = (await chrome.storage.sync.get('mt_devices')).mt_devices || {};
    dv['may-nha'] = { name: 'Máy nhà', at: Date.now() };
    obj.mt_devices = dv;
    await chrome.storage.sync.set(obj);
    return t.id;
  })()`);
  let pulledOk = false;
  for (let i = 0; i < 40 && !pulledOk; i++) {
    await sleep(250);
    const ts = await tasks();
    pulledOk = ts.some((x) => x.id === pushed && x.location === 'Nhà hàng Biển') && !ts.some((x) => victim && x.id === victim.id);
  }
  check('Máy khác gửi lên → máy này tự nhận mục mới & xóa mục đã xóa', pulledOk);
  check('Tab đang mở tự hiển thị lịch hẹn từ máy khác', await t1.waitFor(`.mt-task[data-id="${pushed}"]`, 3000) ||
    (await t1.click('[data-view="all"]').then(() => t1.waitFor(`.mt-task[data-id="${pushed}"]`, 2000)).catch(() => false)));
  check('Danh sách máy hiện "Máy nhà"', await syWait("/Máy nhà/.test(document.getElementById('op-devices').textContent)", 4000));
  await syEval("document.getElementById('op-sync-on').click(); true");
  await sleep(300);
  check('Tắt đồng bộ → ẩn phần đồng bộ, dữ liệu máy giữ nguyên', await syEval("document.getElementById('op-sync-body').hidden") && (await tasks()).some((x) => x.id === pushed));
  await cdp.send('Target.closeTarget', { targetId: syTarget });

  console.log('\n[13g] Quản lý thu chi (v1.6)');
  const fin = async () => (await storage()).meow_finance || [];
  if (!(await panelOpen(t1))) { await t1.click('.mt-cat'); await sleep(400); }
  if (await t1.exists('.mt-sheet.is-open')) { await t1.click('.mt-sheet [data-act="cancel"]'); await sleep(300); }
  // đổi bạn đồng hành ngay trong bảng (bấm ô hình con vật ở đầu bảng)
  await t1.click('.mt-header [data-act="mascot"]');
  await sleep(350);
  check('Bấm ô con vật ở đầu bảng → mở danh sách 6 bạn đồng hành', (await t1.count('.mt-sheet.is-open .mt-mascot-opt')) === 6);
  await t1.shot('13g-mascot-picker');
  await t1.click('.mt-mascot-opt[data-mascot="dog"]');
  await sleep(900);
  const dogSettings = (await storage()).meow_settings.mascot;
  check('Chọn Chó trong bảng → con vật trên trang & ô đầu bảng đổi thành chó, đã lưu',
    dogSettings === 'dog' && (await t1.call('.mt-cat .mt-cat-svg', function () { return this.dataset.species; })) === 'dog' &&
    (await t1.call('.mt-logo .mt-cat-svg', function () { return this.dataset.species; })) === 'dog' && !(await t1.exists('.mt-sheet.is-open')), dogSettings);
  await t1.click('.mt-header [data-act="mascot"]');
  await sleep(350);
  await t1.click('.mt-mascot-opt[data-mascot="cat"]');
  await sleep(900);
  check('Chọn lại Mèo trong bảng', (await t1.call('.mt-cat .mt-cat-svg', function () { return this.dataset.species; })) === 'cat');

  check('Có nút chuyển "Việc / Thu chi / Thông tin" trên đầu bảng', (await t1.count('.mt-modes [data-mode]')) === 3);
  const headFits = await t1.call('.mt-header', function () { return this.scrollWidth <= this.clientWidth + 1; });
  check('Đầu bảng không bị tràn khi thêm nút chế độ', headFits);
  await t1.click('[data-mode="finance"]');
  await sleep(300);
  check('Chuyển sang Thu chi: ẩn danh sách việc, hiện thẻ tổng kết tháng',
    /\bis-fin\b/.test(await t1.cls('.mt-panel')) && (await t1.call('.mt-main-fin', function () { return getComputedStyle(this).display; })) === 'flex'
    && (await t1.call('.mt-main-tasks', function () { return getComputedStyle(this).display; })) === 'none');
  check('Nút chính đổi thành "Thêm khoản thu / chi"', /Thêm khoản thu \/ chi/.test(await t1.text('[data-act="add"]')));
  check('Tháng chưa có dữ liệu → hiện hướng dẫn', await t1.exists('.mt-fin-list .mt-empty'));
  await t1.shot('13g-fin-empty');

  await t1.click('[data-act="add"]');
  await sleep(300);
  check('Mở form thêm khoản chi (mặc định là Khoản chi, ngày hôm nay)', await t1.exists('.mt-sheet.is-open .mt-fin-form') &&
    (await t1.call('input[name="type"][value="expense"]', function () { return this.checked; })) &&
    (await t1.call('#mt-fin-date', function () { return this.value; })) === S.dateKey(new Date()));
  await t1.click('.mt-fin-form [data-act="save"]');
  await sleep(250);
  check('Chưa nhập số tiền → báo lỗi, không lưu', (await t1.text('[data-err="amount"]')).length > 0 && (await fin()).length === 0);
  await t1.type('#mt-fin-amount', '45k');
  await sleep(100);
  check('Gõ "45k" → hiện "= 45.000 đ"', /45\.000 đ/.test(await t1.text('#mt-fin-amount-preview')), await t1.text('#mt-fin-amount-preview'));
  await t1.click('.mt-fin-catopt input[value="food"] + span');
  await t1.setValue('#mt-fin-note', 'Cơm trưa');
  await t1.shot('13g-fin-form');
  await t1.click('.mt-fin-form [data-act="save"]');
  await sleep(600);
  let fs1 = await fin();
  check('Lưu khoản chi 45.000 đ (Ăn uống, Cơm trưa)', fs1.length === 1 && fs1[0].amount === 45000 && fs1[0].type === 'expense' && fs1[0].category === 'food' && fs1[0].note === 'Cơm trưa', fs1);
  check('Danh sách hiện khoản vừa ghi', (await t1.count('.mt-fin-item')) === 1 && /−45\.000 đ/.test(await t1.text('.mt-fin-item')));

  await t1.click('[data-act="add"]');
  await sleep(300);
  await t1.click('.mt-seg-income span');
  await sleep(100);
  check('Chọn Khoản thu → danh mục đổi sang Lương, Thưởng…', /Lương/.test(await t1.text('.mt-fin-catpick')) && !/Ăn uống/.test(await t1.text('.mt-fin-catpick')));
  await t1.type('#mt-fin-amount', '15tr');
  await t1.click('.mt-fin-form [data-act="save"]');
  await sleep(500);
  await t1.click('[data-act="add"]');
  await sleep(300);
  await t1.click('[data-amt="200000"]');
  await t1.click('.mt-fin-catopt input[value="transport"] + span');
  await t1.click('.mt-fin-form [data-act="save"]');
  await sleep(500);
  fs1 = await fin();
  check('Thêm khoản thu 15tr và khoản chi 200k (nút số tiền nhanh)', fs1.length === 3 && fs1.some((e) => e.type === 'income' && e.amount === 15e6 && e.category === 'salary') && fs1.some((e) => e.amount === 200000 && e.category === 'transport'));
  const card = await t1.text('.mt-fin-card');
  check('Tổng kết tháng: Thu 15.000.000, Chi 245.000, Còn lại 14.755.000', /Thu\s*15\.000\.000 đ/.test(card) && /Chi\s*245\.000 đ/.test(card) && /14\.755\.000 đ/.test(card) && /Hôm nay đã chi 245\.000 đ/.test(card), card);
  await t1.shot('13g-fin-list');

  await t1.click('[data-fview="category"]');
  await sleep(250);
  check('Theo danh mục: Đi lại 82%, Ăn uống 18%', /Đi lại.*82%.*Ăn uống.*18%/.test(await t1.text('.mt-fin-list')), await t1.text('.mt-fin-list'));
  const barW = await t1.call('.mt-fin-bar span', function () { return this.style.width; });
  check('Thanh tỉ lệ có độ rộng đúng', barW === '82%', barW);
  await t1.shot('13g-fin-category');
  await t1.click('[data-fview="expense"]');
  await sleep(200);
  check('Lọc Khoản chi: chỉ 2 khoản chi', (await t1.count('.mt-fin-item')) === 2);
  await t1.click('[data-fview="all"]');
  await sleep(200);

  const food = (await fin()).find((e) => e.category === 'food');
  await t1.click(`.mt-fin-item[data-fid="${food.id}"] .mt-fin-item-main`);
  await sleep(300);
  check('Bấm vào khoản → mở form sửa, điền sẵn 45.000', (await t1.call('#mt-fin-amount', function () { return this.value; })) === '45.000');
  await t1.setValue('#mt-fin-amount', '1tr5');
  await t1.click('.mt-fin-form [data-act="save"]');
  await sleep(500);
  check('Sửa "1tr5" → 1.500.000 đ', (await fin()).find((e) => e.id === food.id).amount === 1500000);

  await t1.click(`.mt-fin-item[data-fid="${food.id}"] [data-fact="delete"]`);
  await sleep(250);
  check('Xóa có hộp xác nhận', await t1.exists('.mt-dialog'));
  await t1.click('.mt-dialog [data-r="1"]');
  await sleep(500);
  check('Xóa khoản → còn 2 khoản', (await fin()).length === 2 && (await t1.count('.mt-fin-item')) === 2);

  await t1.click('[data-fact="prev"]');
  await sleep(200);
  check('Xem tháng trước: trống, có nút "Tháng này"', await t1.exists('.mt-fin-list .mt-empty') && await t1.exists('[data-fact="now"]'));
  await t1.click('[data-fact="now"]');
  await sleep(200);
  check('Không cho xem tháng tương lai', await t1.call('[data-fact="next"]', function () { return this.disabled; }));

  const t3 = await openTab(URL);
  await sleep(500);
  await t3.click('.mt-cat');
  await sleep(400);
  check('Tab khác: mở bảng đúng chế độ Thu chi & thấy dữ liệu', /\bis-fin\b/.test(await t3.cls('.mt-panel')) && (await t3.count('.mt-fin-item')) === 2);
  // đóng tab mà không bấm mèo: bấm sẽ đóng bảng ở mọi tab (trạng thái bảng dùng chung) và chen vào bước sau
  await cdp.send('Target.closeTarget', { targetId: t3.targetId });
  await sleep(300);

  const exp = await swEval(`(async () => { const F = MeowTask.finance; const B = MeowTask.backup;
    const file = B.buildExport([], {}, Date.now(), await F.repo.readAll()); return B.parseImport(JSON.stringify(file)).finance.length; })()`);
  check('File sao lưu có cả thu chi', exp === 2, exp);
  if (!(await panelOpen(t1))) { await t1.click('.mt-cat'); await sleep(700); }
  await t1.click('[data-mode="tasks"]');
  await sleep(250);
  check('Chuyển lại "Việc" → danh sách công việc như cũ', !/\bis-fin\b/.test(await t1.cls('.mt-panel')) && (await t1.count('.mt-task')) > 0,
    { cls: await t1.cls('.mt-panel'), ui: (await storage()).meow_ui, modeBtns: await t1.call('.mt-modes', function () { const r = this.getBoundingClientRect(); return [r.left, r.top, r.width, r.height, document.elementFromPoint ? 1 : 0]; }) });

  console.log('\n[13h] Thông tin hay dùng (v1.7)');
  const infos = async () => (await storage()).meow_info || [];
  await t1.click('[data-mode="info"]');
  await sleep(300);
  check('Chuyển sang Thông tin: hiện hướng dẫn & gợi ý tên', /\bis-info\b/.test(await t1.cls('.mt-panel')) &&
    (await t1.call('.mt-main-info', function () { return getComputedStyle(this).display; })) === 'flex' && (await t1.count('.mt-info-presets [data-iact="preset"]')) === 5);
  check('Nút chính đổi thành "Thêm thông tin"', /Thêm thông tin/.test(await t1.text('[data-act="add"]')));
  check('Đầu bảng vẫn vừa khi có 3 chế độ', await t1.call('.mt-header', function () { return this.scrollWidth <= this.clientWidth + 1; }));
  await t1.shot('13h-info-empty');
  await t1.click('.mt-info-presets [data-label="SĐT công ty"]');
  await sleep(300);
  check('Bấm gợi ý → mở form, điền sẵn tên "SĐT công ty"', (await t1.call('#mt-info-label', function () { return this.value; })) === 'SĐT công ty');
  await t1.click('.mt-info-form [data-act="save"]');
  await sleep(250);
  check('Chưa nhập nội dung → báo lỗi', (await t1.text('[data-err="value"]')).length > 0 && (await infos()).length === 0);
  await t1.type('#mt-info-value', '0901 234 567');
  await t1.shot('13h-info-form');
  await t1.click('.mt-info-form [data-act="save"]');
  await sleep(600);
  const addInfo = async (label, value) => {
    await t1.click('[data-act="add"]');
    await sleep(300);
    await t1.setValue('#mt-info-label', label);
    await t1.setValue('#mt-info-value', value);
    await t1.click('.mt-info-form [data-act="save"]');
    await sleep(500);
  };
  await addInfo('Email công ty', 'miu.sale@congty.vn');
  await addInfo('Mã nhân viên', 'NV-2026-0815');
  await addInfo('Mẫu chào khách', 'Dạ em chào anh/chị ạ,\nEm là Miu, nhân viên tư vấn bên công ty ABC.\nAnh/chị cần em hỗ trợ gì ạ?');
  await addInfo('Zalo công việc', '0987 654 321');
  const is1 = await infos();
  check('Lưu 5 mục thông tin, mẫu tin nhắn giữ xuống dòng', is1.length === 5 && is1.find((e) => e.label === 'Mẫu chào khách').value.split('\n').length === 3, is1);
  check('Danh sách hiện 5 mục + ô tìm (từ 5 mục trở lên)', (await t1.count('.mt-info-item')) === 5 && !(await t1.call('.mt-info-search', function () { return this.hidden; })));
  await t1.shot('13h-info-list');
  const sdt = is1.find((e) => e.label === 'SĐT công ty');
  await t1.click(`.mt-info-item[data-iid="${sdt.id}"] .mt-info-main`);
  await sleep(250);
  check('Bấm vào mục → chép được, hiện "Đã chép"', await t1.exists(`.mt-info-item.is-copied[data-iid="${sdt.id}"]`), await t1.text('.mt-toast'));
  await t1.shot('13h-info-copied');
  await t1.type('.mt-info-search input', 'sdt');
  await sleep(200);
  check('Tìm "sdt" (không dấu) → ra "SĐT công ty"', (await t1.count('.mt-info-item')) === 1 && /SĐT công ty/.test(await t1.text('.mt-info-item')));
  await t1.setValue('.mt-info-search input', '');
  await sleep(150);
  await t1.click(`.mt-info-item[data-iid="${sdt.id}"] [data-iact="edit"]`);
  await sleep(300);
  await t1.setValue('#mt-info-value', '0909 999 999');
  await t1.click('.mt-info-form [data-act="save"]');
  await sleep(500);
  check('Sửa nội dung', (await infos()).find((e) => e.id === sdt.id).value === '0909 999 999');
  await t1.click(`.mt-info-item[data-iid="${sdt.id}"] [data-iact="edit"]`);
  await sleep(300);
  await t1.click('.mt-info-form [data-act="info-delete"]');
  await sleep(250);
  await t1.click('.mt-dialog [data-r="1"]');
  await sleep(500);
  check('Xóa trong form sửa (có xác nhận) → còn 4 mục, đóng form', (await infos()).length === 4 && !(await t1.exists('.mt-sheet.is-open')));
  const expI = await swEval(`(async () => { const B = MeowTask.backup;
    const file = B.buildExport([], {}, Date.now(), [], await MeowTask.info.repo.readAll()); return B.parseImport(JSON.stringify(file)).info.length; })()`);
  check('File sao lưu có cả thông tin', expI === 4, expI);
  await t1.click('[data-mode="tasks"]');
  await sleep(250);

  console.log('\n[13i] Nhắc uống nước (v1.7)');
  const water = async () => (await storage()).meow_water || {};
  const wDay = S.dateKey(new Date());
  if (!(await panelOpen(t1))) { await t1.click('.mt-cat'); await sleep(500); }
  check('Mặc định tắt: không có thanh nước trong bảng', await t1.call('.mt-water', function () { return this.hidden; }));
  const { targetId: wpTarget } = await cdp.send('Target.createTarget', { url: `chrome-extension://${extId}/popup/popup.html` });
  const wpSid = (await cdp.send('Target.attachToTarget', { targetId: wpTarget, flatten: true })).sessionId;
  await cdp.send('Runtime.enable', {}, wpSid);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 560, deviceScaleFactor: 1, mobile: false }, wpSid);
  await sleep(800);
  const wpe = async (expr) => (await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, wpSid)).result.value;
  check('Popup: có phần "Nhắc uống nước", mặc định tắt, các ô cài đặt bị khóa',
    (await wpe("!document.getElementById('pp-water-on').checked && document.getElementById('pp-water-every').disabled && document.getElementById('pp-water').hidden")) === true);
  // khung giờ cả ngày để kịch bản chạy giờ nào cũng được
  await wpe("(async () => { document.getElementById('pp-water-on').click(); })()");
  await sleep(500);
  await wpe("(async () => { const s = document.getElementById('pp-water-start'); s.value = '00:00'; s.dispatchEvent(new Event('change')); })()");
  await sleep(300);
  await wpe("(async () => { const s = document.getElementById('pp-water-end'); s.value = '23:59'; s.dispatchEvent(new Event('change')); const e = document.getElementById('pp-water-every'); e.value = '30'; e.dispatchEvent(new Event('change')); const g = document.getElementById('pp-water-goal'); g.value = '4'; g.dispatchEvent(new Event('change')); })()");
  await sleep(600);
  const wset = (await storage()).meow_settings;
  check('Bật nhắc & lưu cài đặt (mỗi 30 phút, 00:00–23:59, 4 ly)', wset.waterEnabled === true && wset.waterEvery === 30 && wset.waterStart === '00:00' && wset.waterEnd === '23:59' && wset.waterGoal === 4, wset);
  const w0 = await water();
  check('Vừa bật: bắt đầu tính giờ từ lúc bật (không nhắc ngay)', Number.isFinite(w0.lastRemindAt) && Date.now() - w0.lastRemindAt < 60000, w0);
  check('Popup: hiện thẻ "Uống nước hôm nay 0/4"', (await wpe("!document.getElementById('pp-water').hidden && document.getElementById('pp-water-count').textContent")) === '0/4');
  await wpe("document.getElementById('pp-water-plus').click()");
  await sleep(500);
  check('Popup: bấm "+ 1 ly" → 1/4, lưu vào máy', (await wpe("document.getElementById('pp-water-count').textContent")) === '1/4' && (await water()).days[wDay] === 1);
  const { data: wShot } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: 320, height: 1500, scale: 1 } }, wpSid);
  fs.writeFileSync(path.join(SHOTS, '13i-water-popup.png'), Buffer.from(wShot, 'base64'));
  await cdp.send('Target.closeTarget', { targetId: wpTarget });

  await sleep(300);
  check('Bảng (chế độ Việc): hiện thanh nước 1/4', !(await t1.call('.mt-water', function () { return this.hidden; })) && /1\/4/.test(await t1.text('.mt-water')));
  await t1.click('.mt-water [data-act="water-plus"]');
  await sleep(500);
  check('Bảng: bấm "+ 1 ly" → 2/4 (đồng bộ với popup)', (await water()).days[wDay] === 2 && /2\/4/.test(await t1.text('.mt-water')) && (await t1.count('.mt-water-cups i.is-full')) === 2);
  await t1.shot('13i-water-panel');
  await t1.click('.mt-water [data-act="water-minus"]');
  await sleep(500);
  check('Bảng: bấm "−" (bấm nhầm) → 1/4', (await water()).days[wDay] === 1);

  // đến giờ nhắc: service worker hiện thông báo có nút "Đã uống 1 ly"
  await swEval(`(async () => { const d = (await chrome.storage.local.get('meow_water')).meow_water; d.lastRemindAt = Date.now() - 31 * 60000; d.lastDrinkAt = d.lastRemindAt; await chrome.storage.local.set({ meow_water: d }); await checkReminders(); })()`);
  await sleep(300);
  const notes = await swEval(`chrome.notifications.getAll()`);
  check('Đủ 30 phút → service worker gửi thông báo "Uống nước thôi!"', notes && 'meow:water' in notes, notes);
  const w1 = await water();
  check('Đã ghi mốc nhắc để không nhắc dồn', Date.now() - w1.lastRemindAt < 60000);
  await swEval(`(async () => { await checkReminders(); })()`);
  check('Phút sau không nhắc lại', (await water()).lastRemindAt === w1.lastRemindAt);
  await swEval(`chrome.notifications.clear('meow:water')`);
  await swEval(`chrome.storage.local.get('meow_settings').then((d) => chrome.storage.local.set({ meow_settings: { ...d.meow_settings, waterEnabled: false } }))`);
  await sleep(300);
  check('Tắt nhắc & hôm nay đã có ly → vẫn hiện số ly đã ghi', /1\/4/.test(await t1.text('.mt-water')));

  console.log('\n[14] Console');
  const own = errors.filter((e) => !/favicon|DevTools|edge:\/\//i.test(String(e)));
  check('Không có lỗi trên Console', own.length === 0, own);

  const failed = results.filter((r) => !r.ok);
  console.log(`\nKết quả: ${results.length - failed.length}/${results.length} kiểm tra đạt. Ảnh chụp: ${SHOTS}`);
  try { await cdp.send('Browser.close'); } catch (_) { /* ignore */ }
  server.close();
  proc.kill();
  setTimeout(() => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) { /* ignore */ } process.exit(failed.length ? 1 : 0); }, 800);
}

let cleanup = () => {};
main().catch((e) => { console.error('E2E lỗi:', e); cleanup(); setTimeout(() => process.exit(2), 800); });
