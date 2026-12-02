/*
 * MeowTask – content script khởi động: tạo Shadow DOM, gắn chú mèo + bảng Todo,
 * nạp dữ liệu từ chrome.storage.local và đồng bộ thay đổi giữa các tab.
 */
(function () {
  'use strict';
  if (window.top !== window) return; // chỉ chạy ở khung chính

  const MT = globalThis.MeowTask;
  const S = MT.schema;
  const store = MT.store;
  const INSTANCE = 'tab_' + Math.random().toString(36).slice(2, 10);
  const STYLES = ['content/base.css', 'content/cat/cat.css', 'content/dashboard/dashboard.css'];

  // Khi extension được tải lại, bản cũ của content script bị "mồ côi": gỡ giao diện cũ.
  document.querySelectorAll('meowtask-root').forEach((n) => n.remove());

  const host = document.createElement('meowtask-root');
  // CSSOM (không phải thuộc tính style inline) => không bị CSP của trang chặn.
  const hs = host.style;
  hs.setProperty('all', 'initial', 'important');
  hs.setProperty('position', 'fixed', 'important');
  hs.setProperty('top', '0', 'important');
  hs.setProperty('left', '0', 'important');
  hs.setProperty('width', '0', 'important');
  hs.setProperty('height', '0', 'important');
  hs.setProperty('z-index', '2147483646', 'important');
  hs.setProperty('display', 'block', 'important');
  hs.setProperty('pointer-events', 'none', 'important');

  const shadow = host.attachShadow({ mode: 'closed' });
  const app = document.createElement('div');
  app.className = 'mt-app';

  const styleLoads = STYLES.map((path) => new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = chrome.runtime.getURL(path);
    link.onload = link.onerror = () => resolve();
    shadow.appendChild(link);
  }));
  shadow.appendChild(app);
  // Thanh Thêm nhanh nằm ngoài `app` để vẫn dùng được khi người dùng ẩn mèo.
  const quickRoot = document.createElement('div');
  quickRoot.className = 'mt-app mt-qa-root';
  shadow.appendChild(quickRoot);

  // Không để phím gõ trong MeowTask kích hoạt phím tắt của website (YouTube, GitHub, Gmail…).
  ['keydown', 'keyup', 'keypress'].forEach((t) => [app, quickRoot].forEach((n) => n.addEventListener(t, (e) => e.stopPropagation())));

  (document.documentElement || document.body).appendChild(host);

  let tasks = [];
  let finance = [];
  let info = [];
  let water = null;
  let settings = { ...S.DEFAULT_SETTINGS };
  let dashboard = null;
  let cat = null;
  let quick = null;

  const patchUi = (partial) => store.patchUi({ ...partial, by: INSTANCE });

  function contextLines() {
    const now = Date.now();
    const lines = [];
    const overdue = tasks.filter((t) => S.isOverdue(t, now)).length;
    const todays = S.filterTasks(tasks, 'today', now);
    const st = S.computeStats(todays, now);
    if (overdue) lines.push(`Có ${overdue} việc quá hạn rồi, mình xử lý dần nhé!`);
    if (st.pending && !overdue) lines.push(`Hôm nay còn ${st.pending} việc chưa xong đó.`);
    if (st.total && st.completed === st.total) lines.push('Xong hết việc hôm nay rồi, giỏi quá!');
    const today = S.dateKey(new Date(now));
    const nextEvent = tasks
      .filter((t) => t.kind === 'event' && t.status === S.STATUS.PENDING && t.deadlineDate === today && !S.isOverdue(t, now))
      .sort((a, b) => (a.deadlineTime || '99').localeCompare(b.deadlineTime || '99'))[0];
    if (nextEvent) {
      const title = nextEvent.title.length > 36 ? nextEvent.title.slice(0, 36) + '…' : nextEvent.title;
      lines.push(`Hôm nay có hẹn "${title}"${nextEvent.deadlineTime ? ' lúc ' + nextEvent.deadlineTime : ''} nha!`);
    }
    const soon = tasks.find((t) => S.isDueSoon(t, now));
    if (soon) {
      const title = soon.title.length > 40 ? soon.title.slice(0, 40) + '…' : soon.title;
      lines.push(`"${title}" sắp đến hạn đó!`);
    }
    if (MT.water) {
      const w = MT.water.todayInfo(water, settings, now);
      const hour = new Date(now).getHours();
      if (w.enabled && !w.done && hour >= 8) lines.push(w.cups ? `Hôm nay mới uống ${w.cups}/${w.goal} ly nước thôi, uống thêm ly nữa nha 💧` : 'Hôm nay chưa uống ly nước nào đó, đi lấy nước đi nè 💧');
      if (w.enabled && w.done) lines.push(`Uống đủ ${w.goal} ly nước rồi, khỏe re luôn!`);
    }
    if (finance.length) {
      const F = MT.finance;
      const spent = F.summarizeMonth(finance, F.monthKey(new Date(now))).expense;
      if (spent) lines.push(`Tháng này bạn đã chi ${F.formatShort(spent)} rồi đó, tiêu vừa phải nha~`);
    }
    return lines;
  }

  function setPanel(open, persist = true) {
    if (!dashboard) return;
    if (open) {
      dashboard.open(persist); // persist = thao tác của người dùng ở tab này
      cat.setPanelOpen(true);
      cat.happy();
    } else {
      dashboard.close();
      cat.setPanelOpen(false);
    }
    if (persist) patchUi({ panelOpen: !!open });
  }

  function applySettings(next) {
    settings = next;
    app.classList.toggle('is-hidden', !settings.catVisible);
    if (!settings.catVisible && dashboard && dashboard.isOpen) setPanel(false, false);
    if (dashboard) dashboard.setWater(undefined, settings);
    if (cat) { cat.setSleepAfter(settings.sleepAfterMinutes); cat.setSpecies(settings.mascot); }
    if (dashboard) dashboard.setMascot(settings.mascot);
  }

  async function init() {
    let state;
    try {
      state = await store.loadAll();
    } catch (e) {
      host.remove();
      return; // context không hợp lệ (extension vừa bị gỡ / tải lại)
    }
    tasks = state.tasks;
    finance = state.finance || [];
    info = state.info || [];
    water = state.water || null;

    cat = new MT.Cat(app, {
      onToggle: () => setPanel(!dashboard.isOpen),
      onMoved: (frac) => {
        patchUi({ catPos: frac });
        if (dashboard.isOpen) dashboard.reposition();
      },
      onDrag: () => { if (dashboard.isOpen) dashboard.reposition(); },
      getLines: contextLines
    });
    cat.setFraction(state.ui.catPos);

    dashboard = new MT.Dashboard(app, {
      store,
      getCatRect: () => cat.rect(),
      onClose: () => { setPanel(false); cat.el.focus({ preventScroll: true }); },
      onViewChange: (view) => patchUi({ view }),
      onModeChange: (mode) => patchUi({ mode }),
      onMascotChange: (mascot) => { cat.setSpecies(mascot); store.patchSettings({ mascot }); },
      onFinViewChange: (finView) => patchUi({ finView }),
      onCompleted: () => cat.happy()
    });
    quick = new MT.QuickAdd(quickRoot, {
      store,
      onAdded: () => { if (settings.catVisible) cat.happy(); },
      onOpenForm: (draft) => {
        if (!settings.catVisible) {
          quick.open();
          quick.flash(`${cat.info.label} đang ẩn nên không mở được form chi tiết. Bật lại “Hiện ${cat.info.noun}” trong popup MeowTask.`, 'error');
          return;
        }
        setPanel(true);
        dashboard.openForm(null, false, draft);
      }
    });

    dashboard.view = S.VIEWS.includes(state.ui.view) ? state.ui.view : 'today';
    dashboard.setTasks(tasks);
    dashboard.setFinance(finance);
    dashboard.setInfo(info);
    dashboard.setWater(water, undefined);
    dashboard.setMode(state.ui.mode);
    if (MT.FIN_VIEWS.includes(state.ui.finView)) dashboard.fin.setView(state.ui.finView);
    applySettings(state.settings);

    await Promise.all(styleLoads);
    app.classList.add('is-ready');
    quickRoot.classList.add('is-ready');
    cat.applyFraction();
    if (state.ui.panelOpen && settings.catVisible) setPanel(true, false);

    store.subscribe((partial) => {
      if (partial.tasks) {
        tasks = partial.tasks;
        dashboard.setTasks(tasks);
      }
      if (partial.finance) {
        finance = partial.finance;
        dashboard.setFinance(finance);
      }
      if (partial.info) {
        info = partial.info;
        dashboard.setInfo(info);
      }
      if (partial.water) {
        water = partial.water;
        dashboard.setWater(water, undefined);
      }
      if (partial.settings) applySettings(partial.settings);
      // Bỏ qua "tiếng vọng" từ chính tab này để tránh xung đột khi bấm nhanh.
      if (partial.ui && partial.ui.by !== INSTANCE) {
        const ui = partial.ui;
        if (!cat.drag) cat.setFraction(ui.catPos);
        if (S.VIEWS.includes(ui.view)) dashboard.setView(ui.view);
        if (ui.mode) dashboard.setMode(ui.mode);
        if (MT.FIN_VIEWS.includes(ui.finView)) dashboard.fin.setView(ui.finView);
        if (!!ui.panelOpen !== dashboard.isOpen && settings.catVisible) setPanel(!!ui.panelOpen, false);
        else if (dashboard.isOpen) dashboard.reposition();
      }
    });

    window.addEventListener('resize', () => { if (dashboard.isOpen) dashboard.reposition(); }, { passive: true });

    // Một số website (SPA) có thể xoá phần tử lạ khỏi <html>: tự gắn lại mèo.
    new MutationObserver(() => {
      if (!host.isConnected && store.isContextValid()) (document.documentElement || document.body).appendChild(host);
    }).observe(document.documentElement, { childList: true });
    setInterval(() => dashboard.tick(), 20000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) dashboard.tick(); });

    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (sender.id !== chrome.runtime.id || !msg) return false;
      if (msg.type === 'meow:open-panel') {
        if (!settings.catVisible) {
          sendResponse({ ok: false, reason: 'hidden' });
          return false;
        }
        setPanel(true);
        sendResponse({ ok: true });
      } else if (msg.type === 'meow:quick-add') {
        if (!app.classList.contains('is-ready')) { sendResponse({ ok: false, reason: 'loading' }); return false; }
        quick.toggle();
        sendResponse({ ok: true });
      } else if (msg.type === 'meow:ping') {
        sendResponse({ ok: true });
      }
      return false;
    });
  }

  init();
})();
