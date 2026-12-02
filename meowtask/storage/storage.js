/*
 * MeowTask – lớp lưu trữ trên chrome.storage.local.
 *
 * Hai vai trò:
 *  - MeowTask.repo   : chạy trong service worker. Là NƠI DUY NHẤT ghi danh sách công việc.
 *                      Mọi thao tác ghi được xếp hàng tuần tự (read-modify-write an toàn
 *                      khi nhiều tab cùng thao tác).
 *  - MeowTask.store  : chạy trong content script / popup. Đọc dữ liệu, lắng nghe thay đổi
 *                      (đồng bộ giữa các tab), gửi lệnh ghi tới service worker,
 *                      và tự ghi các khoá UI/Settings không quan trọng (vị trí mèo, view…).
 */
(function (root) {
  'use strict';
  const S = root.MeowTask.schema;
  const { KEYS } = S;

  const area = () => root.chrome && root.chrome.storage && root.chrome.storage.local;

  function get(keys) {
    return area().get(keys);
  }
  function set(obj) {
    return area().set(obj);
  }

  /* =====================  REPOSITORY (service worker)  ===================== */

  let queue = Promise.resolve();
  function enqueue(fn) {
    const p = queue.then(fn);
    queue = p.catch(() => {});
    return p;
  }

  async function ensureSchema() {
    return enqueue(async () => {
      const data = await get(Object.values(KEYS));
      const res = S.migrate(data);
      if (res.changed) await set(res.data);
      return res.changed;
    });
  }

  async function readTasks() {
    const data = await get(KEYS.TASKS);
    const list = Array.isArray(data[KEYS.TASKS]) ? data[KEYS.TASKS] : [];
    return list.map(S.sanitizeStoredTask).filter(Boolean);
  }

  /**
   * Dấu xóa (tombstone) { id: deletedAt } – để đồng bộ biết mục nào bị xóa trên máy này.
   * Ghi tự động cho MỌI lệnh làm biến mất một mục (xóa, thay thế khi khôi phục, quay lại bản sao…).
   */
  async function trackTombstones(before, after, now) {
    const data = await get(KEYS.TOMBS);
    const tombs = { ...(data[KEYS.TOMBS] || {}) };
    const afterIds = new Set(after.map((t) => t.id));
    let changed = false;
    before.forEach((t) => { if (!afterIds.has(t.id)) { tombs[t.id] = now; changed = true; } });
    // mục "sống lại" (khôi phục bản cũ): bỏ dấu xóa và đánh dấu vừa cập nhật để máy khác không xóa lại
    const revived = after.map((t) => {
      if (!(t.id in tombs)) return t;
      delete tombs[t.id];
      changed = true;
      return { ...t, updatedAt: Math.max(now, (t.updatedAt || 0) + 1) };
    });
    if (changed) await set({ [KEYS.TOMBS]: tombs });
    return revived;
  }

  function mutate(fn) {
    return enqueue(async () => {
      const tasks = await readTasks();
      const result = await fn(tasks); // fn có thể bất đồng bộ (vd. ghi bản sao lưu trước khi thay thế)
      if (!result.ok) return result;
      if (result.tasks) {
        // result.skipTombs: lệnh từ chính bộ đồng bộ (đã tự xử lý dấu xóa)
        const next = result.skipTombs ? result.tasks : await trackTombstones(tasks, result.tasks, Date.now());
        await set({ [KEYS.TASKS]: next });
      }
      return result;
    });
  }

  const repo = {
    ensureSchema,
    /** Chạy fn trong hàng đợi ghi chung (dùng cho dữ liệu tài chính – cùng hàng đợi để không chen nhau). */
    enqueue,
    /** Ghi tuần tự với hàm tùy ý (dùng cho sao lưu / khôi phục). fn(tasks) => {ok, tasks?} */
    transaction: mutate,
    readTasks,

    create(input) {
      return mutate((tasks) => {
        const r = S.createTask(input);
        if (!r.ok) return r;
        return { ok: true, task: r.task, tasks: tasks.concat(r.task) };
      });
    },

    update(id, input) {
      return mutate((tasks) => {
        const i = tasks.findIndex((t) => t.id === id);
        if (i < 0) return { ok: false, error: 'Không tìm thấy công việc (có thể đã bị xóa).' };
        const r = S.updateTask(tasks[i], input);
        if (!r.ok) return r;
        const next = tasks.slice(); next[i] = r.task;
        return { ok: true, task: r.task, tasks: r.changed.length ? next : null };
      });
    },

    setCompleted(id, completed) {
      return mutate((tasks) => {
        const i = tasks.findIndex((t) => t.id === id);
        if (i < 0) return { ok: false, error: 'Không tìm thấy công việc (có thể đã bị xóa).' };
        const cur = tasks[i];
        if (completed && S.isRecurring(cur) && cur.status === S.STATUS.PENDING) {
          // mục lặp: lưu bản "đã xong" + chuyển mục gốc sang lần kế tiếp
          const r = S.completeOccurrence(cur);
          if (r) {
            const next = tasks.slice(); next[i] = r.series; next.push(r.done);
            return { ok: true, task: r.done, series: r.series, recurring: true, tasks: next };
          }
        }
        const r = S.setCompleted(cur, !!completed);
        const next = tasks.slice(); next[i] = r.task;
        return { ok: true, task: r.task, tasks: r.changed ? next : null };
      });
    },

    skip(id) {
      return mutate((tasks) => {
        const i = tasks.findIndex((t) => t.id === id);
        if (i < 0) return { ok: false, error: 'Không tìm thấy công việc (có thể đã bị xóa).' };
        const n = S.skipOccurrence(tasks[i]);
        if (!n) return { ok: false, error: 'Mục này không lặp lại.' };
        const next = tasks.slice(); next[i] = n;
        return { ok: true, task: n, tasks: next };
      });
    },

    /** Gọi định kỳ từ service worker: chuyển các lịch hẹn lặp đã qua sang lần kế tiếp. */
    rollRecurring(now = Date.now()) {
      return mutate((tasks) => {
        let changed = 0;
        const next = tasks.map((t) => {
          const n = S.rollPassedEvent(t, now);
          if (n) changed++;
          return n || t;
        });
        return { ok: true, rolled: changed, tasks: changed ? next : null };
      });
    },

    remove(id) {
      return mutate((tasks) => {
        const next = tasks.filter((t) => t.id !== id);
        if (next.length === tasks.length) return { ok: false, error: 'Không tìm thấy công việc (có thể đã bị xóa).' };
        return { ok: true, id, tasks: next };
      });
    }
  };

  /** Bộ xử lý message dùng chung cho service worker. */
  async function handleCommand(msg) {
    if (!msg || typeof msg.type !== 'string') return { ok: false, error: 'Lệnh không hợp lệ.' };
    const p = msg.payload || {};
    switch (msg.type) {
      case 'task:create': return repo.create(p.data);
      case 'task:update': return repo.update(p.id, p.data);
      case 'task:setCompleted': return repo.setCompleted(p.id, p.completed);
      case 'task:delete': return repo.remove(p.id);
      case 'task:skip': return repo.skip(p.id);
      case 'task:import':
        if (!root.MeowTask.backup) return { ok: false, error: 'Không hỗ trợ.' };
        return root.MeowTask.backup.importIntoRepo(repo, p);
      case 'fin:create':
      case 'fin:update':
      case 'fin:delete':
        return root.MeowTask.finance.handleCommand(msg);
      case 'info:create':
      case 'info:update':
      case 'info:delete':
        return root.MeowTask.info.handleCommand(msg);
      case 'water:drink':
        return root.MeowTask.water.handleCommand(msg);
      case 'task:restoreSnapshot':
        if (!root.MeowTask.backup) return { ok: false, error: 'Không hỗ trợ.' };
        return root.MeowTask.backup.restoreSnapshot(repo, p.id);
      default: return { ok: false, error: 'Lệnh không được hỗ trợ: ' + msg.type };
    }
  }

  /* =====================  STORE (content script / popup)  ===================== */

  function isContextValid() {
    try { return !!(root.chrome && root.chrome.runtime && root.chrome.runtime.id); } catch (_) { return false; }
  }

  async function loadAll() {
    const F = root.MeowTask.finance;
    const I = root.MeowTask.info;
    const W = root.MeowTask.water;
    const data = await get([KEYS.TASKS, KEYS.SETTINGS, KEYS.UI, KEYS.FINANCE, KEYS.INFO, KEYS.WATER]);
    const tasks = (Array.isArray(data[KEYS.TASKS]) ? data[KEYS.TASKS] : []).map(S.sanitizeStoredTask).filter(Boolean);
    return {
      tasks,
      finance: F ? F.sanitizeList(data[KEYS.FINANCE]) : [],
      info: I ? I.sanitizeList(data[KEYS.INFO]) : [],
      water: W ? W.normalizeState(data[KEYS.WATER]) : null,
      settings: { ...S.DEFAULT_SETTINGS, ...(data[KEYS.SETTINGS] || {}) },
      ui: { ...S.DEFAULT_UI, ...(data[KEYS.UI] || {}) }
    };
  }

  /** Gọi callback(partialState) mỗi khi storage thay đổi ở bất kỳ tab nào. */
  function subscribe(cb) {
    const listener = (changes, areaName) => {
      if (areaName !== 'local') return;
      const partial = {};
      if (changes[KEYS.TASKS]) {
        const v = changes[KEYS.TASKS].newValue;
        partial.tasks = (Array.isArray(v) ? v : []).map(S.sanitizeStoredTask).filter(Boolean);
      }
      if (changes[KEYS.FINANCE] && root.MeowTask.finance) partial.finance = root.MeowTask.finance.sanitizeList(changes[KEYS.FINANCE].newValue);
      if (changes[KEYS.WATER] && root.MeowTask.water) partial.water = root.MeowTask.water.normalizeState(changes[KEYS.WATER].newValue);
      if (changes[KEYS.INFO] && root.MeowTask.info) partial.info = root.MeowTask.info.sanitizeList(changes[KEYS.INFO].newValue);
      if (changes[KEYS.SETTINGS]) partial.settings = { ...S.DEFAULT_SETTINGS, ...(changes[KEYS.SETTINGS].newValue || {}) };
      if (changes[KEYS.UI]) partial.ui = { ...S.DEFAULT_UI, ...(changes[KEYS.UI].newValue || {}) };
      if (Object.keys(partial).length) cb(partial);
    };
    root.chrome.storage.onChanged.addListener(listener);
    return () => { try { root.chrome.storage.onChanged.removeListener(listener); } catch (_) { /* context gone */ } };
  }

  const CONTEXT_ERROR = 'MeowTask vừa được cập nhật hoặc tải lại. Hãy tải lại trang (F5) để tiếp tục.';

  async function command(type, payload) {
    if (!isContextValid()) return { ok: false, error: CONTEXT_ERROR, contextLost: true };
    try {
      const res = await root.chrome.runtime.sendMessage({ type, payload });
      return res || { ok: false, error: 'Không nhận được phản hồi từ MeowTask.' };
    } catch (e) {
      const lost = /context invalidated|Receiving end does not exist/i.test(String(e && e.message));
      return { ok: false, error: lost ? CONTEXT_ERROR : 'Lỗi lưu dữ liệu: ' + (e && e.message), contextLost: lost };
    }
  }

  let uiWrite = Promise.resolve();
  function patchKey(key, defaults, partial) {
    if (!isContextValid()) return Promise.resolve(false);
    uiWrite = uiWrite.then(async () => {
      const data = await get(key);
      await set({ [key]: { ...defaults, ...(data[key] || {}), ...partial } });
      return true;
    }).catch(() => false);
    return uiWrite;
  }

  const store = {
    loadAll,
    subscribe,
    isContextValid,
    CONTEXT_ERROR,
    createTask: (data) => command('task:create', { data }),
    updateTask: (id, data) => command('task:update', { id, data }),
    setCompleted: (id, completed) => command('task:setCompleted', { id, completed }),
    deleteTask: (id) => command('task:delete', { id }),
    skipOccurrence: (id) => command('task:skip', { id }),
    importData: (tasks, settings, mode, finance, info) => command('task:import', { tasks, settings, mode, finance, info }),
    createEntry: (data) => command('fin:create', { data }),
    updateEntry: (id, data) => command('fin:update', { id, data }),
    deleteEntry: (id) => command('fin:delete', { id }),
    createInfo: (data) => command('info:create', { data }),
    updateInfo: (id, data) => command('info:update', { id, data }),
    deleteInfo: (id) => command('info:delete', { id }),
    drinkWater: (delta = 1) => command('water:drink', { delta }),
    restoreSnapshot: (id) => command('task:restoreSnapshot', { id }),
    patchUi: (partial) => patchKey(KEYS.UI, S.DEFAULT_UI, partial),
    patchSettings: (partial) => patchKey(KEYS.SETTINGS, S.DEFAULT_SETTINGS, partial)
  };

  root.MeowTask.repo = repo;
  root.MeowTask.handleCommand = handleCommand;
  root.MeowTask.store = store;
})(typeof globalThis !== 'undefined' ? globalThis : this);
