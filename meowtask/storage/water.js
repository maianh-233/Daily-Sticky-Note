/*
 * MeowTask – nhắc uống nước & đếm số ly mỗi ngày.
 *
 * Trạng thái (chrome.storage.local, khóa `meow_water`) – chỉ service worker ghi:
 *   { days: { 'YYYY-MM-DD': số ly }, lastDrinkAt: ms|null, lastRemindAt: ms|null, snoozeUntil: ms|null }
 * Thiết lập nằm trong meow_settings: waterEnabled, waterEvery (phút), waterStart, waterEnd (HH:mm), waterGoal (ly).
 *
 * planWater() là hàm thuần (unit test được): service worker gọi mỗi phút để biết có cần nhắc không.
 */
(function (root) {
  'use strict';
  const S = root.MeowTask.schema;

  const KEY = 'meow_water';
  const MIN = 60 * 1000;
  const SNOOZE_MS = 15 * MIN;
  const KEEP_DAYS = 31;
  const MAX_CUPS = 30;
  const EVERY_OPTIONS = Object.freeze([30, 45, 60, 90, 120]);
  const GOAL_OPTIONS = Object.freeze([4, 6, 8, 10, 12]);
  const CUP_ML = 250;
  const NOTIFY_ID = 'meow:water';

  const num = (v) => (Number.isFinite(v) ? v : null);

  function normalizeState(st) {
    const s = st && typeof st === 'object' ? st : {};
    const days = {};
    if (s.days && typeof s.days === 'object') {
      Object.keys(s.days).forEach((k) => {
        const n = s.days[k];
        if (S.isValidDateStr(k) && Number.isInteger(n) && n > 0) days[k] = Math.min(n, MAX_CUPS);
      });
    }
    return { days, lastDrinkAt: num(s.lastDrinkAt), lastRemindAt: num(s.lastRemindAt), snoozeUntil: num(s.snoozeUntil) };
  }

  /** Thiết lập nước đã kiểm tra (giá trị lạ => mặc định). */
  function config(settings) {
    const d = S.DEFAULT_SETTINGS;
    const c = { ...d, ...(settings || {}) };
    return {
      enabled: !!c.waterEnabled,
      every: Number.isFinite(c.waterEvery) && c.waterEvery >= 15 && c.waterEvery <= 240 ? c.waterEvery : d.waterEvery,
      start: S.isValidTimeStr(c.waterStart) ? c.waterStart : d.waterStart,
      end: S.isValidTimeStr(c.waterEnd) ? c.waterEnd : d.waterEnd,
      goal: Number.isInteger(c.waterGoal) && c.waterGoal >= 1 && c.waterGoal <= MAX_CUPS ? c.waterGoal : d.waterGoal
    };
  }

  function atTime(hhmm, now) {
    const [h, m] = hhmm.split(':').map(Number);
    const d = new Date(now);
    d.setHours(h, m, 0, 0);
    return d.getTime();
  }

  const cupsOn = (st, dayKey) => normalizeState(st).days[dayKey] || 0;
  const cupsToday = (st, now = Date.now()) => cupsOn(st, S.dateKey(new Date(now)));

  /** Tóm tắt cho giao diện: số ly hôm nay, mục tiêu, phần trăm. */
  function todayInfo(st, settings, now = Date.now()) {
    const cfg = config(settings);
    const cups = cupsToday(st, now);
    return { cups, goal: cfg.goal, enabled: cfg.enabled, done: cups >= cfg.goal, percent: Math.min(100, Math.round((cups / cfg.goal) * 100)), ml: cups * CUP_ML };
  }

  /**
   * Có cần nhắc uống nước bây giờ không?
   * Mốc tính giờ = lần uống / lần nhắc gần nhất (nhưng không trước giờ bắt đầu hôm nay).
   * @returns {{notification: object|null, state: object, changed: boolean}}
   */
  function planWater(stateIn, settings, now = Date.now()) {
    const st = normalizeState(stateIn);
    const before = JSON.stringify(st);
    const cfg = config(settings);
    let notification = null;
    const start = atTime(cfg.start, now);
    const end = atTime(cfg.end, now);
    const inWindow = start < end && now >= start && now < end;
    const cups = cupsToday(st, now);

    if (!cfg.enabled || !inWindow || cups >= cfg.goal) {
      // ngoài giờ / đã đủ: bỏ hẹn "nhắc lại sau" cũ để mai không bị nhắc dồn
      if (st.snoozeUntil !== null && (!cfg.enabled || now >= end || cups >= cfg.goal)) st.snoozeUntil = null;
    } else if (st.snoozeUntil !== null) {
      if (now >= st.snoozeUntil) { st.snoozeUntil = null; st.lastRemindAt = now; notification = buildNotification(cups, cfg); }
    } else {
      const anchor = Math.max(start, st.lastDrinkAt || 0, st.lastRemindAt || 0);
      if (now - anchor >= cfg.every * MIN) { st.lastRemindAt = now; notification = buildNotification(cups, cfg); }
    }
    return { notification, state: st, changed: JSON.stringify(st) !== before };
  }

  const TIPS = [
    'Một ly nhỏ thôi cũng được nha~',
    'Nói chuyện với khách nhiều thì càng cần uống nước đó!',
    'Uống nước giúp tỉnh táo, làm việc hiệu quả hơn.',
    'Đứng dậy đi lấy nước, tiện vươn vai luôn nhé.'
  ];

  function buildNotification(cups, cfg) {
    const left = cfg.goal - cups;
    return {
      id: NOTIFY_ID,
      kind: 'water',
      title: '💧 Uống nước thôi!',
      message: `Hôm nay bạn đã uống ${cups}/${cfg.goal} ly, còn ${left} ly nữa. ${TIPS[cups % TIPS.length]}`,
      priority: 1,
      requireInteraction: false,
      buttons: ['💧 Đã uống 1 ly', '⏰ Nhắc lại sau 15 phút']
    };
  }

  /** Cộng / bớt ly hôm nay. Uống thì đặt lại đồng hồ nhắc. */
  function drink(stateIn, delta = 1, now = Date.now()) {
    const st = normalizeState(stateIn);
    const today = S.dateKey(new Date(now));
    const n = Math.max(0, Math.min(MAX_CUPS, (st.days[today] || 0) + (delta > 0 ? 1 : -1)));
    if (n) st.days[today] = n; else delete st.days[today];
    if (delta > 0) { st.lastDrinkAt = now; st.snoozeUntil = null; }
    // chỉ giữ ~1 tháng gần nhất
    const cut = new Date(now); cut.setDate(cut.getDate() - KEEP_DAYS);
    const cutKey = S.dateKey(cut);
    Object.keys(st.days).forEach((k) => { if (k < cutKey) delete st.days[k]; });
    return st;
  }

  function snooze(stateIn, now = Date.now(), ms = SNOOZE_MS) {
    return { ...normalizeState(stateIn), snoozeUntil: now + ms };
  }

  /** Vừa bật nhắc: tính giờ từ bây giờ (không nhắc ngay lập tức). */
  function restart(stateIn, now = Date.now()) {
    return { ...normalizeState(stateIn), lastRemindAt: now, snoozeUntil: null };
  }

  /* ---------------- service worker ---------------- */

  const area = () => root.chrome.storage.local;

  async function read() {
    return normalizeState((await area().get(KEY))[KEY]);
  }

  /** Đọc → fn → ghi, xếp vào hàng đợi ghi chung để không ghi đè lẫn nhau. */
  function update(fn) {
    return root.MeowTask.repo.enqueue(async () => {
      const cur = await read();
      const next = fn(cur);
      if (JSON.stringify(next) !== JSON.stringify(cur)) await area().set({ [KEY]: next });
      return next;
    });
  }

  async function handleCommand(msg) {
    const p = msg.payload || {};
    if (msg.type === 'water:drink') {
      const st = await update((cur) => drink(cur, p.delta === -1 ? -1 : 1));
      return { ok: true, cups: cupsToday(st) };
    }
    return { ok: false, error: 'Lệnh không được hỗ trợ: ' + msg.type };
  }

  const api = {
    KEY, NOTIFY_ID, SNOOZE_MS, EVERY_OPTIONS, GOAL_OPTIONS, CUP_ML, MAX_CUPS,
    normalizeState, config, cupsToday, todayInfo, planWater, drink, snooze, restart,
    read, update, handleCommand
  };
  root.MeowTask.water = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
