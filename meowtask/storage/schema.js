/*
 * MeowTask – schema dữ liệu & các hàm nghiệp vụ thuần (không phụ thuộc DOM).
 * Dùng chung cho: service worker (importScripts), content scripts, popup, unit test (Node).
 */
(function (root) {
  'use strict';

  const SCHEMA_VERSION = 3;

  const KEYS = Object.freeze({
    META: 'meow_meta',         // { schemaVersion, installedAt, migratedAt }
    TASKS: 'meow_tasks',       // Task[]
    SETTINGS: 'meow_settings', // { catVisible, sleepAfterMinutes }
    UI: 'meow_ui',             // { catPos: {fx, fy}, panelOpen, view }
    NOTIFY: 'meow_notify',     // trạng thái nhắc việc – chỉ service worker ghi
    TOMBS: 'meow_tombs',       // { [id]: deletedAt } – dấu xóa cho đồng bộ giữa các máy (công việc & khoản thu chi)
    FINANCE: 'meow_finance',   // FinanceEntry[] – xem storage/finance.js
    INFO: 'meow_info',         // InfoItem[] – thông tin hay dùng (SĐT, email công ty…), xem storage/info.js
    WATER: 'meow_water'        // số ly nước mỗi ngày & mốc nhắc – chỉ service worker ghi, xem storage/water.js
  });

  /** Loại mục: công việc thường hoặc lịch hẹn / sự kiện (tiếp khách, họp…). */
  const KINDS = Object.freeze(['task', 'event']);
  const KIND_LABEL = Object.freeze({ task: 'Công việc', event: 'Lịch hẹn' });

  /** Lặp lại (v3). Mốc lặp là `repeatAnchor` – ngày bắt đầu do người dùng chọn. */
  const REPEATS = Object.freeze(['none', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly']);
  /** Lịch hẹn lặp được tự chuyển sang lần sau khi đã qua giờ hẹn bấy lâu. */
  const EVENT_ROLL_AFTER_MS = 2 * 60 * 60 * 1000;

  /** Nhắc trước bao nhiêu phút (null = không nhắc). */
  const REMIND_OPTIONS = Object.freeze([0, 5, 15, 30, 60, 120, 1440]);
  const DEFAULT_REMIND = Object.freeze({ task: 15, event: 60 });
  function remindLabel(min) {
    if (min === null || min === undefined) return 'Không nhắc';
    if (min === 0) return 'Đúng giờ';
    if (min < 60) return `Trước ${min} phút`;
    if (min < 1440) return `Trước ${min / 60} giờ`;
    return `Trước ${min / 1440} ngày`;
  }

  const PRIORITIES = Object.freeze(['high', 'medium', 'low']);
  const PRIORITY_LABEL = Object.freeze({ high: 'Cao', medium: 'Trung bình', low: 'Thấp' });
  const PRIORITY_RANK = Object.freeze({ high: 0, medium: 1, low: 2 });

  const STATUS = Object.freeze({ PENDING: 'pending', COMPLETED: 'completed' });
  const STATUS_LABEL = Object.freeze({ pending: 'Chưa hoàn thành', completed: 'Đã hoàn thành' });

  const VIEWS = Object.freeze(['today', 'upcoming', 'overdue', 'completed', 'all']);

  const LIMITS = Object.freeze({ TITLE_MAX: 200, NOTES_MAX: 20000, HISTORY_MAX: 50, LOCATION_MAX: 200 });
  const DUE_SOON_MS = 24 * 60 * 60 * 1000;

  const DEFAULT_SETTINGS = Object.freeze({
    catVisible: true,
    sleepAfterMinutes: 2,
    notifyEnabled: true,     // thông báo nhắc trước giờ
    digestEnabled: true,     // tóm tắt buổi sáng
    digestTime: '07:30',
    previewEnabled: true,    // báo trước lịch ngày mai vào buổi tối
    previewTime: '20:00',
    lastExportAt: null,      // lần cuối xuất file sao lưu (nhắc người dùng sao lưu định kỳ)
    syncEnabled: false,      // đồng bộ giữa các máy qua tài khoản trình duyệt (chrome.storage.sync)
    mascot: 'cat',           // linh vật: cat | dog | otter | rabbit | panda | fox (xem content/cat/cat-svg.js)
    waterEnabled: false,     // nhắc uống nước (storage/water.js)
    waterEvery: 60,          // nhắc mỗi bao nhiêu phút
    waterStart: '08:00',     // chỉ nhắc trong khung giờ này
    waterEnd: '18:00',
    waterGoal: 8             // mục tiêu số ly (250 ml) mỗi ngày
  });
  const DEFAULT_UI = Object.freeze({ catPos: null, panelOpen: false, view: 'today', mode: 'tasks', finView: 'all' });

  /* ---------------- tiện ích ngày giờ (giờ địa phương) ---------------- */

  const pad = (n) => String(n).padStart(2, '0');

  function dateKey(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function isValidDateStr(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }

  function isValidTimeStr(s) {
    return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  }

  /** Thời điểm deadline (ms). Không có giờ => hết ngày (23:59:59.999). */
  function deadlineMs(task) {
    if (!task || !task.deadlineDate) return null;
    const [y, m, d] = task.deadlineDate.split('-').map(Number);
    if (task.deadlineTime) {
      const [hh, mm] = task.deadlineTime.split(':').map(Number);
      return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
    }
    return new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
  }

  /* ---------------- tạo / chuẩn hoá task ---------------- */

  function genId() {
    const c = root.crypto;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID();
    return 't_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
  }

  /**
   * Kiểm tra & chuẩn hoá dữ liệu người dùng nhập.
   * @returns {{ok: true, value: object} | {ok: false, errors: Object<string,string>}}
   */
  function validateTaskInput(input) {
    const errors = {};
    const src = input || {};
    const title = typeof src.title === 'string' ? src.title.replace(/\s+/g, ' ').trim() : '';
    if (!title) errors.title = 'Vui lòng nhập tiêu đề công việc.';
    else if (title.length > LIMITS.TITLE_MAX) errors.title = `Tiêu đề tối đa ${LIMITS.TITLE_MAX} ký tự.`;

    let deadlineDate = src.deadlineDate ? String(src.deadlineDate) : null;
    let deadlineTime = src.deadlineTime ? String(src.deadlineTime) : null;
    if (deadlineDate && !isValidDateStr(deadlineDate)) errors.deadlineDate = 'Ngày deadline không hợp lệ.';
    if (deadlineTime && !isValidTimeStr(deadlineTime)) errors.deadlineTime = 'Giờ deadline không hợp lệ.';
    if (deadlineTime && !deadlineDate) errors.deadlineTime = 'Hãy chọn ngày trước khi chọn giờ.';

    const priority = PRIORITIES.includes(src.priority) ? src.priority : 'medium';

    const kind = KINDS.includes(src.kind) ? src.kind : 'task';
    const location = typeof src.location === 'string' ? src.location.replace(/\s+/g, ' ').trim() : '';
    if (location.length > LIMITS.LOCATION_MAX) errors.location = `Địa điểm tối đa ${LIMITS.LOCATION_MAX} ký tự.`;
    const rb = src.remindBefore === '' || src.remindBefore === undefined ? null : src.remindBefore;
    let remindBefore = rb === null ? null : Number(rb);
    if (remindBefore !== null && !REMIND_OPTIONS.includes(remindBefore)) remindBefore = DEFAULT_REMIND[kind];

    const repeat = REPEATS.includes(src.repeat) ? src.repeat : 'none';
    if (repeat !== 'none' && !deadlineDate) errors.repeat = 'Lịch lặp lại cần có ngày bắt đầu.';

    const notes = typeof src.notes === 'string' ? src.notes.replace(/\r\n/g, '\n') : '';
    if (notes.length > LIMITS.NOTES_MAX) errors.notes = `Ghi chú tối đa ${LIMITS.NOTES_MAX.toLocaleString('vi-VN')} ký tự.`;

    if (Object.keys(errors).length) return { ok: false, errors };
    return {
      ok: true,
      value: {
        title,
        deadlineDate: deadlineDate || null,
        deadlineTime: deadlineDate ? deadlineTime || null : null,
        priority,
        kind,
        location: kind === 'event' ? location : '',
        // nhắc trước giờ chỉ có nghĩa khi có giờ cụ thể
        remindBefore: deadlineDate && deadlineTime ? remindBefore : null,
        repeat,
        notes: notes.replace(/\s+$/, '')
      }
    };
  }

  function pushHistory(task, action, at, detail) {
    const h = Array.isArray(task.history) ? task.history.slice() : [];
    h.push(detail ? { action, at, detail } : { action, at });
    task.history = h.slice(-LIMITS.HISTORY_MAX);
  }

  function createTask(input, now = Date.now()) {
    const v = validateTaskInput(input);
    if (!v.ok) return v;
    const task = {
      id: genId(),
      ...v.value,
      status: STATUS.PENDING,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      repeatAnchor: v.value.repeat !== 'none' ? v.value.deadlineDate : null,
      history: []
    };
    pushHistory(task, 'created', now);
    return { ok: true, task };
  }

  const EDITABLE = ['title', 'deadlineDate', 'deadlineTime', 'priority', 'kind', 'location', 'remindBefore', 'repeat', 'notes'];

  /** Trả về bản sao task đã chỉnh sửa. Giữ nguyên id, createdAt, trạng thái hoàn thành. */
  function updateTask(task, input, now = Date.now()) {
    const merged = {};
    EDITABLE.forEach((k) => { merged[k] = k in (input || {}) ? input[k] : task[k]; });
    const v = validateTaskInput(merged);
    if (!v.ok) return v;
    const changed = EDITABLE.filter((k) => (task[k] ?? null) !== (v.value[k] ?? null));
    const next = { ...task, ...v.value };
    // người dùng đổi ngày hoặc kiểu lặp => ngày đang chọn trở thành mốc lặp mới
    if (next.repeat === 'none') next.repeatAnchor = null;
    else if (changed.includes('deadlineDate') || changed.includes('repeat') || !task.repeatAnchor) next.repeatAnchor = next.deadlineDate;
    if (changed.length) {
      next.updatedAt = Math.max(now, task.createdAt);
      pushHistory(next, 'edited', next.updatedAt, changed.join(','));
    }
    return { ok: true, task: next, changed };
  }

  function setCompleted(task, completed, now = Date.now()) {
    const want = completed ? STATUS.COMPLETED : STATUS.PENDING;
    if (task.status === want) return { ok: true, task, changed: false };
    const next = { ...task, status: want, completedAt: completed ? now : null, updatedAt: now };
    pushHistory(next, completed ? 'completed' : 'reopened', now);
    return { ok: true, task: next, changed: true };
  }

  /* ---------------- lặp lại ---------------- */

  const parseKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const daysIn = (y, m0) => new Date(y, m0 + 1, 0).getDate();
  const addDaysKey = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return dateKey(d); };

  /**
   * Ngày lặp kế tiếp, SAU `afterKey` (không tính afterKey), tính theo mốc `anchorKey`.
   * Hằng tháng / hằng năm luôn bám theo ngày của mốc: 31/01 → 28/02 → 31/03 (không bị trôi).
   */
  function nextOccurrence(rule, anchorKey, afterKey) {
    if (!REPEATS.includes(rule) || rule === 'none' || !isValidDateStr(anchorKey)) return null;
    let after = isValidDateStr(afterKey) ? afterKey : anchorKey;
    if (after < anchorKey) after = addDaysKey(anchorKey, -1);
    const anchor = parseKey(anchorKey);
    if (rule === 'daily') return addDaysKey(after, 1);
    if (rule === 'weekdays' || rule === 'weekly') {
      let k = addDaysKey(after, 1);
      for (let i = 0; i < 8; i++) {
        const wd = parseKey(k).getDay();
        if (rule === 'weekdays' ? wd >= 1 && wd <= 5 : wd === anchor.getDay()) return k;
        k = addDaysKey(k, 1);
      }
      return null;
    }
    const a = parseKey(after);
    if (rule === 'monthly') {
      for (let i = 0; i < 3; i++) {
        const y = a.getFullYear(), m = a.getMonth() + i;
        const yy = y + Math.floor(m / 12), mm = ((m % 12) + 12) % 12;
        const k = dateKey(new Date(yy, mm, Math.min(anchor.getDate(), daysIn(yy, mm))));
        if (k > after) return k;
      }
      return null;
    }
    if (rule === 'yearly') {
      for (let i = 0; i < 2; i++) {
        const y = a.getFullYear() + i, mm = anchor.getMonth();
        const k = dateKey(new Date(y, mm, Math.min(anchor.getDate(), daysIn(y, mm))));
        if (k > after) return k;
      }
    }
    return null;
  }

  const isRecurring = (t) => !!(t && t.repeat && t.repeat !== 'none' && t.deadlineDate);

  /** Chuyển một mục lặp sang lần kế tiếp sau max(ngày hiện tại của mục, `afterKey`). */
  function advance(task, afterKey, action, now) {
    const base = task.deadlineDate > afterKey ? task.deadlineDate : afterKey;
    const nextDate = nextOccurrence(task.repeat, task.repeatAnchor || task.deadlineDate, base);
    if (!nextDate) return null;
    const next = { ...task, deadlineDate: nextDate, status: STATUS.PENDING, completedAt: null, updatedAt: now };
    pushHistory(next, action, now, task.deadlineDate + '>' + nextDate);
    return next;
  }

  /**
   * Hoàn thành một lần của mục lặp: lưu bản "đã xong" (để thấy ở tab Đã xong & tính tiến độ hôm nay)
   * và chuyển mục gốc sang lần kế tiếp sau hôm nay.
   */
  function completeOccurrence(task, now = Date.now()) {
    const series = advance(task, dateKey(new Date(now)), 'completed', now);
    if (!series) return null;
    const done = {
      ...task,
      id: genId(),
      repeat: 'none',
      repeatAnchor: null,
      remindBefore: null,
      status: STATUS.COMPLETED,
      completedAt: now,
      updatedAt: now,
      seriesId: task.id,
      history: []
    };
    pushHistory(done, 'completed', now);
    return { series, done };
  }

  /** "Bỏ qua lần này": chuyển sang lần kế tiếp mà không ghi nhận hoàn thành. */
  function skipOccurrence(task, now = Date.now()) {
    if (!isRecurring(task)) return null;
    return advance(task, task.deadlineDate, 'skipped', now);
  }

  /** Lịch hẹn lặp đã qua giờ hẹn > 2 giờ => tự chuyển sang lần kế tiếp (không bị kẹt ở Quá hạn). */
  function rollPassedEvent(task, now = Date.now()) {
    if (!isRecurring(task) || task.kind !== 'event' || task.status !== STATUS.PENDING) return null;
    const dl = deadlineMs(task);
    if (dl === null || now - dl <= EVENT_ROLL_AFTER_MS) return null;
    // tìm lần đầu tiên còn chưa qua (máy tắt nhiều ngày vẫn nhảy đúng)
    let next = task;
    for (let i = 0; i < 400; i++) {
      const n = advance(next, next.deadlineDate, 'rolled', now);
      if (!n) return null;
      next = n;
      if (now - deadlineMs(next) <= EVENT_ROLL_AFTER_MS) break;
    }
    // chỉ giữ một dòng lịch sử cho cả lần nhảy
    const h = next.history.filter((x) => x.action !== 'rolled');
    h.push({ action: 'rolled', at: now, detail: task.deadlineDate + '>' + next.deadlineDate });
    next.history = h.slice(-LIMITS.HISTORY_MAX);
    return next;
  }

  function repeatLabel(rule, anchorKey) {
    if (!rule || rule === 'none') return 'Không lặp lại';
    const d = isValidDateStr(anchorKey) ? parseKey(anchorKey) : null;
    switch (rule) {
      case 'daily': return 'Hằng ngày';
      case 'weekdays': return 'Thứ 2 – Thứ 6 hằng tuần';
      case 'weekly': return d ? `Hằng tuần vào ${WEEKDAYS[d.getDay()]}` : 'Hằng tuần';
      case 'monthly': return d ? `Hằng tháng vào ngày ${d.getDate()}` : 'Hằng tháng';
      case 'yearly': return d ? `Hằng năm vào ${pad(d.getDate())}/${pad(d.getMonth() + 1)}` : 'Hằng năm';
      default: return '';
    }
  }

  /** Chuẩn hoá một task đọc từ storage (phòng dữ liệu hỏng/thiếu trường). */
  function sanitizeStoredTask(t) {
    if (!t || typeof t !== 'object' || typeof t.id !== 'string') return null;
    const now = Date.now();
    const title = typeof t.title === 'string' && t.title.trim() ? t.title.trim().slice(0, LIMITS.TITLE_MAX) : '(Không có tiêu đề)';
    const deadlineDate = isValidDateStr(t.deadlineDate) ? t.deadlineDate : null;
    const status = t.status === STATUS.COMPLETED ? STATUS.COMPLETED : STATUS.PENDING;
    const createdAt = Number.isFinite(t.createdAt) ? t.createdAt : now;
    const kind = KINDS.includes(t.kind) ? t.kind : 'task';
    const deadlineTime = deadlineDate && isValidTimeStr(t.deadlineTime) ? t.deadlineTime : null;
    return {
      id: t.id,
      title,
      deadlineDate,
      deadlineTime,
      priority: PRIORITIES.includes(t.priority) ? t.priority : 'medium',
      kind,
      location: kind === 'event' && typeof t.location === 'string' ? t.location.slice(0, LIMITS.LOCATION_MAX) : '',
      remindBefore: deadlineTime && REMIND_OPTIONS.includes(t.remindBefore) ? t.remindBefore : null,
      repeat: deadlineDate && REPEATS.includes(t.repeat) ? t.repeat : 'none',
      repeatAnchor: deadlineDate && REPEATS.includes(t.repeat) && t.repeat !== 'none'
        ? (isValidDateStr(t.repeatAnchor) && t.repeatAnchor <= deadlineDate ? t.repeatAnchor : deadlineDate)
        : null,
      ...(typeof t.seriesId === 'string' ? { seriesId: t.seriesId } : {}),
      notes: typeof t.notes === 'string' ? t.notes : '',
      status,
      createdAt,
      updatedAt: Number.isFinite(t.updatedAt) ? t.updatedAt : createdAt,
      completedAt: status === STATUS.COMPLETED && Number.isFinite(t.completedAt) ? t.completedAt : (status === STATUS.COMPLETED ? createdAt : null),
      history: Array.isArray(t.history) ? t.history.filter((h) => h && typeof h.action === 'string').slice(-LIMITS.HISTORY_MAX) : []
    };
  }

  /* ---------------- migration ---------------- */

  /**
   * Nâng cấp dữ liệu cũ lên SCHEMA_VERSION hiện tại.
   * Không bao giờ xoá task: chỉ chuẩn hoá.
   * @param {object} data – giá trị đọc từ chrome.storage.local
   * @returns {{changed: boolean, data: object}}
   */
  function migrate(data, now = Date.now()) {
    const out = {};
    let changed = false;
    const meta = data[KEYS.META] && typeof data[KEYS.META] === 'object' ? { ...data[KEYS.META] } : null;
    const from = meta && Number.isInteger(meta.schemaVersion) ? meta.schemaVersion : 0;

    if (!meta || from < SCHEMA_VERSION) {
      // v0 -> v1: khởi tạo cấu trúc.
      // v2 -> v3: thêm repeat / repeatAnchor (mặc định 'none').
      // v1 -> v2: thêm kind / location / remindBefore (sanitizeStoredTask điền mặc định; việc cũ có giờ
      //           được bật nhắc mặc định – xem vòng lặp bên dưới). Thêm bước vN -> vN+1 ở đây khi cần.
      out[KEYS.META] = { ...(meta || {}), schemaVersion: SCHEMA_VERSION, installedAt: (meta && meta.installedAt) || now, migratedAt: now };
      changed = true;
    }

    const rawTasks = Array.isArray(data[KEYS.TASKS]) ? data[KEYS.TASKS] : [];
    const seen = new Set();
    const tasks = [];
    rawTasks.forEach((t) => {
      const s = sanitizeStoredTask(t);
      if (s && from < 2 && s.deadlineTime && !('remindBefore' in t)) s.remindBefore = DEFAULT_REMIND[s.kind];
      if (s && !seen.has(s.id)) { seen.add(s.id); tasks.push(s); }
    });
    if (!Array.isArray(data[KEYS.TASKS]) || JSON.stringify(tasks) !== JSON.stringify(rawTasks)) {
      out[KEYS.TASKS] = tasks;
      changed = true;
    }

    if (!data[KEYS.SETTINGS] || typeof data[KEYS.SETTINGS] !== 'object') {
      out[KEYS.SETTINGS] = { ...DEFAULT_SETTINGS };
      changed = true;
    } else if (Object.keys(DEFAULT_SETTINGS).some((k) => !(k in data[KEYS.SETTINGS]))) {
      out[KEYS.SETTINGS] = { ...DEFAULT_SETTINGS, ...data[KEYS.SETTINGS] };
      changed = true;
    }
    if (!data[KEYS.UI] || typeof data[KEYS.UI] !== 'object') {
      out[KEYS.UI] = { ...DEFAULT_UI };
      changed = true;
    }
    return { changed, data: out };
  }

  /* ---------------- phân loại theo ngày ---------------- */

  function isOverdue(task, now = Date.now()) {
    if (task.status !== STATUS.PENDING) return false;
    const dl = deadlineMs(task);
    return dl !== null && dl < now;
  }

  function isDueSoon(task, now = Date.now()) {
    if (task.status !== STATUS.PENDING) return false;
    const dl = deadlineMs(task);
    return dl !== null && dl >= now && dl - now <= DUE_SOON_MS;
  }

  /**
   * Hôm nay  = deadline hôm nay  + việc quá hạn chưa xong + việc không deadline chưa xong
   *          + mọi việc được hoàn thành trong hôm nay.
   * Sắp tới  = deadline sau hôm nay.
   * Quá hạn  = chưa xong và đã qua deadline.
   * Đã xong  = trạng thái completed.
   * Tất cả   = mọi task (không bao giờ tự xoá).
   */
  function inView(task, view, now = Date.now()) {
    const today = dateKey(new Date(now));
    switch (view) {
      case 'today': {
        if (task.deadlineDate === today) return true;
        if (isOverdue(task, now)) return true;
        if (!task.deadlineDate && task.status === STATUS.PENDING) return true;
        // việc hoàn thành trong hôm nay (kể cả việc trễ hạn vừa làm xong) vẫn ở lại để tính tiến độ
        return task.status === STATUS.COMPLETED && !!task.completedAt && dateKey(new Date(task.completedAt)) === today;
      }
      case 'upcoming': return !!task.deadlineDate && task.deadlineDate > today;
      case 'overdue': return isOverdue(task, now);
      case 'completed': return task.status === STATUS.COMPLETED;
      case 'all': return true;
      default: return false;
    }
  }

  function compareTasks(view) {
    return (a, b) => {
      if (view === 'completed') return (b.completedAt || 0) - (a.completedAt || 0);
      // chưa xong lên trước
      if (a.status !== b.status) return a.status === STATUS.PENDING ? -1 : 1;
      const da = deadlineMs(a), db = deadlineMs(b);
      if (da !== db) {
        if (da === null) return 1;
        if (db === null) return -1;
        return da - db;
      }
      const pr = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      if (pr) return pr;
      return a.createdAt - b.createdAt;
    };
  }

  function filterTasks(tasks, view, now = Date.now()) {
    return tasks.filter((t) => inView(t, view, now)).sort(compareTasks(view));
  }

  function computeStats(tasks, now = Date.now()) {
    const total = tasks.length;
    const completed = tasks.filter((t) => t.status === STATUS.COMPLETED).length;
    const overdue = tasks.filter((t) => isOverdue(t, now)).length;
    return {
      total,
      completed,
      pending: total - completed,
      overdue,
      percent: total ? Math.round((completed / total) * 100) : 0
    };
  }

  function countViews(tasks, now = Date.now()) {
    const out = {};
    VIEWS.forEach((v) => {
      out[v] = tasks.filter((t) => inView(t, v, now) && (v === 'completed' || v === 'all' || t.status === STATUS.PENDING)).length;
    });
    return out;
  }

  /* ---------------- định dạng tiếng Việt ---------------- */

  const WEEKDAYS = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

  function formatLongDate(d) {
    return `${WEEKDAYS[d.getDay()]}, ngày ${d.getDate()} tháng ${d.getMonth() + 1} năm ${d.getFullYear()}`;
  }

  function formatDateTime(ms) {
    if (!Number.isFinite(ms)) return '—';
    const d = new Date(ms);
    return `${pad(d.getHours())}:${pad(d.getMinutes())} ngày ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  }

  function formatDeadline(task, now = Date.now()) {
    if (!task.deadlineDate) return 'Không có deadline';
    const [y, m, d] = task.deadlineDate.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    const today = new Date(now); today.setHours(0, 0, 0, 0);
    const diffDays = Math.round((date - today) / 86400000);
    let day;
    if (diffDays === 0) day = 'Hôm nay';
    else if (diffDays === 1) day = 'Ngày mai';
    else if (diffDays === -1) day = 'Hôm qua';
    else day = `${pad(d)}/${pad(m)}${y !== today.getFullYear() ? '/' + y : ''}`;
    return task.deadlineTime ? `${task.deadlineTime} · ${day}` : day;
  }

  function formatGroupDate(dateStr, now = Date.now()) {
    if (!dateStr) return 'Không có deadline';
    const [y, m, d] = dateStr.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    const today = new Date(now); today.setHours(0, 0, 0, 0);
    const diff = Math.round((date - today) / 86400000);
    const base = `${WEEKDAYS[date.getDay()]}, ${pad(d)}/${pad(m)}/${y}`;
    if (diff === 0) return `Hôm nay · ${base}`;
    if (diff === 1) return `Ngày mai · ${base}`;
    return base;
  }

  const HISTORY_LABEL = Object.freeze({
    created: 'Tạo công việc',
    edited: 'Chỉnh sửa',
    completed: 'Đánh dấu hoàn thành',
    reopened: 'Bỏ đánh dấu hoàn thành',
    skipped: 'Bỏ qua lần này',
    rolled: 'Tự chuyển sang lần kế tiếp'
  });

  const FIELD_LABEL = Object.freeze({
    title: 'tiêu đề', deadlineDate: 'ngày deadline', deadlineTime: 'giờ deadline', priority: 'ưu tiên', notes: 'ghi chú',
    kind: 'loại', location: 'địa điểm', remindBefore: 'nhắc nhở', repeat: 'lặp lại'
  });

  const api = {
    SCHEMA_VERSION, KEYS, KINDS, KIND_LABEL, REPEATS, EVENT_ROLL_AFTER_MS, nextOccurrence, isRecurring, completeOccurrence, skipOccurrence, rollPassedEvent, repeatLabel, REMIND_OPTIONS, DEFAULT_REMIND, remindLabel, PRIORITIES, PRIORITY_LABEL, PRIORITY_RANK, STATUS, STATUS_LABEL, VIEWS, LIMITS,
    DEFAULT_SETTINGS, DEFAULT_UI, HISTORY_LABEL, FIELD_LABEL, DUE_SOON_MS,
    pad, dateKey, isValidDateStr, isValidTimeStr, deadlineMs, genId,
    validateTaskInput, createTask, updateTask, setCompleted, sanitizeStoredTask, migrate,
    isOverdue, isDueSoon, inView, filterTasks, compareTasks, computeStats, countViews,
    formatLongDate, formatDateTime, formatDeadline, formatGroupDate
  };

  root.MeowTask = root.MeowTask || {};
  root.MeowTask.schema = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
