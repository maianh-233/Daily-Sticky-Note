/*
 * MeowTask – "Thông tin" hay dùng: số điện thoại công ty, email, mã nhân viên, mẫu tin nhắn chào khách…
 * Lưu một lần, bấm một cái là chép vào clipboard để dán đi chỗ khác.
 *
 * Mục thông tin (lưu ở chrome.storage.local, khóa `meow_info`):
 *   { id, label: tên gọi (≤ 60 ký tự), value: nội dung (≤ 2000 ký tự, nhiều dòng được), createdAt, updatedAt }
 *
 * Chỉ lưu trong máy này (không đồng bộ lên tài khoản). Ghi dữ liệu đi qua CÙNG hàng đợi với công việc
 * (MeowTask.repo.enqueue) nên an toàn khi nhiều tab thao tác. Phần logic là hàm thuần – unit test được.
 */
(function (root) {
  'use strict';
  const S = root.MeowTask.schema;

  const KEY = 'meow_info';
  const LABEL_MAX = 60;
  const VALUE_MAX = 2000;
  const MAX_ITEMS = 200;

  /** Gợi ý tên cho người mới (bấm để điền nhanh vào ô "Tên gọi"). */
  const PRESETS = Object.freeze([
    'SĐT công ty', 'Email công ty', 'Mã nhân viên', 'Zalo công việc',
    'Mẫu tin nhắn chào khách', 'Số tài khoản', 'Địa chỉ công ty'
  ]);

  const cleanLabel = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
  /** Giữ xuống dòng (cho mẫu tin nhắn), bỏ khoảng trắng thừa ở cuối mỗi dòng và dòng trống ở đầu / cuối. */
  const cleanValue = (s) => (typeof s === 'string'
    ? s.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/[ \t]+$/, '')).join('\n').replace(/^\n+|\n+$/g, '')
    : '');

  /* ---------------- kiểm tra & tạo ---------------- */

  function validateItem(input) {
    const src = input || {};
    const errors = {};
    const label = cleanLabel(src.label);
    const value = cleanValue(src.value);
    if (!label) errors.label = 'Đặt tên cho thông tin, ví dụ "SĐT công ty".';
    else if (label.length > LABEL_MAX) errors.label = `Tên gọi tối đa ${LABEL_MAX} ký tự.`;
    if (!value.trim()) errors.value = 'Nhập nội dung cần lưu.';
    else if (value.length > VALUE_MAX) errors.value = `Nội dung tối đa ${VALUE_MAX} ký tự.`;
    if (Object.keys(errors).length) return { ok: false, errors };
    return { ok: true, value: { label, value } };
  }

  function createItem(input, now = Date.now()) {
    const v = validateItem(input);
    if (!v.ok) return v;
    return { ok: true, item: { id: S.genId(), ...v.value, createdAt: now, updatedAt: now } };
  }

  function updateItem(item, input, now = Date.now()) {
    const v = validateItem({ ...item, ...(input || {}) });
    if (!v.ok) return v;
    const changed = item.label !== v.value.label || item.value !== v.value.value;
    return { ok: true, changed, item: changed ? { ...item, ...v.value, updatedAt: now } : item };
  }

  /** Chuẩn hoá dữ liệu đọc từ storage / file. Trả null nếu hỏng không cứu được. */
  function sanitizeItem(e) {
    if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !e.id) return null;
    const v = validateItem(e);
    if (!v.ok) return null;
    const createdAt = Number.isFinite(e.createdAt) ? e.createdAt : Date.now();
    return { id: e.id, ...v.value, createdAt, updatedAt: Number.isFinite(e.updatedAt) ? e.updatedAt : createdAt };
  }

  function sanitizeList(list) {
    const seen = new Set();
    const out = [];
    (Array.isArray(list) ? list : []).forEach((e) => {
      const s = sanitizeItem(e);
      if (s && !seen.has(s.id)) { seen.add(s.id); out.push(s); }
    });
    return out;
  }

  /** Gộp theo id: mục mới được thêm, mục trùng giữ bản cập nhật mới hơn (dùng khi khôi phục file). */
  function mergeItems(current, incoming) {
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
    return { items: out, stats };
  }

  /* ---------------- hiển thị ---------------- */

  /** Bỏ dấu tiếng Việt + chữ thường để tìm "sdt" ra "SĐT". */
  const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();

  /** Lọc theo từ khóa (không phân biệt dấu, hoa thường), tìm cả trong tên lẫn nội dung. Giữ thứ tự thêm vào. */
  function filterItems(items, query) {
    const q = fold(query).trim();
    const list = items.slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    if (!q) return list;
    const words = q.split(/\s+/);
    return list.filter((e) => {
      const hay = fold(e.label + '\n' + e.value);
      return words.every((w) => hay.includes(w));
    });
  }

  /* ---------------- repo (service worker) ---------------- */

  const area = () => root.chrome.storage.local;

  async function readAll() {
    const d = await area().get(KEY);
    return sanitizeList(d[KEY]);
  }

  /** Đọc → fn → ghi, KHÔNG tự xếp hàng (chỉ gọi khi đang trong hàng đợi ghi chung). fn(items) => {ok, items?} */
  async function applyInQueue(fn) {
    const cur = await readAll();
    const res = await fn(cur);
    if (res && res.ok && res.items) await area().set({ [KEY]: res.items });
    return res;
  }

  function transaction(fn) {
    return root.MeowTask.repo.enqueue(() => applyInQueue(fn));
  }

  const NOT_FOUND = 'Không tìm thấy mục này (có thể đã bị xóa).';

  const repo = {
    readAll,
    transaction,
    applyInQueue,
    create(input) {
      return transaction((list) => {
        if (list.length >= MAX_ITEMS) return { ok: false, error: `Đã đủ ${MAX_ITEMS} mục, hãy xóa bớt mục không dùng nữa.` };
        const r = createItem(input);
        if (!r.ok) return r;
        return { ok: true, item: r.item, items: list.concat(r.item) };
      });
    },
    update(id, input) {
      return transaction((list) => {
        const i = list.findIndex((e) => e.id === id);
        if (i < 0) return { ok: false, error: NOT_FOUND };
        const r = updateItem(list[i], input);
        if (!r.ok) return r;
        const next = list.slice(); next[i] = r.item;
        return { ok: true, item: r.item, items: r.changed ? next : null };
      });
    },
    remove(id) {
      return transaction((list) => {
        const next = list.filter((e) => e.id !== id);
        if (next.length === list.length) return { ok: false, error: NOT_FOUND };
        return { ok: true, id, items: next };
      });
    }
  };

  async function handleCommand(msg) {
    const p = msg.payload || {};
    switch (msg.type) {
      case 'info:create': return repo.create(p.data);
      case 'info:update': return repo.update(p.id, p.data);
      case 'info:delete': return repo.remove(p.id);
      default: return { ok: false, error: 'Lệnh không được hỗ trợ: ' + msg.type };
    }
  }

  const api = {
    KEY, LABEL_MAX, VALUE_MAX, MAX_ITEMS, PRESETS,
    validateItem, createItem, updateItem, sanitizeItem, sanitizeList, mergeItems, filterItems, fold,
    repo, handleCommand
  };
  root.MeowTask.info = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
