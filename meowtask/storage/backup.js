/*
 * MeowTask – sao lưu & khôi phục.
 *
 *  - buildExport / parseImport : file .json (định dạng "meowtask-backup", format 1) – dùng để khôi phục.
 *  - toCSV                     : bảng tính để xem / in (KHÔNG dùng để khôi phục).
 *  - mergeTasks                : gộp dữ liệu từ file với dữ liệu hiện có (giữ bản cập nhật mới hơn).
 *  - snapshots                 : bản sao tự động trong chrome.storage.local (meow_backups) – mỗi ngày một bản
 *                                + trước mỗi lần khôi phục, để lỡ tay vẫn quay lại được.
 *  - importIntoRepo / restoreSnapshot : chạy trong service worker, qua hàng đợi ghi của repo.
 *
 * Phần logic là hàm thuần (unit test được); chỉ các hàm *IntoRepo / ensureDailySnapshot chạm vào chrome.storage.
 */
(function (root) {
  'use strict';
  const S = root.MeowTask.schema;
  const { KEYS } = S;

  const APP = 'meowtask-backup';
  const FORMAT = 1;
  const BACKUP_KEY = 'meow_backups';
  const MAX_DAILY = 7;
  const MAX_OTHER = 3;
  const MAX_FILE_BYTES = 10 * 1024 * 1024;
  const EXPORT_REMIND_DAYS = 14;

  const REASON_LABEL = Object.freeze({
    daily: 'Tự động mỗi ngày',
    'before-import': 'Trước khi khôi phục từ file',
    'before-restore': 'Trước khi quay lại bản cũ'
  });

  /* ---------------- xuất ---------------- */

  function pickSettings(src) {
    const out = {};
    const s = src && typeof src === 'object' ? src : {};
    Object.keys(S.DEFAULT_SETTINGS).forEach((k) => {
      if (k === 'lastExportAt' || k === 'syncEnabled') return; // thiết lập riêng của từng máy
      const def = S.DEFAULT_SETTINGS[k];
      const v = s[k];
      if (v === undefined || v === null) return;
      if (typeof def === 'boolean' && typeof v === 'boolean') out[k] = v;
      else if (typeof def === 'number' && Number.isFinite(v) && v >= 0) out[k] = v;
      else if (k === 'mascot' && typeof v === 'string' && /^[a-z]{2,20}$/.test(v)) out[k] = v;
      else if (typeof def === 'string' && S.isValidTimeStr(v)) out[k] = v;
    });
    return out;
  }

  const F = () => root.MeowTask.finance;
  const I = () => root.MeowTask.info;

  function buildExport(tasks, settings, now = Date.now(), finance = [], info = []) {
    return {
      app: APP,
      format: FORMAT,
      schemaVersion: S.SCHEMA_VERSION,
      exportedAt: new Date(now).toISOString(),
      count: tasks.length,
      settings: pickSettings(settings),
      tasks,
      finance, // khoản thu / chi (file cũ không có trường này => coi như rỗng)
      info // thông tin hay dùng (SĐT, email công ty…) – file cũ không có => rỗng
    };
  }

  function fileName(ext, now = Date.now()) {
    const d = new Date(now);
    return `meowtask-sao-luu-${S.dateKey(d)}-${S.pad(d.getHours())}${S.pad(d.getMinutes())}.${ext}`;
  }

  /* ---------------- đọc file ---------------- */

  /**
   * @returns {{ok: true, tasks, settings, exportedAt, dropped, schemaVersion} | {ok: false, error}}
   */
  function parseImport(text) {
    if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'File trống.' };
    if (text.length > MAX_FILE_BYTES) return { ok: false, error: 'File quá lớn (tối đa 10 MB).' };
    let data;
    try { data = JSON.parse(text.replace(/^﻿/, '')); } catch (_) {
      return { ok: false, error: 'File không phải JSON hợp lệ. Hãy chọn file .json được xuất từ MeowTask (file .csv chỉ để xem, không khôi phục được).' };
    }
    let rawTasks, settings = {}, version = 1, exportedAt = null, rawFinance = [], rawInfo = [];
    if (Array.isArray(data)) {
      rawTasks = data; // danh sách công việc thuần
    } else if (data && typeof data === 'object' && data.app === APP && Array.isArray(data.tasks)) {
      if (Number.isInteger(data.format) && data.format > FORMAT) return { ok: false, error: 'File được tạo từ phiên bản MeowTask mới hơn. Hãy cập nhật MeowTask rồi thử lại.' };
      rawTasks = data.tasks;
      settings = data.settings;
      rawFinance = Array.isArray(data.finance) ? data.finance : [];
      rawInfo = Array.isArray(data.info) ? data.info : [];
      version = Number.isInteger(data.schemaVersion) ? data.schemaVersion : 1;
      exportedAt = typeof data.exportedAt === 'string' && !Number.isNaN(Date.parse(data.exportedAt)) ? Date.parse(data.exportedAt) : null;
    } else {
      return { ok: false, error: 'Đây không phải file sao lưu của MeowTask.' };
    }
    if (version > S.SCHEMA_VERSION) return { ok: false, error: 'File được tạo từ phiên bản MeowTask mới hơn. Hãy cập nhật MeowTask rồi thử lại.' };

    // nâng cấp dữ liệu cũ bằng chính hàm migrate (vd. file v1 => bật nhắc mặc định)
    const m = S.migrate({ [KEYS.META]: { schemaVersion: version }, [KEYS.TASKS]: rawTasks, [KEYS.SETTINGS]: {}, [KEYS.UI]: {} });
    const tasks = m.data[KEYS.TASKS] || rawTasks.map(S.sanitizeStoredTask).filter(Boolean);
    const finance = F() ? F().sanitizeList(rawFinance) : [];
    const info = I() ? I().sanitizeList(rawInfo) : [];
    return {
      ok: true,
      tasks,
      finance,
      info,
      settings: pickSettings(settings),
      exportedAt,
      schemaVersion: version,
      dropped: rawTasks.length - tasks.length + (rawFinance.length - finance.length) + (rawInfo.length - info.length)
    };
  }

  /* ---------------- gộp ---------------- */

  /** Gộp `incoming` vào `current`: mục mới được thêm, mục trùng id giữ bản cập nhật mới hơn. */
  function mergeTasks(current, incoming) {
    const out = current.slice();
    const idx = new Map(out.map((t, i) => [t.id, i]));
    const stats = { added: 0, updated: 0, unchanged: 0 };
    incoming.forEach((t) => {
      if (!idx.has(t.id)) {
        idx.set(t.id, out.length);
        out.push(t);
        stats.added++;
      } else {
        const i = idx.get(t.id);
        if ((t.updatedAt || 0) > (out[i].updatedAt || 0)) { out[i] = t; stats.updated++; } else stats.unchanged++;
      }
    });
    return { tasks: out, stats };
  }

  /** Xem trước kết quả trước khi người dùng bấm khôi phục. */
  function previewImport(current, incoming, currentFin = [], incomingFin = [], currentInfo = [], incomingInfo = []) {
    const merge = mergeTasks(current, incoming).stats;
    const im = I() ? I().mergeItems(currentInfo, incomingInfo).stats : { added: 0, updated: 0, unchanged: 0 };
    const fm = F() ? F().mergeEntries(currentFin, incomingFin).stats : { added: 0, updated: 0, unchanged: 0 };
    return {
      finance: incomingFin.length,
      financeMerge: fm,
      financeReplaceRemoves: currentFin.filter((e) => !incomingFin.some((x) => x.id === e.id)).length,
      info: incomingInfo.length,
      infoMerge: im,
      total: incoming.length,
      events: incoming.filter((t) => t.kind === 'event').length,
      recurring: incoming.filter(S.isRecurring).length,
      pending: incoming.filter((t) => t.status === S.STATUS.PENDING).length,
      merge,
      replaceRemoves: current.filter((t) => !incoming.some((x) => x.id === t.id)).length
    };
  }

  /* ---------------- CSV ---------------- */

  function csvCell(v) {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // chống chèn công thức khi mở bằng Excel
    return /[",\n\r;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function toCSV(tasks) {
    const head = ['Loại', 'Tiêu đề', 'Ngày', 'Giờ', 'Địa điểm / Khách', 'Ưu tiên', 'Trạng thái', 'Lặp lại', 'Nhắc', 'Hoàn thành lúc', 'Ghi chú'];
    const fmtDate = (k) => (k ? k.split('-').reverse().join('/') : '');
    const rows = tasks
      .slice()
      .sort((a, b) => (a.deadlineDate || '9999').localeCompare(b.deadlineDate || '9999') || (a.deadlineTime || '').localeCompare(b.deadlineTime || ''))
      .map((t) => [
        S.KIND_LABEL[t.kind] || '',
        t.title,
        fmtDate(t.deadlineDate),
        t.deadlineTime || '',
        t.location || '',
        S.PRIORITY_LABEL[t.priority] || '',
        S.STATUS_LABEL[t.status] || '',
        S.isRecurring(t) ? S.repeatLabel(t.repeat, t.repeatAnchor) : '',
        t.deadlineTime ? S.remindLabel(t.remindBefore) : '',
        t.completedAt ? S.formatDateTime(t.completedAt) : '',
        t.notes || ''
      ]);
    // BOM để Excel nhận đúng tiếng Việt (UTF-8)
    return '﻿' + [head].concat(rows).map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }

  /* ---------------- bản sao tự động ---------------- */

  function normalizeSnapshots(list) {
    return (Array.isArray(list) ? list : [])
      .filter((s) => s && Number.isFinite(s.at) && Array.isArray(s.tasks))
      .map((s) => (typeof s.id === "string" ? s : { ...s, id: "at-" + s.at }));
  }

  function addSnapshot(list, tasks, reason, now = Date.now(), finance = [], info = []) {
    const all = normalizeSnapshots(list).concat({ id: S.genId(), at: now, reason, count: tasks.length, tasks, finance, info });
    const daily = all.filter((s) => s.reason === 'daily').sort((a, b) => b.at - a.at).slice(0, MAX_DAILY);
    const other = all.filter((s) => s.reason !== 'daily').sort((a, b) => b.at - a.at).slice(0, MAX_OTHER);
    return daily.concat(other).sort((a, b) => b.at - a.at);
  }

  function needsDailySnapshot(list, tasks, now = Date.now(), financeCount = 0, infoCount = 0) {
    if (!tasks.length && !financeCount && !infoCount) return false;
    const today = S.dateKey(new Date(now));
    return !normalizeSnapshots(list).some((s) => s.reason === 'daily' && S.dateKey(new Date(s.at)) === today);
  }

  /** Tóm tắt (không kèm dữ liệu) để hiển thị danh sách. */
  function describeSnapshots(list) {
    return normalizeSnapshots(list).map((s) => ({ id: s.id, at: s.at, reason: s.reason, reasonLabel: REASON_LABEL[s.reason] || s.reason, count: s.tasks.length, finance: Array.isArray(s.finance) ? s.finance.length : 0, info: Array.isArray(s.info) ? s.info.length : 0 }));
  }

  function exportOverdue(settings, taskCount, now = Date.now()) {
    if (!taskCount) return false;
    const last = settings && Number.isFinite(settings.lastExportAt) ? settings.lastExportAt : null;
    return last === null || now - last > EXPORT_REMIND_DAYS * 86400000;
  }

  /* ---------------- chạy trong service worker ---------------- */

  const area = () => root.chrome.storage.local;

  async function readSnapshots() {
    const d = await area().get(BACKUP_KEY);
    return normalizeSnapshots(d[BACKUP_KEY]);
  }

  async function saveSnapshot(tasks, reason, finance = [], info = []) {
    const list = addSnapshot(await readSnapshots(), tasks, reason, Date.now(), finance, info);
    await area().set({ [BACKUP_KEY]: list });
  }

  /** Đi qua hàng đợi ghi của repo để không chen giữa các lệnh ghi khác. */
  function ensureDailySnapshot(repo, now = Date.now()) {
    return repo.transaction(async (tasks) => {
      const fin = F() ? await F().repo.readAll() : [];
      const info = I() ? await I().repo.readAll() : [];
      if (needsDailySnapshot(await readSnapshots(), tasks, now, fin.length, info.length)) await saveSnapshot(tasks, 'daily', fin, info);
      return { ok: true, tasks: null };
    });
  }

  function importIntoRepo(repo, payload) {
    const mode = payload && payload.mode === 'replace' ? 'replace' : 'merge';
    const incoming = (Array.isArray(payload && payload.tasks) ? payload.tasks : []).map(S.sanitizeStoredTask).filter(Boolean);
    const incomingFin = F() ? F().sanitizeList(payload && payload.finance) : [];
    const incomingInfo = I() ? I().sanitizeList(payload && payload.info) : [];
    return repo.transaction(async (tasks) => {
      if (!incoming.length && !incomingFin.length && !incomingInfo.length && mode === 'merge') return { ok: false, error: 'File không có dữ liệu nào để khôi phục.' };
      const curFin = F() ? await F().repo.readAll() : [];
      const curInfo = I() ? await I().repo.readAll() : [];
      if (tasks.length || curFin.length || curInfo.length) await saveSnapshot(tasks, 'before-import', curFin, curInfo);
      let infoStats = null;
      if (I()) {
        await I().repo.applyInQueue((cur) => {
          if (mode === 'replace') { infoStats = { added: incomingInfo.length, removed: cur.length }; return { ok: true, items: incomingInfo }; }
          const r = I().mergeItems(cur, incomingInfo);
          infoStats = r.stats;
          return { ok: true, items: r.stats.added || r.stats.updated ? r.items : null };
        });
      }
      let finStats = null;
      if (F()) {
        await F().repo.applyInQueue((cur) => {
          if (mode === 'replace') { finStats = { added: incomingFin.length, removed: cur.length }; return { ok: true, entries: incomingFin }; }
          const r = F().mergeEntries(cur, incomingFin);
          finStats = r.stats;
          return { ok: true, entries: r.stats.added || r.stats.updated ? r.entries : null };
        });
      }
      if (mode === 'replace') {
        const settings = pickSettings(payload.settings);
        if (Object.keys(settings).length) {
          const cur = (await area().get(KEYS.SETTINGS))[KEYS.SETTINGS] || {};
          await area().set({ [KEYS.SETTINGS]: { ...S.DEFAULT_SETTINGS, ...cur, ...settings } });
        }
        return { ok: true, mode, stats: { added: incoming.length, removed: tasks.length }, finStats, infoStats, tasks: incoming };
      }
      const r = mergeTasks(tasks, incoming);
      return { ok: true, mode, stats: r.stats, finStats, infoStats, tasks: r.stats.added || r.stats.updated ? r.tasks : null };
    });
  }

  function restoreSnapshot(repo, id) {
    return repo.transaction(async (tasks) => {
      const snap = (await readSnapshots()).find((s) => s.id === id);
      if (!snap) return { ok: false, error: 'Không tìm thấy bản sao lưu này (có thể đã được thay bằng bản mới hơn).' };
      const restored = snap.tasks.map(S.sanitizeStoredTask).filter(Boolean);
      const curFin = F() ? await F().repo.readAll() : [];
      const curInfo = I() ? await I().repo.readAll() : [];
      if (tasks.length || curFin.length || curInfo.length) await saveSnapshot(tasks, 'before-restore', curFin, curInfo);
      // bản sao cũ (trước v1.7) không có trường info => giữ nguyên thông tin hiện tại
      if (I() && Array.isArray(snap.info)) {
        const info = I().sanitizeList(snap.info);
        await I().repo.applyInQueue(() => ({ ok: true, items: info }));
      }
      // bản sao cũ (trước khi có Tài chính) không có trường finance => giữ nguyên thu chi hiện tại
      if (F() && Array.isArray(snap.finance)) {
        const fin = F().sanitizeList(snap.finance);
        await F().repo.applyInQueue(() => ({ ok: true, entries: fin }));
      }
      return { ok: true, count: restored.length, tasks: restored };
    });
  }

  const api = {
    APP, FORMAT, BACKUP_KEY, MAX_FILE_BYTES, EXPORT_REMIND_DAYS, REASON_LABEL,
    buildExport, fileName, parseImport, mergeTasks, previewImport, toCSV,
    addSnapshot, needsDailySnapshot, describeSnapshots, exportOverdue, pickSettings,
    readSnapshots, ensureDailySnapshot, importIntoRepo, restoreSnapshot
  };
  root.MeowTask.backup = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
