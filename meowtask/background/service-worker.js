/*
 * MeowTask – Background Service Worker (Manifest V3).
 * Vai trò:
 *  (1) khởi tạo / migrate schema dữ liệu,
 *  (2) là điểm ghi duy nhất cho danh sách công việc – nhận lệnh qua message passing từ content
 *      script & popup và ghi tuần tự, tránh ghi đè lẫn nhau khi nhiều tab mở cùng lúc,
 *  (3) nhắc việc: kiểm tra mỗi phút (chrome.alarms), hiện thông báo hệ thống, tóm tắt buổi sáng,
 *      báo trước lịch ngày mai, và cập nhật số đếm trên biểu tượng extension.
 */
importScripts('/storage/schema.js', '/storage/storage.js', '/storage/finance.js', '/storage/info.js', '/storage/water.js', '/storage/reminders.js', '/storage/backup.js', '/storage/sync.js');

const MT = self.MeowTask;
const S = MT.schema;
const R = MT.reminders;
const W = MT.water;
const TICK = 'meow:tick';
const ICON = chrome.runtime.getURL('assets/icons/icon-128.png');

let schemaReady = null;
const ready = () => (schemaReady = schemaReady || MT.repo.ensureSchema().catch((e) => {
  schemaReady = null;
  throw e;
}));

/* ============================  nhắc việc  ============================ */

function ensureAlarm() {
  chrome.alarms.get(TICK).then((a) => {
    if (!a) chrome.alarms.create(TICK, { periodInMinutes: 1, delayInMinutes: 0.1 });
  });
}

async function loadForReminders() {
  await ready();
  const data = await chrome.storage.local.get([S.KEYS.TASKS, S.KEYS.SETTINGS, S.KEYS.NOTIFY]);
  return {
    tasks: (Array.isArray(data[S.KEYS.TASKS]) ? data[S.KEYS.TASKS] : []).map(S.sanitizeStoredTask).filter(Boolean),
    settings: { ...S.DEFAULT_SETTINGS, ...(data[S.KEYS.SETTINGS] || {}) },
    state: data[S.KEYS.NOTIFY]
  };
}

function showNotification(n) {
  const opts = {
    type: 'basic',
    iconUrl: ICON,
    title: n.title,
    message: n.message,
    contextMessage: 'MeowTask',
    priority: n.priority || 0,
    requireInteraction: !!n.requireInteraction,
    silent: false
  };
  if (n.buttons) opts.buttons = n.buttons.map((title) => ({ title }));
  // xóa thông báo cũ cùng id để thông báo mới hiện lại (không bị gộp im lặng)
  return chrome.notifications.clear(n.id).then(() => chrome.notifications.create(n.id, opts)).catch(() => {});
}

async function updateBadge(tasks) {
  const b = R.badgeInfo(tasks);
  await chrome.action.setBadgeText({ text: b.text });
  if (b.text) await chrome.action.setBadgeBackgroundColor({ color: b.color });
  const parts = [];
  if (b.dueToday) parts.push(`${b.dueToday} việc/lịch hẹn hôm nay`);
  if (b.overdue) parts.push(`${b.overdue} việc quá hạn`);
  await chrome.action.setTitle({ title: parts.length ? `MeowTask – ${parts.join(', ')}` : 'MeowTask' });
}

// Chạy tuần tự để hai lần kiểm tra gần nhau không gửi trùng thông báo.
let checking = Promise.resolve();
function checkReminders() {
  checking = checking.then(async () => {
    await ready();
    await MT.repo.rollRecurring(Date.now()); // lịch hẹn lặp đã qua => sang lần kế tiếp
    await MT.backup.ensureDailySnapshot(MT.repo); // bản sao tự động mỗi ngày (giữ 7 ngày)
    maybePeriodicSync();
    const { tasks, settings, state } = await loadForReminders();
    const plan = R.planReminders(tasks, state, settings, Date.now());
    if (plan.changed) await chrome.storage.local.set({ [S.KEYS.NOTIFY]: plan.state });
    for (const n of plan.notifications) await showNotification(n);
    // nhắc uống nước (đi qua hàng đợi ghi chung – không đè lên lệnh "Đã uống 1 ly" đang chạy)
    let waterNote = null;
    await W.update((cur) => { const r = W.planWater(cur, settings, Date.now()); waterNote = r.notification; return r.state; });
    if (waterNote) await showNotification(waterNote);
    await updateBadge(tasks);
  }).catch((e) => console.warn('[MeowTask] nhắc việc lỗi:', e));
  return checking;
}

async function openPanelInActiveTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (tab && tab.windowId != null) await chrome.windows.update(tab.windowId, { focused: true });
    // (không đọc tab.url – cần quyền "tabs"; trang hệ thống sẽ ném lỗi và được bỏ qua)
    if (tab && tab.id != null) await chrome.tabs.sendMessage(tab.id, { type: 'meow:open-panel' });
  } catch (_) { /* trang không có mèo – bỏ qua */ }
}

chrome.alarms.onAlarm.addListener((a) => { if (a.name === TICK) checkReminders(); });

chrome.notifications.onButtonClicked.addListener(async (id, btn) => {
  chrome.notifications.clear(id);
  if (id === W.NOTIFY_ID) {
    await ready();
    if (btn === 0) await W.update((cur) => W.drink(cur, 1));
    else if (btn === 1) await W.update((cur) => W.snooze(cur));
    return;
  }
  if (!id.startsWith('meow:task:')) return;
  const taskId = id.slice('meow:task:'.length);
  if (btn === 0) {
    await ready();
    await MT.repo.setCompleted(taskId, true);
  } else if (btn === 1) {
    await (checking = checking.then(async () => {
      const data = await chrome.storage.local.get(S.KEYS.NOTIFY);
      await chrome.storage.local.set({ [S.KEYS.NOTIFY]: R.snooze(data[S.KEYS.NOTIFY], taskId) });
    }).catch(() => {}));
  }
});

chrome.notifications.onClicked.addListener((id) => {
  if (!id.startsWith('meow:')) return;
  chrome.notifications.clear(id);
  openPanelInActiveTab();
});

// Dữ liệu công việc / thiết lập đổi (ở bất kỳ tab nào) => kiểm tra ngay, không đợi tới phút sau.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync') {
    // máy khác vừa đẩy dữ liệu lên tài khoản => kéo về (bỏ qua tiếng vọng từ chính máy này)
    const meta = changes[MT.sync.META] && changes[MT.sync.META].newValue;
    if (meta && meta.device && meta.device.id !== deviceId) scheduleSync(1500);
    else if (!meta && Object.keys(changes).some((k) => k.startsWith(MT.sync.CHUNK_PREFIX))) scheduleSync(1500);
    return;
  }
  if (area !== 'local') return;
  // vừa bật nhắc uống nước: bắt đầu tính giờ từ lúc này, không nhắc ngay (xếp hàng TRƯỚC lượt kiểm tra bên dưới)
  const ws = changes[S.KEYS.SETTINGS];
  if (ws && ws.newValue && ws.newValue.waterEnabled && !(ws.oldValue && ws.oldValue.waterEnabled)) W.update((cur) => W.restart(cur));
  if (changes[S.KEYS.TASKS] || changes[S.KEYS.SETTINGS]) checkReminders();
  if (changes[S.KEYS.TASKS] || changes[S.KEYS.TOMBS] || changes[S.KEYS.FINANCE]) scheduleSync(3000);
  const st = changes[S.KEYS.SETTINGS];
  if (st && st.newValue && st.newValue.syncEnabled && !(st.oldValue && st.oldValue.syncEnabled)) scheduleSync(200);
});

/* ============================  đồng bộ giữa các máy  ============================ */

let deviceId = null;
MT.sync.getDevice().then((d) => { deviceId = d.id; }).catch(() => {});
let syncTimer = 0;
let syncChain = Promise.resolve();
let lastSyncRun = 0;
const SYNC_EVERY_MS = 10 * 60 * 1000;

function runSync(opts) {
  syncChain = syncChain.then(async () => {
    await ready();
    lastSyncRun = Date.now();
    return MT.sync.syncOnce(MT.repo, opts);
  }).catch(async (e) => {
    const msg = /QUOTA|MAX_WRITE/i.test(String(e && e.message))
      ? 'Đồng bộ quá nhiều lần trong thời gian ngắn, sẽ thử lại sau ít phút.'
      : 'Lỗi đồng bộ: ' + (e && e.message ? e.message : e);
    await chrome.storage.local.set({ [MT.sync.STATUS_KEY]: { ...((await chrome.storage.local.get(MT.sync.STATUS_KEY))[MT.sync.STATUS_KEY] || {}), lastError: msg, lastTryAt: Date.now() } });
    return { ok: false, error: msg };
  });
  return syncChain;
}

function scheduleSync(delay) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => runSync(), delay);
}

function maybePeriodicSync() {
  if (Date.now() - lastSyncRun > SYNC_EVERY_MS) runSync();
}

/* ============================  phím tắt Thêm nhanh  ============================ */

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'quick-add') return;
  let ok = false;
  try {
    const t = tab && tab.id != null ? tab : (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
    if (t && t.id != null) ok = !!(await chrome.tabs.sendMessage(t.id, { type: 'meow:quick-add' }) || {}).ok;
  } catch (_) { ok = false; }
  // Trang hệ thống (chrome://, Web Store, tab mới…) hoặc tab mở trước khi cài: dùng ô Thêm nhanh trong popup.
  if (!ok) {
    try { await chrome.action.openPopup(); } catch (_) { /* trình duyệt không cho mở popup – bỏ qua */ }
  }
});

/* ============================  vòng đời  ============================ */

chrome.runtime.onInstalled.addListener(() => { ready().then(checkReminders); ensureAlarm(); });
chrome.runtime.onStartup.addListener(() => { ready().then(checkReminders); ensureAlarm(); });
ensureAlarm();

/* ============================  message  ============================ */

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Chỉ nhận message từ chính extension này.
  if (sender.id !== chrome.runtime.id) return false;
  if (!msg || typeof msg.type !== 'string') return false;

  if (msg.type.startsWith('sync:')) {
    const p = msg.payload || {};
    const job = msg.type === 'sync:now' ? runSync()
      : msg.type === 'sync:status' ? MT.sync.readStatus()
      : msg.type === 'sync:rename' ? MT.sync.renameDevice(p.name).then((r) => { if (r.ok) runSync({ force: false }); return r; })
      : msg.type === 'sync:clearRemote' ? MT.sync.clearRemote()
      : Promise.resolve({ ok: false, error: 'Lệnh không hỗ trợ.' });
    job.then((r) => sendResponse(r || { ok: true })).catch((e) => sendResponse({ ok: false, error: String(e && e.message) }));
    return true;
  }

  if (msg.type === 'notify:test') {
    showNotification({
      id: 'meow:test',
      title: '🐾 Meow! Thông báo đang hoạt động',
      message: 'Bạn sẽ nhận được nhắc việc giống như thế này.',
      priority: 1
    }).then(() => chrome.notifications.getPermissionLevel())
      .then((level) => sendResponse({ ok: level === 'granted', level }))
      .catch((e) => sendResponse({ ok: false, error: String(e && e.message) }));
    return true;
  }

  if (!/^(task|fin|info|water):/.test(msg.type)) return false;

  ready()
    .then(() => MT.handleCommand(msg))
    .then((res) => {
      // Không gửi mảng tasks về (content script tự nhận qua storage.onChanged).
      const { tasks, entries, items, ...rest } = res || {};
      sendResponse(rest);
    })
    .catch((e) => sendResponse({ ok: false, error: 'Lỗi lưu trữ: ' + (e && e.message ? e.message : e) }));
  return true; // phản hồi bất đồng bộ
});
