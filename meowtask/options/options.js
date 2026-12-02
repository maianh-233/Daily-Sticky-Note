/*
 * MeowTask – trang Sao lưu & khôi phục (options page, mở trong tab riêng).
 * Đọc dữ liệu trực tiếp từ chrome.storage.local; mọi thao tác GHI công việc đi qua service worker
 * (task:import / task:restoreSnapshot) để giữ nguyên nguyên tắc "một nơi ghi duy nhất".
 */
(function () {
  'use strict';
  const MT = globalThis.MeowTask;
  const S = MT.schema;
  const B = MT.backup;
  const store = MT.store;
  const $ = (id) => document.getElementById(id);

  $('op-cat').innerHTML = MT.catSvg;

  const F = MT.finance;
  let state = { tasks: [], finance: [], info: [], settings: { ...S.DEFAULT_SETTINGS } };
  let pending = null; // { name, parsed }

  /* ---------------- tiện ích ---------------- */

  let toastTimer = 0;
  function toast(msg, kind = 'ok') {
    const t = $('op-toast');
    t.textContent = msg;
    t.className = 'op-toast is-' + kind;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 5000);
  }

  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function summarize(tasks) {
    const events = tasks.filter((t) => t.kind === 'event').length;
    const rec = tasks.filter(S.isRecurring).length;
    const pend = tasks.filter((t) => t.status === S.STATUS.PENDING).length;
    return `${tasks.length} mục: ${tasks.length - events} công việc, ${events} lịch hẹn` +
      (rec ? `, ${rec} mục lặp lại` : '') + ` · ${pend} chưa hoàn thành`;
  }

  const ago = (ms) => {
    const d = Math.floor((Date.now() - ms) / 86400000);
    return d <= 0 ? 'hôm nay' : d === 1 ? 'hôm qua' : `${d} ngày trước`;
  };

  /* ---------------- render ---------------- */

  function renderExport() {
    const { tasks, settings, finance, info } = state;
    const parts = [];
    if (tasks.length) parts.push(summarize(tasks));
    if (finance.length) parts.push(`${finance.length} khoản thu chi`);
    if (info.length) parts.push(`${info.length} mục thông tin`);
    $('op-summary').textContent = parts.length ? 'Hiện có ' + parts.join('; ') + '.' : 'Chưa có dữ liệu nào.';
    $('op-export-json').disabled = !tasks.length && !finance.length && !info.length;
    $('op-export-csv').disabled = !tasks.length;
    $('op-export-fin-csv').disabled = !finance.length;
    const last = Number.isFinite(settings.lastExportAt) ? settings.lastExportAt : null;
    $('op-last-export').textContent = last
      ? `Lần tải bản sao lưu gần nhất: ${S.formatDateTime(last)} (${ago(last)}).`
      : 'Bạn chưa tải bản sao lưu nào về máy.';
    const remind = B.exportOverdue(settings, tasks.length + finance.length + info.length);
    $('op-remind').hidden = !remind;
    if (remind) {
      $('op-remind').textContent = last
        ? `⚠️ Đã ${Math.floor((Date.now() - last) / 86400000)} ngày bạn chưa tải bản sao lưu. Hãy tải một bản mới ở mục 1.`
        : '⚠️ Bạn chưa có bản sao lưu nào. Nếu gỡ MeowTask, đổi máy hoặc cài lại Windows, toàn bộ dữ liệu sẽ mất. Hãy tải một bản ở mục 1.';
    }
  }

  async function renderSnapshots() {
    const list = B.describeSnapshots(await B.readSnapshots());
    const ul = $('op-snaps');
    ul.textContent = '';
    if (!list.length) {
      const li = document.createElement('li');
      li.className = 'op-muted';
      li.textContent = 'Chưa có bản sao tự động nào. Bản đầu tiên sẽ được tạo trong vòng 1 phút sau khi bạn có công việc.';
      ul.append(li);
      return;
    }
    list.forEach((s) => {
      const li = document.createElement('li');
      const info = document.createElement('div');
      const when = document.createElement('b');
      when.textContent = S.formatDateTime(s.at);
      const meta = document.createElement('small');
      meta.textContent = `${s.reasonLabel} · ${s.count} mục` + (s.finance ? ` · ${s.finance} khoản thu chi` : '') + (s.info ? ` · ${s.info} mục thông tin` : '');
      info.append(when, meta);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'op-btn op-ghost op-sm';
      btn.textContent = 'Quay lại bản này';
      btn.addEventListener('click', () => restoreSnap(s));
      li.append(info, btn);
      ul.append(li);
    });
  }

  function renderPreview() {
    const box = $('op-preview');
    if (!pending) { box.hidden = true; return; }
    const { parsed, name } = pending;
    const p = B.previewImport(state.tasks, parsed.tasks, state.finance, parsed.finance || [], state.info, parsed.info || []);
    $('op-file-name').textContent = `📄 ${name}` + (parsed.exportedAt ? ` · sao lưu lúc ${S.formatDateTime(parsed.exportedAt)}` : '');
    const stats = [
      ['Trong file', p.total],
      ['Lịch hẹn', p.events],
      ['Lặp lại', p.recurring],
      ['Chưa xong', p.pending],
      ['Thu chi', p.finance],
      ['Thông tin', p.info]
    ];
    $('op-stats').innerHTML = '';
    stats.forEach(([k, v]) => {
      const d = document.createElement('div');
      const dt = document.createElement('dt'); dt.textContent = k;
      const dd = document.createElement('dd'); dd.textContent = v;
      d.append(dt, dd);
      $('op-stats').append(d);
    });
    $('op-merge-desc').textContent =
      `Thêm ${p.merge.added} mục mới, cập nhật ${p.merge.updated} mục đã sửa trong file, giữ nguyên ${p.merge.unchanged} mục trùng` +
      (p.finance ? `; thêm ${p.financeMerge.added} khoản thu chi` : '') +
      (p.info ? `; thêm ${p.infoMerge.added} mục thông tin` : '') + '. Không xóa gì.';
    $('op-replace-desc').textContent =
      `Xóa ${state.tasks.length} mục hiện có, thay bằng ${p.total} mục trong file và khôi phục cả cài đặt nhắc việc.` +
      (p.replaceRemoves ? ` ${p.replaceRemoves} mục chỉ có trên máy này sẽ mất.` : '') +
      (state.finance.length || p.finance ? ` Thu chi: thay ${state.finance.length} khoản hiện có bằng ${p.finance} khoản trong file.` : '') +
      (state.info.length || p.info ? ` Thông tin: thay ${state.info.length} mục hiện có bằng ${p.info} mục trong file.` : '');
    if (parsed.dropped) $('op-file-name').textContent += ` · bỏ qua ${parsed.dropped} mục bị hỏng`;
    box.hidden = false;
  }

  /* ---------------- xuất ---------------- */

  $('op-export-json').addEventListener('click', async () => {
    const data = B.buildExport(state.tasks, state.settings, Date.now(), state.finance, state.info);
    download(B.fileName('json'), JSON.stringify(data, null, 2), 'application/json');
    await store.patchSettings({ lastExportAt: Date.now() });
    toast('Đã tải file sao lưu. Hãy cất nó vào nơi an toàn (Google Drive, OneDrive, USB…).');
  });

  $('op-export-csv').addEventListener('click', () => {
    download(B.fileName('csv'), B.toCSV(state.tasks), 'text/csv;charset=utf-8');
    toast('Đã xuất bảng tính. Lưu ý: file .csv không dùng để khôi phục được.');
  });

  $('op-export-fin-csv').addEventListener('click', () => {
    download(B.fileName('csv').replace('sao-luu', 'thu-chi'), F.toCSV(state.finance), 'text/csv;charset=utf-8');
    toast('Đã xuất bảng thu chi. Lưu ý: file .csv không dùng để khôi phục được.');
  });

  /* ---------------- nhập ---------------- */

  function showFileError(msg) {
    $('op-file-error').textContent = msg;
    $('op-file-error').hidden = !msg;
  }

  async function readFile(file) {
    showFileError('');
    pending = null;
    renderPreview();
    if (!file) return;
    if (file.size > B.MAX_FILE_BYTES) { showFileError('File quá lớn (tối đa 10 MB).'); return; }
    let text;
    try { text = await file.text(); } catch (e) { showFileError('Không đọc được file: ' + (e && e.message)); return; }
    const parsed = B.parseImport(text);
    if (!parsed.ok) { showFileError(parsed.error); return; }
    if (!parsed.tasks.length && !(parsed.finance || []).length && !(parsed.info || []).length) { showFileError('File không có dữ liệu nào.'); return; }
    pending = { name: file.name, parsed };
    renderPreview();
  }

  $('op-file').addEventListener('change', (e) => readFile(e.target.files && e.target.files[0]));
  const drop = $('op-drop');
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('is-over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('is-over')));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    readFile(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]);
  });

  $('op-cancel').addEventListener('click', () => {
    pending = null;
    $('op-file').value = '';
    renderPreview();
  });

  $('op-import').addEventListener('click', async () => {
    if (!pending) return;
    const mode = (document.querySelector('input[name="mode"]:checked') || {}).value || 'merge';
    if (mode === 'replace' && state.tasks.length &&
        !confirm(`Thay thế toàn bộ ${state.tasks.length} mục hiện có bằng dữ liệu trong file?\n\nMeowTask sẽ lưu một bản sao dữ liệu hiện tại trước, bạn có thể quay lại ở mục 3.`)) return;
    const btn = $('op-import');
    btn.disabled = true;
    btn.textContent = 'Đang khôi phục…';
    const res = await store.importData(pending.parsed.tasks, pending.parsed.settings, mode, pending.parsed.finance || [], pending.parsed.info || []);
    btn.disabled = false;
    btn.textContent = 'Khôi phục';
    if (!res || !res.ok) { toast((res && res.error) || 'Khôi phục thất bại.', 'error'); return; }
    toast(mode === 'replace'
      ? `Đã thay thế bằng ${res.stats.added} mục từ file.`
      : `Đã gộp: thêm ${res.stats.added} mục, cập nhật ${res.stats.updated} mục.`);
    pending = null;
    $('op-file').value = '';
    renderPreview();
    renderSnapshots();
  });

  async function restoreSnap(s) {
    if (!confirm(`Quay lại bản sao lúc ${S.formatDateTime(s.at)} (${s.count} mục)?\n\nDữ liệu hiện tại (${state.tasks.length} mục) sẽ được lưu thành một bản sao trước, bạn có thể quay lại nếu cần.`)) return;
    const res = await store.restoreSnapshot(s.id);
    if (!res || !res.ok) { toast((res && res.error) || 'Không quay lại được.', 'error'); return; }
    toast(`Đã quay lại bản sao lúc ${S.formatDateTime(s.at)} (${res.count} mục).`);
    renderSnapshots();
  }

  /* ---------------- đồng bộ giữa các máy ---------------- */

  const BUDGET = 90000;
  const kb = (n) => (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
  const timeAgo = (ms) => {
    const s = Math.round((Date.now() - ms) / 1000);
    if (s < 45) return 'vừa xong';
    if (s < 3600) return `${Math.round(s / 60)} phút trước`;
    if (s < 86400) return `${Math.round(s / 3600)} giờ trước`;
    return S.formatDateTime(ms);
  };
  const send = (type, payload) => chrome.runtime.sendMessage({ type, payload }).catch((e) => ({ ok: false, error: e && e.message }));
  let deviceNameTouched = false;

  async function renderSync() {
    const on = !!state.settings.syncEnabled;
    $('op-sync-on').checked = on;
    $('op-sync-body').hidden = !on;
    if (!on) return;
    const info = await send('sync:status');
    if (!info || !info.device) return;
    const { status, device, meta, devices } = info;
    if (!deviceNameTouched && document.activeElement !== $('op-device-name')) $('op-device-name').value = device.name;

    const box = $('op-sync-status');
    box.className = 'op-sync-status';
    if (status.lastError) {
      box.classList.add('is-error');
      box.textContent = '⚠️ ' + status.lastError;
    } else if (status.lastSyncAt) {
      box.classList.add('is-ok');
      const parts = [`✓ Đã đồng bộ ${timeAgo(status.lastSyncAt)}`];
      const rc = status.received || {};
      if (rc.added || rc.updated || rc.removed) parts.push(`nhận về: +${rc.added || 0} mới, ${rc.updated || 0} cập nhật, ${rc.removed || 0} xóa`);
      box.textContent = parts.join(' · ');
    } else {
      box.textContent = 'Đang đồng bộ lần đầu…';
    }

    const chars = (meta && meta.chars) || status.chars || 0;
    const pct = Math.min(100, Math.round((chars / BUDGET) * 100));
    $('op-sync-meter').style.width = Math.max(2, pct) + '%';
    $('op-sync-meter').parentElement.classList.toggle('is-high', pct >= 80);
    $('op-sync-usage').textContent = `Đã dùng ${kb(chars)} / ${kb(BUDGET)} (${pct}%) · ${(meta && meta.count) || status.count || 0} mục trên tài khoản` +
      (status.trimmed ? ` · ${status.trimmed} việc đã xong từ lâu chỉ giữ trên máy này` : '');

    const ul = $('op-devices');
    ul.textContent = '';
    const ids = Object.keys(devices || {}).sort((a, b) => (devices[b].at || 0) - (devices[a].at || 0));
    if (!ids.length) {
      const li = document.createElement('li');
      li.className = 'op-muted';
      li.textContent = 'Chưa có máy nào. Máy này sẽ xuất hiện sau lần đồng bộ đầu tiên.';
      ul.append(li);
    }
    ids.forEach((id) => {
      const li = document.createElement('li');
      const name = document.createElement('b');
      name.textContent = devices[id].name + (id === device.id ? ' (máy này)' : '');
      const at = document.createElement('small');
      at.textContent = 'gửi dữ liệu lần cuối: ' + timeAgo(devices[id].at);
      li.append(name, at);
      ul.append(li);
    });
    if (ids.length === 1 && ids[0] === device.id) {
      const li = document.createElement('li');
      li.className = 'op-muted op-small';
      li.textContent = 'Chưa thấy máy khác. Hãy cài MeowTask trên máy kia, đăng nhập cùng tài khoản Google trong Chrome và bật đồng bộ ở đây.';
      ul.append(li);
    }
  }

  $('op-sync-on').disabled = true; // bật lại khi init() xong
  $('op-sync-on').addEventListener('change', async (e) => {
    await store.patchSettings({ syncEnabled: e.target.checked });
    toast(e.target.checked ? 'Đã bật đồng bộ trên máy này.' : 'Đã tắt đồng bộ trên máy này. Dữ liệu trên máy vẫn giữ nguyên.');
  });
  $('op-device-name').addEventListener('input', () => { deviceNameTouched = true; });
  $('op-device-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await send('sync:rename', { name: $('op-device-name').value });
    if (!res || !res.ok) { toast((res && res.error) || 'Không lưu được tên.', 'error'); return; }
    deviceNameTouched = false;
    toast('Đã lưu tên máy.');
    renderSync();
  });
  $('op-sync-now').addEventListener('click', async () => {
    const btn = $('op-sync-now');
    btn.disabled = true;
    btn.textContent = 'Đang đồng bộ…';
    const res = await send('sync:now');
    btn.disabled = false;
    btn.textContent = 'Đồng bộ ngay';
    if (res && res.ok) toast(res.pushed ? 'Đã đồng bộ và gửi dữ liệu lên tài khoản.' : 'Đã đồng bộ – dữ liệu đã giống nhau.');
    else toast((res && (res.error || (res.waiting && 'Đang chờ dữ liệu từ máy khác về đầy đủ, thử lại sau ít giây.'))) || 'Đồng bộ thất bại.', 'error');
    renderSync();
  });
  $('op-sync-clear').addEventListener('click', async () => {
    if (!confirm('Xóa dữ liệu đồng bộ trên tài khoản Google?\n\nDữ liệu trên từng máy vẫn giữ nguyên. Nếu đồng bộ vẫn bật ở máy nào, máy đó sẽ gửi lại dữ liệu của nó lên.\nNên tắt đồng bộ trên các máy trước khi xóa.')) return;
    const res = await send('sync:clearRemote');
    toast(res && res.ok ? 'Đã xóa dữ liệu đồng bộ trên tài khoản.' : 'Không xóa được.', res && res.ok ? 'ok' : 'error');
    renderSync();
  });

  /* ---------------- khởi động ---------------- */

  async function init() {
    const all = await store.loadAll();
    state = { tasks: all.tasks, finance: all.finance || [], info: all.info || [], settings: all.settings };
    if (MT.mascots) $('op-cat').innerHTML = MT.mascots.svg(all.settings.mascot);
    renderExport();
    renderSnapshots();
    renderSync();
    store.subscribe((p) => {
      if (p.tasks) state.tasks = p.tasks;
      if (p.finance) state.finance = p.finance;
      if (p.info) state.info = p.info;
      if (p.settings) state.settings = p.settings;
      renderExport();
      if (p.settings) renderSync();
      if (pending) renderPreview();
    });
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area === 'local' && ch[B.BACKUP_KEY]) renderSnapshots();
      if ((area === 'local' && ch.meow_sync_status) || area === 'sync') renderSync();
    });
    setInterval(renderSync, 20000); // cập nhật "x phút trước"
    $('op-sync-on').disabled = false;
    document.body.dataset.ready = '1'; // đã nạp xong dữ liệu & gắn các bộ lắng nghe
  }

  init().catch((e) => toast('Không đọc được dữ liệu: ' + (e && e.message), 'error'));
})();
