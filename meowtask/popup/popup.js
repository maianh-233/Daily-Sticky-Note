/*
 * MeowTask – popup của biểu tượng extension: tóm tắt tiến độ hôm nay, mở bảng trên trang hiện tại,
 * và các thiết lập giao diện (hiện/ẩn mèo, thời gian mèo đi ngủ, đặt lại vị trí mèo).
 */
(function () {
  'use strict';
  const MT = globalThis.MeowTask;
  const S = MT.schema;
  const store = MT.store;
  const $ = (id) => document.getElementById(id);

  const MS = MT.mascots;
  const W = MT.water;
  let mascot = null;
  let noun = 'mèo';

  /** Lưới chọn linh vật: mỗi ô là một nút radio có hình con vật. */
  function buildMascotPicker() {
    const grid = $('pp-mascots');
    MS.list().forEach((m) => {
      const label = document.createElement('label');
      label.className = 'pp-mascot';
      label.title = m.full;
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'mascot';
      input.value = m.id;
      input.addEventListener('change', () => {
        store.patchSettings({ mascot: m.id });
        notice(`${m.full} sẽ đồng hành cùng bạn trên mọi trang!`, true);
      });
      const art = document.createElement('span');
      art.className = 'pp-mascot-art';
      art.innerHTML = MS.svg(m.id); // SVG do chính extension tạo, không có dữ liệu người dùng
      const name = document.createElement('span');
      name.className = 'pp-mascot-name';
      name.textContent = m.label;
      label.append(input, art, name);
      grid.append(label);
    });
  }
  buildMascotPicker();

  function renderMascot(id) {
    const info = MS.info(id);
    if (info.id === mascot) return;
    mascot = info.id;
    noun = info.noun;
    $('pp-cat').innerHTML = MS.svg(info.id);
    document.querySelectorAll('[data-noun]').forEach((n) => { n.textContent = info.noun; });
    document.querySelectorAll('[data-noun-cap]').forEach((n) => { n.textContent = info.label; });
    document.querySelectorAll('input[name="mascot"]').forEach((r) => { r.checked = r.value === info.id; });
  }
  renderMascot('cat');
  $('pp-date').textContent = S.formatLongDate(new Date());

  function notice(msg, ok) {
    const n = $('pp-notice');
    n.textContent = msg;
    n.classList.toggle('is-ok', !!ok);
    n.hidden = !msg;
  }

  function renderStats(tasks) {
    const st = S.computeStats(S.filterTasks(tasks, 'today'));
    $('pp-percent').textContent = st.percent + '%';
    $('pp-bar').style.width = st.percent + '%';
    $('pp-progress').setAttribute('aria-valuenow', String(st.percent));
    $('pp-total').textContent = st.total;
    $('pp-done').textContent = st.completed;
    $('pp-pending').textContent = st.pending;
    $('pp-overdue').textContent = st.overdue;
    $('pp-overdue').parentElement.classList.toggle('has-value', st.overdue > 0);
  }

  function renderUpcoming(tasks) {
    const now = Date.now();
    const list = tasks
      .filter((t) => t.kind === 'event' && t.status === S.STATUS.PENDING && t.deadlineDate && !S.isOverdue(t, now))
      .sort((a, b) => S.deadlineMs(a) - S.deadlineMs(b))
      .slice(0, 4);
    $('pp-upcoming').hidden = !list.length;
    const ul = $('pp-events');
    ul.textContent = '';
    list.forEach((t) => {
      const li = document.createElement('li');
      const when = document.createElement('strong');
      when.textContent = S.formatDeadline(t, now);
      const what = document.createElement('span');
      what.textContent = t.title + (t.location ? ' – ' + t.location : '');
      li.append(when, what);
      ul.append(li);
    });
  }

  /* ---------- uống nước ---------- */
  W.EVERY_OPTIONS.forEach((m) => $('pp-water-every').add(new Option(m < 60 ? `${m} phút` : m % 60 ? `${Math.floor(m / 60)} giờ ${m % 60} phút` : `${m / 60} giờ`, String(m))));
  W.GOAL_OPTIONS.forEach((n) => $('pp-water-goal').add(new Option(`${n} ly (${(n * W.CUP_ML / 1000).toLocaleString('vi-VN')} lít)`, String(n))));

  function renderWater(water, settings) {
    const info = W.todayInfo(water, settings);
    $('pp-water').hidden = !info.enabled && !info.cups;
    $('pp-water-count').textContent = `${info.cups}/${info.goal}`;
    const cups = $('pp-cups');
    cups.textContent = '';
    for (let i = 0; i < Math.max(info.goal, info.cups); i++) {
      const c = document.createElement('i');
      c.className = i < info.cups ? 'is-full' : '';
      cups.append(c);
    }
    $('pp-water-ml').textContent = info.done ? `Đủ ${info.ml} ml rồi, giỏi quá! 🎉` : `${info.ml} ml · còn ${info.goal - info.cups} ly`;
    $('pp-water-minus').disabled = !info.cups;
  }

  function renderSettings(settings) {
    const wc = W.config(settings);
    $('pp-water-on').checked = wc.enabled;
    $('pp-water-every').value = String(wc.every);
    $('pp-water-start').value = wc.start;
    $('pp-water-end').value = wc.end;
    $('pp-water-goal').value = String(wc.goal);
    document.querySelectorAll('[data-water]').forEach((n) => { n.disabled = !wc.enabled; });
    $('pp-notify').checked = !!settings.notifyEnabled;
    $('pp-digest').checked = !!settings.digestEnabled;
    $('pp-digest-time').value = settings.digestTime || '07:30';
    $('pp-digest-time').disabled = !settings.digestEnabled;
    $('pp-preview').checked = !!settings.previewEnabled;
    $('pp-preview-time').value = settings.previewTime || '20:00';
    $('pp-preview-time').disabled = !settings.previewEnabled;
    $('pp-visible').checked = !!settings.catVisible;
    renderMascot(settings.mascot);
    const v = String(settings.sleepAfterMinutes ?? 2);
    $('pp-sleep').value = [...$('pp-sleep').options].some((o) => o.value === v) ? v : '2';
  }

  function renderBackupWarn(tasks, settings) {
    const warn = MT.backup.exportOverdue(settings, tasks.length);
    $('pp-backup-warn').hidden = !warn;
    $('pp-backup-warn').textContent = warn
      ? (Number.isFinite(settings.lastExportAt) ? "⚠️ Đã lâu bạn chưa tải bản sao lưu." : "⚠️ Bạn chưa có bản sao lưu nào. Gỡ extension hoặc đổi máy sẽ mất dữ liệu.")
      : "";
  }

  async function renderSyncLine(settings) {
    const el = $('pp-sync');
    if (!settings.syncEnabled) { el.hidden = true; return; }
    const st = (await chrome.storage.local.get('meow_sync_status')).meow_sync_status || {};
    el.hidden = false;
    el.classList.toggle('is-error', !!st.lastError);
    if (st.lastError) el.textContent = '🔄 ' + st.lastError;
    else if (st.lastSyncAt) {
      const m = Math.round((Date.now() - st.lastSyncAt) / 60000);
      el.textContent = '🔄 Đồng bộ giữa các máy: ' + (m < 1 ? 'vừa xong' : m < 60 ? m + ' phút trước' : S.formatDateTime(st.lastSyncAt));
    } else el.textContent = '🔄 Đồng bộ giữa các máy: đang chờ lần đầu…';
  }

  async function init() {
    const state = await store.loadAll();
    renderStats(state.tasks);
    renderUpcoming(state.tasks);
    renderSettings(state.settings);
    renderWater(state.water, state.settings);
    let cur = state;
    renderBackupWarn(cur.tasks, cur.settings);
    renderSyncLine(cur.settings);
    chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.meow_sync_status) renderSyncLine(cur.settings); });
    store.subscribe((p) => {
      cur = { ...cur, ...p };
      renderBackupWarn(cur.tasks, cur.settings);
      if (p.settings) renderSyncLine(cur.settings);
      if (p.tasks) { renderStats(p.tasks); renderUpcoming(p.tasks); }
      if (p.settings) renderSettings(p.settings);
      if (p.water || p.settings) renderWater(cur.water, cur.settings);
    });
  }

  $('pp-open').addEventListener('click', async () => {
    notice('');
    let tab;
    try {
      [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    } catch (_) { /* ignore */ }
    if (!tab || tab.id == null) { notice('Không tìm thấy tab đang mở.'); return; }
    const url = tab.url || '';
    if (url && !/^(https?|file):/i.test(url)) {
      notice('Trang này là trang hệ thống của trình duyệt nên ' + noun + ' không thể xuất hiện. Hãy mở một trang web thông thường (http/https).');
      return;
    }
    try {
      const res = await chrome.tabs.sendMessage(tab.id, { type: 'meow:open-panel' });
      if (res && res.ok) { window.close(); return; }
      if (res && res.reason === 'hidden') { notice(`${MS.info(mascot).label} đang bị ẩn. Hãy bật "Hiện ${noun} trên các trang web" bên dưới.`); return; }
      notice('Không mở được bảng công việc trên trang này.');
    } catch (_) {
      if (/^file:/i.test(url)) notice('Để dùng trên file cục bộ, hãy bật "Cho phép truy cập URL tệp" trong trang chi tiết của tiện ích, rồi tải lại trang.');
      else notice(MS.info(mascot).label + ' chưa có mặt trên trang này. Hãy tải lại trang (F5) – thường gặp với các tab mở trước khi cài MeowTask, hoặc các trang như Chrome Web Store không cho phép tiện ích chạy.');
    }
  });

  $('pp-notify').addEventListener('change', (e) => store.patchSettings({ notifyEnabled: e.target.checked }));
  $('pp-digest').addEventListener('change', (e) => store.patchSettings({ digestEnabled: e.target.checked }));
  $('pp-preview').addEventListener('change', (e) => store.patchSettings({ previewEnabled: e.target.checked }));
  // Đổi giờ gửi => cho phép gửi lại trong hôm nay nếu giờ mới chưa tới (xóa mốc "đã gửi").
  const changeTime = (key, dayKey) => async (e) => {
    if (!S.isValidTimeStr(e.target.value)) return;
    await store.patchSettings({ [key]: e.target.value });
    const data = await chrome.storage.local.get(S.KEYS.NOTIFY);
    const st = data[S.KEYS.NOTIFY] || {};
    const [h, m] = e.target.value.split(':').map(Number);
    const at = new Date(); at.setHours(h, m, 0, 0);
    if (at.getTime() > Date.now() && st[dayKey]) {
      await chrome.storage.local.set({ [S.KEYS.NOTIFY]: { ...st, [dayKey]: null } });
    }
  };
  $('pp-digest-time').addEventListener('change', changeTime('digestTime', 'digestDay'));
  $('pp-preview-time').addEventListener('change', changeTime('previewTime', 'previewDay'));
  $('pp-water-on').addEventListener('change', (e) => store.patchSettings({ waterEnabled: e.target.checked }));
  $('pp-water-every').addEventListener('change', (e) => store.patchSettings({ waterEvery: Number(e.target.value) }));
  $('pp-water-goal').addEventListener('change', (e) => store.patchSettings({ waterGoal: Number(e.target.value) }));
  const changeWaterTime = async () => {
    const start = $('pp-water-start').value, end = $('pp-water-end').value;
    if (!S.isValidTimeStr(start) || !S.isValidTimeStr(end)) return;
    if (end <= start) { notice('Giờ kết thúc phải sau giờ bắt đầu (ví dụ 08:00 – 18:00).'); return; }
    notice('');
    await store.patchSettings({ waterStart: start, waterEnd: end });
  };
  $('pp-water-start').addEventListener('change', changeWaterTime);
  $('pp-water-end').addEventListener('change', changeWaterTime);
  const drink = (delta) => async () => {
    const res = await store.drinkWater(delta);
    if (!res || !res.ok) notice((res && res.error) || 'Không lưu được.');
  };
  $('pp-water-plus').addEventListener('click', drink(1));
  $('pp-water-minus').addEventListener('click', drink(-1));

  $('pp-test').addEventListener('click', async () => {
    notice('');
    try {
      const res = await chrome.runtime.sendMessage({ type: 'notify:test' });
      if (res && res.ok) notice('Đã gửi! Nếu không thấy thông báo ở góc màn hình, hãy bật thông báo cho Chrome trong Cài đặt Windows → Hệ thống → Thông báo, và tắt chế độ "Không làm phiền".', true);
      else notice('Trình duyệt đang chặn thông báo của MeowTask. Kiểm tra chrome://settings/content/notifications và Cài đặt Windows → Thông báo.');
    } catch (e) {
      notice('Không gửi được thông báo: ' + (e && e.message));
    }
  });

  /* ---------- Thêm nhanh ---------- */
  const qInput = $('pp-quick-input');
  function quickPreview() {
    const box = $('pp-quick-chips');
    box.textContent = '';
    if (!qInput.value.trim()) return;
    const r = MT.quick.parseQuick(qInput.value);
    const chips = [{ type: 'title', label: r.value.title || 'Thiếu tên việc' }].concat(r.chips);
    chips.forEach((c) => {
      const s = document.createElement('span');
      s.className = 'pp-chip is-' + c.type + (c.type === 'title' && !r.value.title ? ' is-warn' : '');
      s.textContent = c.label;
      box.append(s);
    });
  }
  qInput.addEventListener('input', quickPreview);
  $('pp-quick').addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = MT.quick.parseQuick(qInput.value);
    if (!r.ok) { notice(r.error); return; }
    const res = await store.createTask(r.value);
    if (!res || !res.ok) { notice((res && (res.error || Object.values(res.errors || {})[0])) || 'Không lưu được.'); return; }
    notice('✓ Đã thêm "' + res.task.title + '"' + (res.task.deadlineDate ? ' · ' + S.formatDeadline(res.task) : ''), true);
    qInput.value = '';
    quickPreview();
  });
  // hiển thị phím tắt người dùng đã đặt (có thể đổi ở chrome://extensions/shortcuts)
  if (chrome.commands && chrome.commands.getAll) {
    chrome.commands.getAll().then((cmds) => {
      const c = cmds.find((x) => x.name === 'quick-add');
      if (c && c.shortcut) $('pp-shortcut').textContent = c.shortcut;
      else $('pp-quick-hint').textContent = 'Enter để lưu · Đặt phím tắt tại chrome://extensions/shortcuts';
    }).catch(() => {});
  }
  qInput.focus();

  $('pp-backup').addEventListener('click', () => { chrome.runtime.openOptionsPage(); window.close(); });

  $('pp-visible').addEventListener('change', (e) => {
    store.patchSettings({ catVisible: e.target.checked });
  });
  $('pp-sleep').addEventListener('change', (e) => {
    store.patchSettings({ sleepAfterMinutes: Number(e.target.value) });
  });
  $('pp-reset').addEventListener('click', async () => {
    await store.patchUi({ catPos: null, by: 'popup' });
    notice(`Đã đưa ${noun} về góc dưới bên phải.`, true);
  });

  init().catch((e) => notice('Không đọc được dữ liệu: ' + (e && e.message)));
})();
