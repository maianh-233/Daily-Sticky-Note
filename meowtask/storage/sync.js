/*
 * MeowTask – đồng bộ giữa các máy qua chrome.storage.sync (tài khoản Google đăng nhập trong Chrome).
 *
 * Giới hạn của chrome.storage.sync: ~100 KB tổng, 8 KB mỗi mục, 120 lần ghi/phút.
 * => Dữ liệu được: rút gọn (bỏ lịch sử chỉnh sửa) → JSON chuẩn hoá → nén deflate → base64 → chia mảnh < 8 KB.
 *
 * Bố cục trong storage.sync:
 *   mt_meta    { v, rev, hash, n, chars, count, trimmed, device: {id, name}, at }
 *   mt_c0..N   các mảnh base64
 *   mt_devices { [deviceId]: { name, at } }  – để người dùng thấy các máy đang đồng bộ
 *
 * Gộp (mergeSync): mỗi mục lấy bản có updatedAt mới hơn; dấu xóa { id: deletedAt } thắng nếu
 * deletedAt >= updatedAt. Mục chỉ có ở một bên được giữ (không có nghĩa là bị xóa).
 * Lịch sử chỉnh sửa luôn giữ ở máy cục bộ.
 */
(function (root) {
  'use strict';
  const S = root.MeowTask.schema;
  const { KEYS } = S;

  const FORMAT = 1;
  const META = 'mt_meta';
  const DEVICES = 'mt_devices';
  const CHUNK_PREFIX = 'mt_c';
  const CHUNK_CHARS = 7800;            // < 8192 byte/mục (tính cả tên khóa & dấu ngoặc kép)
  const BUDGET_CHARS = 90000;          // chừa chỗ cho meta & danh sách máy trong 102 400 byte
  const TOMB_TTL = 90 * 86400000;      // dấu xóa giữ 90 ngày
  const KEEP_DONE_DAYS = 60;           // khi thiếu chỗ: việc đã xong lâu hơn 60 ngày chỉ giữ ở máy
  const DEVICE_KEY = 'meow_device';
  const STATUS_KEY = 'meow_sync_status';

  /* ---------------- tiện ích thuần ---------------- */

  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(36);
  }

  function compactTask(t) {
    const { history, ...rest } = t; // lịch sử chỉ giữ ở máy cục bộ
    return rest;
  }

  /** JSON chuẩn hoá (sắp xếp theo id) để hai máy cùng dữ liệu cho cùng mã hash. */
  const byIdOrder = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  function canonical(tasks, tombs, finance) {
    const ts = tasks.map(compactTask).sort(byIdOrder);
    const tb = Object.keys(tombs || {}).sort().map((id) => [id, tombs[id]]);
    const out = { v: FORMAT, tasks: ts, tombs: tb };
    // khoản thu / chi: chỉ thêm khi có, để dữ liệu của người chưa dùng Tài chính không đổi mã hash
    if (finance && finance.length) out.fin = finance.slice().sort(byIdOrder);
    return JSON.stringify(out);
  }

  function pruneTombs(tombs, now) {
    const out = {};
    Object.keys(tombs || {}).forEach((id) => {
      const at = tombs[id];
      if (Number.isFinite(at) && now - at < TOMB_TTL) out[id] = at;
    });
    return out;
  }

  /**
   * Gộp dữ liệu máy này với dữ liệu trên tài khoản.
   * @param {object[]} local  – công việc cục bộ (đầy đủ, có lịch sử)
   * @param {object} localTombs
   * @param {{tasks: object[], tombs: object}|null} remote – đã giải mã
   * @returns {{tasks: object[], tombs: object, localChanged: boolean, stats: {added, updated, removed}}}
   */
  function mergeSync(local, localTombs, remote, now = Date.now()) {
    const tombs = { ...(localTombs || {}) };
    const rTombs = (remote && remote.tombs) || {};
    Object.keys(rTombs).forEach((id) => { if (!(tombs[id] >= rTombs[id])) tombs[id] = rTombs[id]; });

    const byId = new Map();
    local.forEach((t) => byId.set(t.id, t));
    const stats = { added: 0, updated: 0, removed: 0 };
    const order = local.map((t) => t.id);

    ((remote && remote.tasks) || []).forEach((raw) => {
      if (!raw || typeof raw.id !== 'string') return;
      const r = S.sanitizeStoredTask(raw);
      if (!r) return;
      const l = byId.get(r.id);
      if (!l) {
        byId.set(r.id, { ...r, history: [] });
        order.push(r.id);
        stats.added++;
      } else if ((r.updatedAt || 0) > (l.updatedAt || 0)) {
        // bản trên tài khoản mới hơn; giữ lịch sử chỉnh sửa của máy này
        byId.set(r.id, { ...r, history: l.history });
        stats.updated++;
      }
    });

    const tasks = [];
    order.forEach((id) => {
      const t = byId.get(id);
      if (!t) return;
      if (tombs[id] !== undefined && tombs[id] >= (t.updatedAt || 0)) {
        if (local.some((x) => x.id === id)) stats.removed++;
        else stats.added--;
        return;
      }
      tasks.push(t);
    });
    // dấu xóa đã bị "vượt" bởi bản sửa mới hơn thì bỏ
    Object.keys(tombs).forEach((id) => { const t = byId.get(id); if (t && (t.updatedAt || 0) > tombs[id]) delete tombs[id]; });

    const pruned = pruneTombs(tombs, now);
    const localChanged = stats.added > 0 || stats.updated > 0 || stats.removed > 0;
    return { tasks, tombs: pruned, localChanged, stats };
  }

  /* ---------------- nén / chia mảnh ---------------- */

  function toB64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromB64(b64) {
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  async function deflate(str) {
    const stream = new Blob([str]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return toB64(new Uint8Array(await new Response(stream).arrayBuffer()));
  }
  async function inflate(b64) {
    const stream = new Blob([fromB64(b64)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).text();
  }

  /**
   * Chọn dữ liệu đưa lên tài khoản sao cho vừa dung lượng:
   *  1) tất cả; 2) bỏ việc đã xong > 60 ngày; 3) bỏ dần việc đã xong cũ nhất.
   * Việc chưa xong và ghi chú KHÔNG bao giờ bị cắt (tránh máy khác ghi đè bản thiếu lên bản đầy đủ);
   * việc đã xong bị bỏ vẫn nằm nguyên ở máy này.
   */
  async function buildRemote(tasks, tombs, now = Date.now(), budget = BUDGET_CHARS, finance = []) {
    const pending = tasks.filter((t) => t.status === S.STATUS.PENDING);
    let done = tasks.filter((t) => t.status !== S.STATUS.PENDING).sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0));
    // khoản thu / chi mới nhất trước – khi thiếu chỗ thì bỏ khoản cũ nhất (vẫn nằm nguyên ở máy này)
    let fin = finance.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    let finTrimmed = 0;
    const attempt = async (list) => {
      const items = list.map(compactTask);
      const json = canonical(items, tombs, fin);
      const b64 = await deflate(json);
      return { items, json, b64 };
    };
    let r = await attempt(pending.concat(done));
    let trimmed = 0;
    if (r.b64.length > budget) {
      const cutoff = now - KEEP_DONE_DAYS * 86400000;
      const recent = done.filter((t) => (t.completedAt || 0) >= cutoff);
      trimmed = done.length - recent.length;
      done = recent;
      r = await attempt(pending.concat(done));
    }
    while (r.b64.length > budget && fin.length > 50) {
      const drop = Math.max(1, Math.ceil(fin.length / 4));
      fin = fin.slice(0, fin.length - drop);
      finTrimmed += drop;
      r = await attempt(pending.concat(done));
    }
    while (r.b64.length > budget && done.length) {
      const drop = Math.max(1, Math.ceil(done.length / 4));
      done = done.slice(0, done.length - drop);
      trimmed += drop;
      r = await attempt(pending.concat(done));
    }
    if (r.b64.length > budget) {
      return { ok: false, error: `Có quá nhiều việc chưa xong (${pending.length}) để đồng bộ trong 100 KB của tài khoản. Hãy hoàn thành hoặc xóa bớt.` };
    }
    const chunks = [];
    for (let i = 0; i < r.b64.length; i += CHUNK_CHARS) chunks.push(r.b64.slice(i, i + CHUNK_CHARS));
    return {
      ok: true,
      hash: fnv1a(r.json),
      chunks,
      chars: r.b64.length,
      count: r.items.length,
      finCount: fin.length,
      trimmed,
      finTrimmed
    };
  }

  /** Giải mã dữ liệu đọc từ storage.sync. */
  async function decodeRemote(all) {
    const meta = all && all[META];
    if (!meta || typeof meta !== 'object') return { ok: true, empty: true };
    if (meta.v > FORMAT) return { ok: false, error: 'Máy khác đang dùng phiên bản MeowTask mới hơn. Hãy cập nhật MeowTask trên máy này.' };
    const parts = [];
    for (let i = 0; i < meta.n; i++) {
      const c = all[CHUNK_PREFIX + i];
      if (typeof c !== 'string') return { ok: false, incomplete: true, meta };
      parts.push(c);
    }
    let json;
    try { json = await inflate(parts.join('')); } catch (_) { return { ok: false, incomplete: true, meta }; }
    if (fnv1a(json) !== meta.hash) return { ok: false, incomplete: true, meta };
    let data;
    try { data = JSON.parse(json); } catch (_) { return { ok: false, incomplete: true, meta }; }
    const tombs = {};
    (data.tombs || []).forEach(([id, at]) => { if (typeof id === 'string' && Number.isFinite(at)) tombs[id] = at; });
    return { ok: true, meta, data: { tasks: Array.isArray(data.tasks) ? data.tasks : [], tombs, fin: Array.isArray(data.fin) ? data.fin : [] } };
  }

  /* ---------------- chạy trong service worker ---------------- */

  const local = () => root.chrome.storage.local;
  const syncArea = () => root.chrome.storage.sync;

  async function getDevice() {
    const d = (await local().get(DEVICE_KEY))[DEVICE_KEY];
    if (d && typeof d.id === 'string') return d;
    const ua = root.navigator && root.navigator.userAgentData;
    const platform = (ua && ua.platform) || 'máy tính';
    const dev = { id: S.genId(), name: `${platform} · ${S.genId().slice(0, 4).toUpperCase()}` };
    await local().set({ [DEVICE_KEY]: dev });
    return dev;
  }

  async function setStatus(patch) {
    const cur = (await local().get(STATUS_KEY))[STATUS_KEY] || {};
    await local().set({ [STATUS_KEY]: { ...cur, ...patch } });
  }

  let failures = 0;

  /**
   * Một vòng đồng bộ: đọc tài khoản → gộp vào máy này → đẩy lại nếu khác.
   * @param repo – MeowTask.repo (để ghi qua hàng đợi duy nhất)
   */
  async function syncOnce(repo, { force = false } = {}) {
    const settings = { ...S.DEFAULT_SETTINGS, ...((await local().get(KEYS.SETTINGS))[KEYS.SETTINGS] || {}) };
    if (!settings.syncEnabled && !force) return { ok: true, skipped: true };
    const device = await getDevice();
    const now = Date.now();

    const remoteAll = await syncArea().get(null);
    const remote = await decodeRemote(remoteAll);
    if (!remote.ok && !remote.incomplete) { await setStatus({ lastError: remote.error, lastTryAt: now }); return remote; }
    if (remote.incomplete) {
      failures++;
      // dữ liệu từ máy khác đang về dở: đợi, không ghi đè (sau 3 lần vẫn lỗi thì gộp phần của máy này lên)
      if (failures < 3) {
        await setStatus({ lastError: 'Đang chờ dữ liệu từ máy khác về đầy đủ…', lastTryAt: now });
        return { ok: false, waiting: true };
      }
    } else failures = 0;
    const remoteData = remote.ok && !remote.empty ? remote.data : null;

    // 1) gộp vào máy này (qua hàng đợi ghi để không chen với thao tác của người dùng)
    let merged;
    let finance = [];
    const F = root.MeowTask.finance;
    await repo.transaction(async (tasks) => {
      const tombs = (await local().get(KEYS.TOMBS))[KEYS.TOMBS] || {};
      merged = mergeSync(tasks, tombs, remoteData, now);
      if (F) {
        // khoản thu / chi dùng chung bảng dấu xóa (merged.tombs đã gộp của hai máy)
        await F.repo.applyInQueue((cur) => {
          const fm = F.mergeSyncEntries(cur, merged.tombs, (remoteData && remoteData.fin) || []);
          finance = fm.entries;
          return { ok: true, skipTombs: true, entries: fm.changed ? fm.entries : null };
        });
      }
      // chỉ ghi khi đổi – tránh vòng lặp (ghi => onChanged => đồng bộ lại)
      if (JSON.stringify(merged.tombs) !== JSON.stringify(tombs)) await local().set({ [KEYS.TOMBS]: merged.tombs });
      return { ok: true, skipTombs: true, tasks: merged.localChanged ? merged.tasks : null };
    });

    // 2) đẩy lên tài khoản nếu khác
    const built = await buildRemote(merged.tasks, merged.tombs, now, BUDGET_CHARS, finance);
    if (!built.ok) { await setStatus({ lastError: built.error, lastTryAt: now }); return built; }
    const meta = remote.meta || null;
    let pushed = false;
    if (!meta || meta.hash !== built.hash || meta.n !== built.chunks.length) {
      const devices = { ...(remoteAll[DEVICES] || {}) };
      devices[device.id] = { name: device.name, at: now };
      Object.keys(devices).forEach((id) => { if (now - (devices[id].at || 0) > TOMB_TTL) delete devices[id]; });
      const obj = {
        [META]: { v: FORMAT, rev: ((meta && meta.rev) || 0) + 1, hash: built.hash, n: built.chunks.length, chars: built.chars,
          count: built.count, finCount: built.finCount, trimmed: built.trimmed, device: { id: device.id, name: device.name }, at: now },
        [DEVICES]: devices
      };
      built.chunks.forEach((c, i) => { obj[CHUNK_PREFIX + i] = c; });
      await syncArea().set(obj);
      const stale = Object.keys(remoteAll).filter((k) => k.startsWith(CHUNK_PREFIX) && Number(k.slice(CHUNK_PREFIX.length)) >= built.chunks.length);
      if (stale.length) await syncArea().remove(stale);
      pushed = true;
    } else {
      // dữ liệu giống nhau nhưng máy này chưa có trong danh sách / vừa đổi tên => chỉ cập nhật danh sách máy
      const devices = remoteAll[DEVICES] || {};
      const mine = devices[device.id];
      if (!mine || mine.name !== device.name) {
        await syncArea().set({ [DEVICES]: { ...devices, [device.id]: { name: device.name, at: (mine && mine.at) || now } } });
      }
    }
    await setStatus({
      lastSyncAt: now, lastTryAt: now, lastError: null,
      chars: built.chars, count: built.count, finCount: built.finCount, trimmed: built.trimmed, finTrimmed: built.finTrimmed,
      received: merged.stats, pushed,
      from: meta && meta.device && meta.device.id !== device.id ? { name: meta.device.name, at: meta.at } : undefined
    });
    return { ok: true, pushed, stats: merged.stats };
  }

  async function readStatus() {
    const [st, dev, all] = await Promise.all([
      local().get(STATUS_KEY),
      getDevice(),
      syncArea().get([META, DEVICES])
    ]);
    return { status: st[STATUS_KEY] || {}, device: dev, meta: all[META] || null, devices: all[DEVICES] || {} };
  }

  async function renameDevice(name) {
    const dev = await getDevice();
    const clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!clean) return { ok: false, error: 'Tên máy không được để trống.' };
    await local().set({ [DEVICE_KEY]: { ...dev, name: clean } });
    return { ok: true };
  }

  /** Tắt đồng bộ trên MỌI máy và xóa dữ liệu trên tài khoản (dữ liệu trên từng máy giữ nguyên). */
  async function clearRemote() {
    const all = await syncArea().get(null);
    const keys = Object.keys(all).filter((k) => k === META || k === DEVICES || k.startsWith(CHUNK_PREFIX));
    if (keys.length) await syncArea().remove(keys);
    await setStatus({ lastSyncAt: null, lastError: null, chars: 0, count: 0 });
    return { ok: true };
  }

  const api = {
    FORMAT, META, DEVICES, CHUNK_PREFIX, CHUNK_CHARS, BUDGET_CHARS, STATUS_KEY, DEVICE_KEY,
    fnv1a, canonical, mergeSync, buildRemote, decodeRemote, deflate, inflate, pruneTombs,
    syncOnce, readStatus, renameDevice, clearRemote, getDevice
  };
  root.MeowTask.sync = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
