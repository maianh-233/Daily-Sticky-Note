/*
 * MeowTask – quản lý tài chính cá nhân: ghi các khoản thu / chi.
 *
 * Khoản giao dịch (lưu ở chrome.storage.local, khóa `meow_finance`):
 *   { id, type: 'expense'|'income', amount: số nguyên VNĐ > 0, category, note, date: 'YYYY-MM-DD',
 *     createdAt, updatedAt }
 *
 * Ghi dữ liệu đi qua CÙNG hàng đợi với công việc (MeowTask.repo.enqueue) nên an toàn khi nhiều tab
 * thao tác, và dùng chung bảng dấu xóa `meow_tombs` (id là UUID nên không trùng với công việc).
 * Phần logic là hàm thuần – unit test được.
 */
(function (root) {
  'use strict';
  const S = root.MeowTask.schema;

  const KEY = 'meow_finance';
  const TYPES = Object.freeze(['expense', 'income']);
  const TYPE_LABEL = Object.freeze({ expense: 'Khoản chi', income: 'Khoản thu' });
  const MAX_AMOUNT = 1e12;   // 1 000 tỷ – chặn lỗi gõ nhầm
  const NOTE_MAX = 200;

  /** Danh mục: id cố định (lưu trong dữ liệu), nhãn & màu để hiển thị. */
  const CATEGORIES = Object.freeze({
    expense: Object.freeze([
      { id: 'food', label: 'Ăn uống', color: '#e8a15c' },
      { id: 'transport', label: 'Đi lại', color: '#6fa3c7' },
      { id: 'home', label: 'Nhà & hóa đơn', color: '#a58bc4' },
      { id: 'shopping', label: 'Mua sắm', color: '#e27a9b' },
      { id: 'health', label: 'Sức khỏe', color: '#6fb39a' },
      { id: 'study', label: 'Học tập', color: '#5f8fd6' },
      { id: 'fun', label: 'Giải trí', color: '#ebbd55' },
      { id: 'family', label: 'Gia đình & quà', color: '#d98a7a' },
      { id: 'other', label: 'Khác', color: '#a8978a' }
    ]),
    income: Object.freeze([
      { id: 'salary', label: 'Lương', color: '#6e9868' },
      { id: 'bonus', label: 'Thưởng', color: '#92c08a' },
      { id: 'business', label: 'Kinh doanh', color: '#5d9b8f' },
      { id: 'gift', label: 'Được cho / tặng', color: '#b5c66a' },
      { id: 'other_in', label: 'Khác', color: '#a8978a' }
    ])
  });

  function categoryOf(type, id) {
    const list = CATEGORIES[type] || CATEGORIES.expense;
    return list.find((c) => c.id === id) || list[list.length - 1];
  }

  /* ---------------- tiền ---------------- */

  /**
   * Hiểu số tiền người Việt hay gõ: "50000", "50.000", "50,000", "50k", "1tr", "1.5tr", "1,5 triệu", "2 tỷ", "200 nghìn".
   * @returns {number|null} số nguyên VNĐ, hoặc null nếu không hiểu
   */
  function parseAmount(input) {
    if (typeof input === 'number') return Number.isFinite(input) && input > 0 ? Math.round(input) : null;
    if (typeof input !== 'string') return null;
    let s = input.toLowerCase().normalize('NFC').replace(/\s+/g, '').replace(/(vnđ|vnd|đồng|đ)$/u, '');
    if (!s) return null;
    // "1tr5" = 1,5 triệu; "2k5" = 2 500
    const mid = s.match(/^(\d+)(k|tr|m|t[yỷ])(\d{1,3})$/u);
    if (mid) s = `${mid[1]},${mid[3]}${mid[2]}`;
    let mult = 1;
    const unit = s.match(/(k|ngàn|ngh[iì]n|tr|tri[eệ]u|m|t[yỷ]|b)$/u);
    if (unit) {
      const u = unit[1];
      mult = /^(k|ngàn|ngh)/u.test(u) ? 1e3 : /^(tr|m)/u.test(u) ? 1e6 : 1e9;
      s = s.slice(0, -u.length);
    }
    if (!/^\d[\d.,]*$/.test(s)) return null;
    let n;
    if (mult > 1) {
      // có đơn vị: dấu . hoặc , là phần thập phân ("1,5tr" = 1 500 000)
      if ((s.match(/[.,]/g) || []).length > 1) return null;
      n = Number(s.replace(',', '.'));
    } else if (/^\d{1,3}([.,]\d{3})+$/.test(s)) {
      n = Number(s.replace(/[.,]/g, '')); // phân cách hàng nghìn
    } else if (/^\d+$/.test(s)) {
      n = Number(s);
    } else {
      return null;
    }
    const v = Math.round(n * mult);
    return Number.isFinite(v) && v > 0 ? v : null;
  }

  /** 1500000 => "1.500.000 đ" */
  function formatMoney(n, withUnit = true) {
    const v = Math.round(Number(n) || 0);
    const s = Math.abs(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (v < 0 ? '−' : '') + s + (withUnit ? ' đ' : '');
  }

  /** Dạng gọn cho chỗ hẹp: 1.250.000 => "1,25tr", 45.000 => "45k". */
  function formatShort(n) {
    const v = Math.abs(Math.round(Number(n) || 0));
    const sign = n < 0 ? '−' : '';
    const fmt = (x) => String(Math.round(x * 100) / 100).replace('.', ',');
    if (v >= 1e9) return sign + fmt(v / 1e9) + ' tỷ';
    if (v >= 1e6) return sign + fmt(v / 1e6) + 'tr';
    if (v >= 1e3) return sign + fmt(v / 1e3) + 'k';
    return sign + v + 'đ';
  }

  /* ---------------- kiểm tra & tạo ---------------- */

  function validateEntry(input) {
    const src = input || {};
    const errors = {};
    const type = TYPES.includes(src.type) ? src.type : 'expense';
    const amount = parseAmount(src.amount);
    if (amount === null) errors.amount = 'Nhập số tiền, ví dụ 50000, 50k hoặc 1,5tr.';
    else if (amount > MAX_AMOUNT) errors.amount = 'Số tiền quá lớn.';
    const category = categoryOf(type, src.category).id;
    const note = typeof src.note === 'string' ? src.note.replace(/\s+/g, ' ').trim() : '';
    if (note.length > NOTE_MAX) errors.note = `Ghi chú tối đa ${NOTE_MAX} ký tự.`;
    const date = src.date ? String(src.date) : '';
    if (!S.isValidDateStr(date)) errors.date = 'Ngày không hợp lệ.';
    if (Object.keys(errors).length) return { ok: false, errors };
    return { ok: true, value: { type, amount, category, note, date } };
  }

  function createEntry(input, now = Date.now()) {
    const v = validateEntry(input);
    if (!v.ok) return v;
    return { ok: true, entry: { id: S.genId(), ...v.value, createdAt: now, updatedAt: now } };
  }

  function updateEntry(entry, input, now = Date.now()) {
    const v = validateEntry({ ...entry, ...(input || {}) });
    if (!v.ok) return v;
    const changed = ['type', 'amount', 'category', 'note', 'date'].some((k) => entry[k] !== v.value[k]);
    return { ok: true, changed, entry: changed ? { ...entry, ...v.value, updatedAt: now } : entry };
  }

  /** Chuẩn hoá dữ liệu đọc từ storage / file / máy khác. Trả null nếu hỏng không cứu được. */
  function sanitizeEntry(e) {
    if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !e.id) return null;
    const v = validateEntry(e);
    if (!v.ok) return null;
    const now = Date.now();
    const createdAt = Number.isFinite(e.createdAt) ? e.createdAt : now;
    return { id: e.id, ...v.value, createdAt, updatedAt: Number.isFinite(e.updatedAt) ? e.updatedAt : createdAt };
  }

  function sanitizeList(list) {
    const seen = new Set();
    const out = [];
    (Array.isArray(list) ? list : []).forEach((e) => {
      const s = sanitizeEntry(e);
      if (s && !seen.has(s.id)) { seen.add(s.id); out.push(s); }
    });
    return out;
  }

  /** Gộp theo id: mục mới được thêm, mục trùng giữ bản cập nhật mới hơn (dùng cho khôi phục & đồng bộ). */
  function mergeEntries(current, incoming) {
    const out = current.slice();
    const idx = new Map(out.map((e, i) => [e.id, i]));
    const stats = { added: 0, updated: 0, unchanged: 0 };
    sanitizeList(incoming).forEach((e) => {
      if (!idx.has(e.id)) { idx.set(e.id, out.length); out.push(e); stats.added++; }
      else {
        const i = idx.get(e.id);
        if ((e.updatedAt || 0) > (out[i].updatedAt || 0)) { out[i] = e; stats.updated++; } else stats.unchanged++;
      }
    });
    return { entries: out, stats };
  }

  /**
   * Gộp khi đồng bộ giữa các máy: bản updatedAt mới hơn thắng; dấu xóa thắng nếu deletedAt >= updatedAt;
   * mục chỉ có ở một bên được giữ. `tombs` là bảng dấu xóa đã gộp của hai máy (được sửa trực tiếp:
   * dấu xóa bị "vượt" bởi bản sửa mới hơn sẽ bị bỏ).
   * @returns {{entries, changed: boolean}}
   */
  function mergeSyncEntries(local, tombs, remote) {
    const byId = new Map(local.map((e) => [e.id, e]));
    const order = local.map((e) => e.id);
    let changed = false;
    sanitizeList(remote).forEach((r) => {
      const l = byId.get(r.id);
      if (!l) { byId.set(r.id, r); order.push(r.id); changed = true; }
      else if ((r.updatedAt || 0) > (l.updatedAt || 0)) { byId.set(r.id, r); changed = true; }
    });
    const entries = [];
    order.forEach((id) => {
      const e = byId.get(id);
      if (tombs[id] !== undefined) {
        if (tombs[id] >= (e.updatedAt || 0)) { if (local.some((x) => x.id === id)) changed = true; return; }
        delete tombs[id];
      }
      entries.push(e);
    });
    // mục chỉ có ở máy kia rồi bị xóa ngay: không tính là thay đổi
    if (changed && entries.length === local.length && entries.every((e, i) => e === local[i])) changed = false;
    return { entries, changed };
  }

  /* ---------------- thống kê ---------------- */

  const monthOf = (dateKey) => dateKey.slice(0, 7); // 'YYYY-MM'
  const monthKey = (d) => `${d.getFullYear()}-${S.pad(d.getMonth() + 1)}`;

  function shiftMonth(mk, n) {
    const [y, m] = mk.split('-').map(Number);
    return monthKey(new Date(y, m - 1 + n, 1));
  }

  function monthLabel(mk) {
    const [y, m] = mk.split('-').map(Number);
    return `Tháng ${m}/${y}`;
  }

  /** Mới nhất trước: theo ngày, rồi theo lúc tạo. */
  const compareEntries = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.createdAt || 0) - (a.createdAt || 0));

  function entriesInMonth(entries, mk) {
    return entries.filter((e) => monthOf(e.date) === mk).sort(compareEntries);
  }

  /**
   * Tổng kết một tháng.
   * @returns {{income, expense, balance, count, byCategory: {expense: Array, income: Array}}}
   *   byCategory.*: [{id, label, color, total, count, percent}] – lớn nhất trước
   */
  function summarizeMonth(entries, mk) {
    const list = entriesInMonth(entries, mk);
    const sum = { income: 0, expense: 0 };
    const cats = { expense: new Map(), income: new Map() };
    list.forEach((e) => {
      sum[e.type] += e.amount;
      const m = cats[e.type];
      const cur = m.get(e.category) || { total: 0, count: 0 };
      m.set(e.category, { total: cur.total + e.amount, count: cur.count + 1 });
    });
    const toArr = (type) => [...cats[type]]
      .map(([id, v]) => {
        const c = categoryOf(type, id);
        return { id: c.id, label: c.label, color: c.color, total: v.total, count: v.count, percent: sum[type] ? Math.round((v.total / sum[type]) * 100) : 0 };
      })
      .sort((a, b) => b.total - a.total);
    return {
      income: sum.income,
      expense: sum.expense,
      balance: sum.income - sum.expense,
      count: list.length,
      byCategory: { expense: toArr('expense'), income: toArr('income') }
    };
  }

  /** Nhóm theo ngày (mới nhất trước) kèm tổng thu / chi trong ngày. */
  function groupByDate(list) {
    const map = new Map();
    list.slice().sort(compareEntries).forEach((e) => {
      if (!map.has(e.date)) map.set(e.date, { date: e.date, items: [], income: 0, expense: 0 });
      const g = map.get(e.date);
      g.items.push(e);
      g[e.type] += e.amount;
    });
    return [...map.values()];
  }

  /* ---------------- CSV (xem bằng Excel) ---------------- */

  function toCSV(entries) {
    const cell = (v) => {
      let s = v === null || v === undefined ? '' : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return /[",\n\r;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const head = ['Ngày', 'Loại', 'Danh mục', 'Số tiền (VNĐ)', 'Ghi chú'];
    const rows = entries.slice().sort(compareEntries).reverse().map((e) => [
      e.date.split('-').reverse().join('/'),
      e.type === 'income' ? 'Thu' : 'Chi',
      categoryOf(e.type, e.category).label,
      e.type === 'income' ? e.amount : -e.amount,
      e.note
    ]);
    return '﻿' + [head].concat(rows).map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
  }

  /* ---------------- repo (service worker) ---------------- */

  const area = () => root.chrome.storage.local;

  async function readAll() {
    const d = await area().get(KEY);
    return sanitizeList(d[KEY]);
  }

  /** Ghi dấu xóa cho các mục biến mất (để đồng bộ biết mà xóa ở máy khác). */
  async function trackTombs(before, after, now) {
    const tombs = { ...((await area().get(S.KEYS.TOMBS))[S.KEYS.TOMBS] || {}) };
    const keep = new Set(after.map((e) => e.id));
    let changed = false;
    before.forEach((e) => { if (!keep.has(e.id)) { tombs[e.id] = now; changed = true; } });
    // mục "sống lại" (khôi phục bản cũ): bỏ dấu xóa và đánh dấu vừa cập nhật để máy khác không xóa lại
    const revived = after.map((e) => {
      if (!(e.id in tombs)) return e;
      delete tombs[e.id];
      changed = true;
      return { ...e, updatedAt: Math.max(now, (e.updatedAt || 0) + 1) };
    });
    if (changed) await area().set({ [S.KEYS.TOMBS]: tombs });
    return revived;
  }

  /**
   * Đọc → fn → ghi, KHÔNG tự xếp hàng: chỉ gọi khi đang ở trong hàng đợi ghi chung
   * (vd. bên trong repo.transaction của sao lưu / đồng bộ). fn(entries) => {ok, entries?, skipTombs?}
   */
  async function applyInQueue(fn) {
    const cur = await readAll();
    const res = await fn(cur);
    if (!res || !res.ok) return res;
    if (res.entries) {
      const next = res.skipTombs ? res.entries : await trackTombs(cur, res.entries, Date.now());
      await area().set({ [KEY]: next });
    }
    return res;
  }

  /** Như applyInQueue nhưng tự xếp vào hàng đợi ghi chung. */
  function transaction(fn) {
    return root.MeowTask.repo.enqueue(() => applyInQueue(fn));
  }

  const repo = {
    readAll,
    transaction,
    applyInQueue,
    create(input) {
      return transaction((list) => {
        const r = createEntry(input);
        if (!r.ok) return r;
        return { ok: true, entry: r.entry, entries: list.concat(r.entry) };
      });
    },
    update(id, input) {
      return transaction((list) => {
        const i = list.findIndex((e) => e.id === id);
        if (i < 0) return { ok: false, error: 'Không tìm thấy khoản này (có thể đã bị xóa).' };
        const r = updateEntry(list[i], input);
        if (!r.ok) return r;
        const next = list.slice(); next[i] = r.entry;
        return { ok: true, entry: r.entry, entries: r.changed ? next : null };
      });
    },
    remove(id) {
      return transaction((list) => {
        const next = list.filter((e) => e.id !== id);
        if (next.length === list.length) return { ok: false, error: 'Không tìm thấy khoản này (có thể đã bị xóa).' };
        return { ok: true, id, entries: next };
      });
    }
  };

  async function handleCommand(msg) {
    const p = msg.payload || {};
    switch (msg.type) {
      case 'fin:create': return repo.create(p.data);
      case 'fin:update': return repo.update(p.id, p.data);
      case 'fin:delete': return repo.remove(p.id);
      default: return { ok: false, error: 'Lệnh không được hỗ trợ: ' + msg.type };
    }
  }

  const api = {
    KEY, TYPES, TYPE_LABEL, CATEGORIES, MAX_AMOUNT, NOTE_MAX,
    categoryOf, parseAmount, formatMoney, formatShort,
    validateEntry, createEntry, updateEntry, sanitizeEntry, sanitizeList, mergeEntries, mergeSyncEntries,
    monthOf, monthKey, shiftMonth, monthLabel, compareEntries, entriesInMonth, summarizeMonth, groupByDate, toCSV,
    repo, handleCommand
  };
  root.MeowTask.finance = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
