/*
 * MeowTask – bảng Todo nổi: tiêu đề & ngày, tổng quan tiến độ, các chế độ xem, danh sách công việc,
 * và "sheet" cho biểu mẫu / chi tiết.
 */
(function (root) {
  'use strict';
  const MT = root.MeowTask;
  const S = MT.schema;
  const { esc, icons, createToaster, confirmDialog } = MT.ui;

  const PANEL_W = 380;
  const PANEL_H = 600;
  const EDGE = 8;
  const GAP = 10;

  const MODES = ['tasks', 'finance', 'info'];
  const MODE_INFO = {
    tasks: { add: 'Thêm việc / lịch hẹn', aria: 'MeowTask – danh sách công việc' },
    finance: { add: 'Thêm khoản thu / chi', aria: 'MeowTask – quản lý thu chi' },
    info: { add: 'Thêm thông tin', aria: 'MeowTask – thông tin hay dùng' }
  };

  const VIEW_LABEL = {
    today: 'Hôm nay',
    upcoming: 'Sắp tới',
    overdue: 'Quá hạn',
    completed: 'Đã xong',
    all: 'Tất cả'
  };

  // chỉ hiện số đếm (việc chưa xong) ở các tab cần chú ý – giữ thanh tab gọn
  const COUNTED = ['today', 'upcoming', 'overdue'];

  const EMPTY = {
    today: ['Hôm nay chưa có việc nào.', 'Thêm một việc để bắt đầu ngày mới nhé!'],
    upcoming: ['Chưa có việc nào cho những ngày tới.', 'Đặt deadline cho công việc để lên kế hoạch trước.'],
    overdue: ['Không có việc quá hạn. Tuyệt vời!', 'Mèo tự hào về bạn đó.'],
    completed: ['Chưa có việc nào hoàn thành.', 'Đánh dấu ô vuông khi bạn làm xong một việc.'],
    all: ['Danh sách đang trống.', 'Nhấn "Thêm việc / lịch hẹn" để tạo mục đầu tiên.']
  };

  function notePreview(notes) {
    const s = (notes || '').replace(/\s+/g, ' ').trim();
    return s.length > 160 ? s.slice(0, 160).trimEnd() + '…' : s;
  }

  /** Chỉ thay DOM khi nội dung đổi – tránh nuốt cú click nếu render định kỳ trùng lúc người dùng đang nhấn. */
  function setHtml(el, html) {
    if (el.__mtHtml === html) return false;
    el.__mtHtml = html;
    el.innerHTML = html;
    return true;
  }

  class Dashboard {
    /**
     * @param {HTMLElement} container – phần tử bên trong Shadow DOM
     * @param {{store: object, getCatRect: Function, onClose: Function, onViewChange: Function, onCompleted: Function}} opts
     */
    constructor(container, opts) {
      this.opts = opts;
      this.store = opts.store;
      this.tasks = [];
      this.view = 'today';
      this.isOpen = false;
      this.sheet = null;      // { kind: 'form'|'details', ctrl }
      this.busy = new Map();  // id -> trạng thái đang chờ lưu
      this.lastRenderKey = '';
      this.mascot = 'cat';
      this.mode = 'tasks';    // 'tasks' | 'finance' | 'info'
      this.finance = [];
      this.info = [];
      this.water = null;      // trạng thái meow_water
      this.waterSettings = null;

      const el = document.createElement('section');
      el.className = 'mt-panel';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-label', 'MeowTask – danh sách công việc');
      el.tabIndex = -1;
      el.innerHTML = `
        <div class="mt-washi" aria-hidden="true"></div>
        <header class="mt-header">
          <div class="mt-brand">
            <button type="button" class="mt-logo" data-act="mascot" aria-label="Đổi bạn đồng hành (mèo, chó, rái cá…)" title="Đổi bạn đồng hành">${MT.mascots.svg('cat')}<span class="mt-logo-swap" aria-hidden="true">⇄</span></button>
            <div>
              <h1 class="mt-title">MeowTask</h1>
              <p class="mt-date"></p>
            </div>
          </div>
          <div class="mt-head-right">
            <div class="mt-modes" role="tablist" aria-label="Chọn chế độ">
              <button type="button" role="tab" class="mt-mode is-active" data-mode="tasks" aria-selected="true" aria-label="Việc" title="Công việc & lịch hẹn">${icons.list(15)}<span>Việc</span></button>
              <button type="button" role="tab" class="mt-mode" data-mode="finance" aria-selected="false" aria-label="Thu chi" title="Quản lý thu chi">${icons.wallet(15)}<span>Thu chi</span></button>
              <button type="button" role="tab" class="mt-mode" data-mode="info" aria-selected="false" aria-label="Thông tin" title="Thông tin hay dùng: SĐT, email công ty… (bấm để chép)">${icons.idCard(15)}<span>Thông tin</span></button>
            </div>
            <button type="button" class="mt-icon-btn" data-act="close" aria-label="Đóng bảng" title="Đóng">${icons.close(18)}</button>
          </div>
        </header>
        <div class="mt-main mt-main-tasks">
          <section class="mt-overview" aria-label="Tổng quan công việc hôm nay"></section>
          <section class="mt-water" aria-label="Uống nước hôm nay" hidden></section>
          <nav class="mt-tabs" role="tablist" aria-label="Chế độ xem"></nav>
          <div class="mt-list-wrap"><div class="mt-list"></div></div>
        </div>
        <footer class="mt-footer">
          <button type="button" class="mt-btn mt-btn-primary mt-btn-block" data-act="add">${icons.plus(17)}<span data-add-label>Thêm việc / lịch hẹn</span></button>
        </footer>
        <div class="mt-sheet" aria-hidden="true"></div>`;
      container.appendChild(el);
      this.el = el;
      this.$date = el.querySelector('.mt-date');
      this.$overview = el.querySelector('.mt-overview');
      this.$water = el.querySelector('.mt-water');
      this.$tabs = el.querySelector('.mt-tabs');
      this.$listWrap = el.querySelector('.mt-list-wrap');
      this.$list = el.querySelector('.mt-list');
      this.$sheet = el.querySelector('.mt-sheet');
      this.toast = createToaster(el);

      const finMain = document.createElement('div');
      finMain.className = 'mt-main mt-main-fin';
      el.querySelector('.mt-main-tasks').after(finMain);
      this.fin = new MT.FinanceView(finMain, {
        onEdit: (entry) => this.openFinanceForm(entry),
        onDelete: (entry) => this.removeEntry(entry),
        onViewChange: (v) => { if (this.opts.onFinViewChange) this.opts.onFinViewChange(v); }
      });

      const infoMain = document.createElement('div');
      infoMain.className = 'mt-main mt-main-info';
      finMain.after(infoMain);
      this.infoView = new MT.InfoView(infoMain, {
        onAdd: (label) => this.openInfoForm(null, label),
        onEdit: (item) => this.openInfoForm(item),
        onCopied: (item, ok) => {
          if (ok) this.toast(`Đã chép “${item.label}”. Dán bằng Ctrl + V nhé!`, 'success');
          else this.toast('Trình duyệt không cho chép trên trang này. Bấm ✎ để mở và chép tay.', 'error', 4200);
        }
      });

      this._bind();
    }

    /* ======================= dữ liệu & hiển thị ======================= */

    setTasks(tasks) {
      this.tasks = tasks;
      this.render();
      this._syncSheet();
    }

    /** Linh vật đang chọn: hiện ở ô logo đầu bảng (bấm vào để đổi). */
    setMascot(id) {
      const M = MT.mascots;
      const next = M.has(id) ? id : M.DEFAULT;
      if (next === this.mascot && this._mascotApplied) return;
      this.mascot = next;
      this._mascotApplied = true;
      const logo = this.el.querySelector('.mt-logo');
      const old = logo.querySelector('.mt-cat-svg');
      const tmp = document.createElement('div');
      tmp.innerHTML = M.svg(next);
      old.replaceWith(tmp.firstElementChild);
      if (this.sheet && this.sheet.kind === 'mascot') this.sheet.ctrl.update(next);
    }

    openMascotPicker() {
      const M = MT.mascots;
      const el = document.createElement('div');
      el.className = 'mt-form mt-mascot-sheet';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-label', 'Chọn bạn đồng hành');
      el.innerHTML = `
        <div class="mt-sheet-head">
          <button type="button" class="mt-icon-btn" data-act="cancel" aria-label="Quay lại" title="Quay lại">${icons.back(18)}</button>
          <h2>Chọn bạn đồng hành</h2>
        </div>
        <div class="mt-sheet-body">
          <p class="mt-hint mt-mascot-hint">Bạn đồng hành sẽ đổi ngay trên mọi trang web, vẫn giữ nguyên vị trí.</p>
          <div class="mt-mascot-grid" role="radiogroup" aria-label="Con vật">
            ${M.list().map((m) => `
              <button type="button" role="radio" class="mt-mascot-opt" data-mascot="${m.id}" aria-checked="false">
                <span class="mt-mascot-art">${M.svg(m.id)}</span>
                <span class="mt-mascot-name">${esc(m.label)}</span>
                <span class="mt-mascot-sub">${esc(m.name)}</span>
              </button>`).join('')}
          </div>
        </div>`;
      const update = (id) => el.querySelectorAll('[data-mascot]').forEach((b) => {
        const on = b.dataset.mascot === id;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-checked', String(on));
      });
      el.addEventListener('click', async (e) => {
        if (e.target.closest('[data-act="cancel"]')) { this.closeSheet(); return; }
        const b = e.target.closest('[data-mascot]');
        if (!b) return;
        const id = b.dataset.mascot;
        update(id);
        this.setMascot(id);
        if (this.opts.onMascotChange) this.opts.onMascotChange(id);
        this.toast(`${M.info(id).full} sẽ đồng hành cùng bạn!`, 'success');
        setTimeout(() => { if (this.sheet && this.sheet.kind === 'mascot') this.closeSheet(); }, 450);
      });
      update(this.mascot);
      this._mountSheet('mascot', { el, update, focus: () => { const a = el.querySelector('.is-active'); if (a) a.focus(); } });
    }

    setFinance(entries) {
      this.finance = entries;
      this.fin.setEntries(entries);
    }

    setInfo(items) {
      this.info = items;
      this.infoView.setItems(items);
      if (this.sheet && this.sheet.ctrl.infoId && !items.some((x) => x.id === this.sheet.ctrl.infoId)) {
        this.closeSheet(true);
        this.toast('Mục này đã bị xóa.');
      }
    }

    /** Thanh "Uống nước hôm nay" (chỉ hiện khi bật nhắc uống nước hoặc hôm nay đã ghi ly nào). */
    setWater(water, settings) {
      if (water !== undefined) this.water = water;
      if (settings !== undefined) this.waterSettings = settings;
      this._renderWater();
    }

    _renderWater() {
      const W = MT.water;
      if (!W || !this.waterSettings) return;
      const info = W.todayInfo(this.water, this.waterSettings);
      const show = info.enabled || info.cups > 0;
      this.$water.hidden = !show;
      if (!show) return;
      const n = Math.max(info.goal, info.cups);
      setHtml(this.$water, `
        <span class="mt-water-ico" aria-hidden="true">💧</span>
        <div class="mt-water-main">
          <p class="mt-water-text">${info.done ? `Đủ ${info.cups} ly rồi, giỏi quá!` : `Nước hôm nay <b>${info.cups}/${info.goal}</b> ly`}</p>
          <span class="mt-water-cups" role="img" aria-label="Đã uống ${info.cups} trên ${info.goal} ly">${Array.from({ length: n }, (_, i) => `<i class="${i < info.cups ? 'is-full' : ''}"></i>`).join('')}</span>
        </div>
        <button type="button" class="mt-icon-btn mt-sm" data-act="water-minus" aria-label="Bớt 1 ly (bấm nhầm)" title="Bớt 1 ly" ${info.cups ? '' : 'disabled'}>−</button>
        <button type="button" class="mt-water-add" data-act="water-plus" title="Ghi thêm 1 ly (250 ml)">+ 1 ly</button>`);
    }

    async drinkWater(delta) {
      const res = await this.store.drinkWater(delta);
      if (!res || !res.ok) { this._fail(res); return; }
      if (delta < 0) { this.toast('Đã bớt 1 ly'); return; }
      const goal = MT.water.config(this.waterSettings).goal;
      if (res.cups === goal) {
        this.toast(`🎉 Đủ ${goal} ly nước hôm nay rồi!`, 'success', 3200);
        if (this.opts.onCompleted) this.opts.onCompleted();
      } else {
        this.toast(`💧 +1 ly · ${res.cups}/${goal}`, 'success');
      }
    }

    /** Chuyển giữa "Việc", "Thu chi" và "Thông tin". */
    setMode(mode) {
      const m = MODES.includes(mode) ? mode : 'tasks';
      if (m === this.mode && this._modeApplied) return;
      this.mode = m;
      this._modeApplied = true;
      this.el.classList.toggle('is-fin', m === 'finance');
      this.el.classList.toggle('is-info', m === 'info');
      this.el.querySelectorAll('[data-mode]').forEach((b) => {
        const on = b.dataset.mode === m;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-selected', String(on));
      });
      this.el.querySelector('[data-add-label]').textContent = MODE_INFO[m].add;
      this.el.setAttribute('aria-label', MODE_INFO[m].aria);
      if (m === 'finance') this.fin.render();
    }

    setView(view) {
      if (!S.VIEWS.includes(view) || view === this.view) return;
      this.view = view;
      this.$listWrap.scrollTop = 0;
      this.render(true);
    }

    render(force) {
      const now = Date.now();
      const key = S.dateKey(new Date(now)) + '|' + Math.floor(now / 60000);
      this.lastRenderKey = key;
      const dateText = S.formatLongDate(new Date(now));
      if (this.$date.textContent !== dateText) this.$date.textContent = dateText;
      this._renderOverview(now);
      this._renderTabs(now);
      this._renderList(now, force);
    }

    /** Gọi định kỳ: cập nhật ngày (qua nửa đêm) và trạng thái quá hạn / sắp đến hạn. */
    tick() {
      if (!this.isOpen) return;
      const now = Date.now();
      const key = S.dateKey(new Date(now)) + '|' + Math.floor(now / 60000);
      if (key !== this.lastRenderKey) {
        this.render();
        this.fin.render();
        this._renderWater(); // qua nửa đêm: về 0 ly
        if (this.sheet && this.sheet.kind === 'details') this._syncSheet();
      }
    }

    _renderOverview(now) {
      const todays = S.filterTasks(this.tasks, 'today', now);
      const st = S.computeStats(todays, now);
      const msg = st.total === 0
        ? 'Chưa có việc cho hôm nay'
        : st.completed === st.total ? 'Xong hết rồi, giỏi quá!' : `Còn ${st.pending} việc cần làm`;
      const changed = setHtml(this.$overview, `
        <div class="mt-ov-top">
          <div>
            <p class="mt-ov-label">Tiến độ hôm nay</p>
            <p class="mt-ov-msg">${esc(msg)}</p>
          </div>
          <p class="mt-ov-percent" aria-label="Hoàn thành ${st.percent} phần trăm">${st.percent}<small>%</small></p>
        </div>
        <div class="mt-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${st.percent}" aria-label="Tiến độ hoàn thành">
          <span></span>
        </div>
        <dl class="mt-stats">
          <div><dt>Tổng</dt><dd>${st.total}</dd></div>
          <div class="is-done"><dt>Đã xong</dt><dd>${st.completed}</dd></div>
          <div class="is-pending"><dt>Chưa xong</dt><dd>${st.pending}</dd></div>
          <div class="is-overdue ${st.overdue ? 'has-value' : ''}"><dt>Quá hạn</dt><dd>${st.overdue}</dd></div>
        </dl>`);
      // gán qua CSSOM (không dùng thuộc tính style inline – tránh bị CSP của website chặn)
      if (changed) this.$overview.querySelector('.mt-progress span').style.width = st.percent + '%';
    }

    _renderTabs(now) {
      const counts = S.countViews(this.tasks, now);
      setHtml(this.$tabs, S.VIEWS.map((v) => `
        <button type="button" role="tab" class="mt-tab ${v === this.view ? 'is-active' : ''} ${v === 'overdue' && counts.overdue ? 'has-alert' : ''}"
                aria-selected="${v === this.view}" data-view="${v}">
          ${VIEW_LABEL[v]}${counts[v] && COUNTED.includes(v) ? `<span class="mt-count" aria-label="${counts[v]} việc chưa xong">${counts[v]}</span>` : ''}
        </button>`).join(''));
    }

    _groups(list, now) {
      const today = S.dateKey(new Date(now));
      if (this.view === 'upcoming') {
        const map = new Map();
        list.forEach((t) => {
          if (!map.has(t.deadlineDate)) map.set(t.deadlineDate, []);
          map.get(t.deadlineDate).push(t);
        });
        return [...map].map(([d, items]) => ({ title: S.formatGroupDate(d, now), items }));
      }
      if (this.view === 'completed') {
        const map = new Map();
        list.forEach((t) => {
          const k = S.dateKey(new Date(t.completedAt));
          if (!map.has(k)) map.set(k, []);
          map.get(k).push(t);
        });
        return [...map].map(([d, items]) => ({ title: 'Hoàn thành ' + (d === today ? 'hôm nay' : S.formatGroupDate(d, now).replace(/^Ngày mai · /, '')), items }));
      }
      if (this.view === 'all') {
        const buckets = [
          ['Quá hạn', (t) => S.isOverdue(t, now)],
          ['Hôm nay', (t) => t.status === 'pending' && t.deadlineDate === today],
          ['Sắp tới', (t) => t.status === 'pending' && t.deadlineDate && t.deadlineDate > today],
          ['Không có deadline', (t) => t.status === 'pending' && !t.deadlineDate],
          ['Đã hoàn thành', (t) => t.status === 'completed']
        ];
        const used = new Set();
        return buckets.map(([title, fn]) => {
          const items = list.filter((t) => !used.has(t.id) && fn(t));
          items.forEach((t) => used.add(t.id));
          if (title === 'Đã hoàn thành') items.sort(S.compareTasks('completed'));
          return { title, items };
        }).filter((g) => g.items.length);
      }
      return [{ title: null, items: list }];
    }

    _taskHtml(t, now) {
      const done = t.status === S.STATUS.COMPLETED;
      const overdue = S.isOverdue(t, now);
      const soon = S.isDueSoon(t, now);
      const preview = notePreview(t.notes);
      const dueCls = overdue ? 'is-overdue' : soon ? 'is-soon' : '';
      return `
        <li class="mt-task mt-task-prio-${t.priority} ${done ? 'is-done' : ''} ${overdue ? 'is-overdue' : ''} ${this.busy.has(t.id) ? 'is-busy' : ''}" data-id="${esc(t.id)}">
          <label class="mt-check" title="${done ? 'Bỏ đánh dấu hoàn thành' : 'Đánh dấu hoàn thành'}">
            <input type="checkbox" data-act="toggle" ${(this.busy.has(t.id) ? this.busy.get(t.id) : done) ? 'checked' : ''} ${this.busy.has(t.id) ? 'disabled' : ''}
                   aria-label="${done ? 'Bỏ đánh dấu hoàn thành' : 'Đánh dấu hoàn thành'}: ${esc(t.title)}">
            <span class="mt-box">${icons.check(13)}</span>
          </label>
          <div class="mt-task-main">
            <div class="mt-task-top">
              <button type="button" class="mt-task-title" data-act="details" title="Xem chi tiết">${esc(t.title)}</button>
              <div class="mt-task-actions">
                <button type="button" class="mt-icon-btn mt-sm" data-act="details" aria-label="Xem chi tiết: ${esc(t.title)}" title="Xem chi tiết">${icons.eye(15)}</button>
                <button type="button" class="mt-icon-btn mt-sm" data-act="edit" aria-label="Chỉnh sửa: ${esc(t.title)}" title="Chỉnh sửa">${icons.edit(15)}</button>
                <button type="button" class="mt-icon-btn mt-sm mt-danger" data-act="delete" aria-label="Xóa: ${esc(t.title)}" title="Xóa">${icons.trash(15)}</button>
              </div>
            </div>
            <div class="mt-task-meta">
              ${t.kind === 'event' ? `<span class="mt-chip mt-chip-event">${icons.calendar(12)}Lịch hẹn</span>` : ''}
              <span class="mt-due ${dueCls}">${icons.clock(13)}${esc(S.formatDeadline(t, now))}${overdue ? ' · Quá hạn' : soon ? ' · Sắp đến hạn' : ''}</span>
              ${S.isRecurring(t) ? `<span class="mt-remind mt-repeat-ico" title="${esc(S.repeatLabel(t.repeat, t.repeatAnchor))}" aria-label="Lặp lại: ${esc(S.repeatLabel(t.repeat, t.repeatAnchor))}">${icons.repeat(13)}</span>` : ''}
              ${!done && t.remindBefore !== null ? `<span class="mt-remind" title="Nhắc: ${esc(S.remindLabel(t.remindBefore))}" aria-label="Có nhắc nhở: ${esc(S.remindLabel(t.remindBefore))}">${icons.bell(13)}</span>` : ''}
              <span class="mt-chip mt-prio-${t.priority}"><i class="mt-dot"></i>${esc(S.PRIORITY_LABEL[t.priority])}</span>
              <span class="mt-chip ${done ? 'mt-chip-done' : 'mt-chip-pending'}">${done ? 'Đã hoàn thành' : 'Chưa hoàn thành'}</span>
            </div>
            ${t.kind === 'event' && t.location ? `<p class="mt-location">${icons.pin(12)}<span>${esc(t.location)}</span></p>` : ''}
            ${done ? `<p class="mt-done-at">${icons.check(12)} Đã hoàn thành lúc ${esc(S.formatDateTime(t.completedAt))}</p>` : ''}
            ${preview ? `<p class="mt-task-note">${esc(preview)}</p>` : ''}
          </div>
        </li>`;
    }

    _renderList(now, force) {
      const list = S.filterTasks(this.tasks, this.view, now);
      const scroll = this.$listWrap.scrollTop;
      if (!list.length) {
        const [a, b] = EMPTY[this.view];
        setHtml(this.$list, `
          <div class="mt-empty">
            <div class="mt-empty-art" aria-hidden="true">${icons.paw(26)}</div>
            <p class="mt-empty-title">${esc(a)}</p>
            <p class="mt-empty-sub">${esc(b)}</p>
          </div>`);
        return;
      }
      const changed = setHtml(this.$list, this._groups(list, now).map((g) => `
        ${g.title ? `<h3 class="mt-group">${esc(g.title)} <span>${g.items.length}</span></h3>` : ''}
        <ul class="mt-tasks">${g.items.map((t) => this._taskHtml(t, now)).join('')}</ul>`).join(''));
      if (changed && !force) this.$listWrap.scrollTop = scroll;
    }

    /* ======================= hành động ======================= */

    _find(id) { return this.tasks.find((t) => t.id === id); }

    _fail(res) {
      this.toast((res && res.error) || 'Đã xảy ra lỗi, vui lòng thử lại.', 'error', 4200);
    }

    async toggle(task, completed) {
      if (!task || this.busy.has(task.id)) return;
      this.busy.set(task.id, !!completed);
      this.render();
      const res = await this.store.setCompleted(task.id, completed);
      this.busy.delete(task.id);
      if (!res.ok) { this._fail(res); this.render(); return; }
      // storage.onChanged sẽ cập nhật danh sách; render lại phòng khi không có thay đổi
      this.render();
      if (completed && res.recurring && res.series) {
        this.toast(`Đã xong lần này! Lần tới: ${S.formatDeadline(res.series)}`, 'success', 3600);
        if (this.opts.onCompleted) this.opts.onCompleted(res.task);
      } else if (completed) {
        this.toast('Hoàn thành lúc ' + S.formatDateTime(res.task.completedAt), 'success');
        if (this.opts.onCompleted) this.opts.onCompleted(res.task);
      } else {
        this.toast('Đã chuyển về chưa hoàn thành');
      }
    }

    async remove(task) {
      if (!task) return;
      const ok = await confirmDialog(this.el, {
        title: 'Xóa công việc?',
        message: `"${task.title}" sẽ bị xóa vĩnh viễn và không thể khôi phục.`,
        confirmText: 'Xóa',
        cancelText: 'Hủy',
        danger: true
      });
      if (!ok) return;
      const res = await this.store.deleteTask(task.id);
      if (!res.ok) { this._fail(res); return; }
      if (this.sheet && this.sheet.ctrl.taskId === task.id) this.closeSheet(true);
      this.toast('Đã xóa công việc');
    }

    async removeEntry(entry) {
      if (!entry) return;
      const F = MT.finance;
      const c = F.categoryOf(entry.type, entry.category);
      const ok = await confirmDialog(this.el, {
        title: entry.type === 'income' ? 'Xóa khoản thu?' : 'Xóa khoản chi?',
        message: `${c.label} · ${F.formatMoney(entry.amount)}${entry.note ? ' · ' + entry.note : ''} sẽ bị xóa.`,
        confirmText: 'Xóa',
        cancelText: 'Hủy',
        danger: true
      });
      if (!ok) return;
      const res = await this.store.deleteEntry(entry.id);
      if (!res.ok) { this._fail(res); return; }
      if (this.sheet && this.sheet.ctrl.entryId === entry.id) this.closeSheet(true);
      this.toast('Đã xóa');
    }

    async removeInfo(item) {
      if (!item) return;
      const ok = await confirmDialog(this.el, {
        title: 'Xóa thông tin?',
        message: `“${item.label}” sẽ bị xóa khỏi danh sách.`,
        confirmText: 'Xóa',
        cancelText: 'Hủy',
        danger: true
      });
      if (!ok) return;
      const res = await this.store.deleteInfo(item.id);
      if (!res.ok) { this._fail(res); return; }
      if (this.sheet && this.sheet.ctrl.infoId === item.id) this.closeSheet(true);
      this.toast('Đã xóa');
    }

    openInfoForm(item, label) {
      const isEdit = !!item;
      const ctrl = MT.createInfoForm({
        item,
        label,
        onCancel: () => this.closeSheet(),
        onDelete: (it) => this.removeInfo(this.info.find((x) => x.id === it.id) || it),
        onSubmit: async (data) => {
          const res = isEdit ? await this.store.updateInfo(item.id, data) : await this.store.createInfo(data);
          if (!res.ok) {
            if (!res.errors) this._fail(res);
            return res;
          }
          this.closeSheet(true);
          this.toast(isEdit ? 'Đã lưu thay đổi' : `Đã lưu “${res.item.label}”. Bấm vào là chép được ngay!`, 'success', 3200);
          return res;
        }
      });
      this._mountSheet('form', ctrl);
    }

    openFinanceForm(entry) {
      const F = MT.finance;
      const isEdit = !!entry;
      const ctrl = MT.createFinanceForm({
        entry,
        type: this.fin.view === 'income' ? 'income' : 'expense',
        onCancel: () => this.closeSheet(),
        onDelete: (e) => this.removeEntry(this.finance.find((x) => x.id === e.id) || e),
        onSubmit: async (data) => {
          const res = isEdit ? await this.store.updateEntry(entry.id, data) : await this.store.createEntry(data);
          if (!res.ok) {
            if (!res.errors) this._fail(res);
            return res;
          }
          // hiện tháng có khoản vừa lưu để người dùng thấy ngay
          this.fin.setMonth(F.monthOf(res.entry.date));
          if (this.fin.view !== 'all' && this.fin.view !== 'category' && this.fin.view !== res.entry.type) this.fin.setView('all');
          this.closeSheet(true);
          this.toast(isEdit ? 'Đã lưu thay đổi' : `Đã ghi ${res.entry.type === 'income' ? '+' : '−'}${F.formatMoney(res.entry.amount)}`, 'success');
          return res;
        }
      });
      this._mountSheet('form', ctrl);
    }

    /* ======================= sheet: form & chi tiết ======================= */

    _mountSheet(kind, ctrl) {
      this.$sheet.innerHTML = '';
      this.$sheet.appendChild(ctrl.el);
      this.sheet = { kind, ctrl };
      this.$sheet.classList.add('is-open');
      this.$sheet.setAttribute('aria-hidden', 'false');
      this.el.classList.add('has-sheet');
      requestAnimationFrame(() => ctrl.focus && ctrl.focus());
    }

    async closeSheet(force) {
      if (!this.sheet) return true;
      if (!force && this.sheet.kind === 'form' && this.sheet.ctrl.isDirty()) {
        const ok = await confirmDialog(this.el, {
          title: 'Bỏ thay đổi?',
          message: 'Nội dung bạn vừa nhập chưa được lưu.',
          confirmText: 'Bỏ thay đổi',
          cancelText: 'Tiếp tục sửa',
          danger: true
        });
        if (!ok) return false;
      }
      const back = this.sheet.returnTo;
      this.sheet = null;
      this.$sheet.classList.remove('is-open');
      this.$sheet.setAttribute('aria-hidden', 'true');
      this.el.classList.remove('has-sheet');
      setTimeout(() => { if (!this.sheet) this.$sheet.innerHTML = ''; }, 220);
      if (back) this.openDetails(back);
      else this.el.focus({ preventScroll: true });
      return true;
    }

    openForm(task, returnToDetails, draft) {
      const isEdit = !!task;
      const ctrl = MT.createTaskForm({
        task,
        draft,
        onCancel: () => this.closeSheet(),
        onSubmit: async (data) => {
          const res = isEdit ? await this.store.updateTask(task.id, data) : await this.store.createTask(data);
          if (!res.ok) {
            if (!res.errors) this._fail(res);
            return res;
          }
          if (!isEdit) {
            // chuyển sang chế độ xem có chứa công việc mới để người dùng thấy ngay
            if (!S.inView(res.task, this.view)) this._setViewAndNotify(S.inView(res.task, 'today') ? 'today' : 'upcoming');
          }
          this.closeSheet(true);
          this.toast(isEdit ? 'Đã lưu thay đổi' : 'Đã thêm công việc mới', 'success');
          return res;
        }
      });
      this._mountSheet('form', ctrl);
      if (returnToDetails && task) this.sheet.returnTo = task.id;
    }

    openDetails(id) {
      const task = this._find(id);
      if (!task) { this.toast('Công việc không còn tồn tại.', 'error'); return; }
      const ctrl = MT.createTaskDetails({
        task,
        onClose: () => this.closeSheet(),
        onEdit: (t) => this.openForm(this._find(t.id) || t, true),
        onDelete: (t) => this.remove(this._find(t.id) || t),
        onToggle: (t, completed) => this.toggle(this._find(t.id) || t, completed),
        onSkip: async (t) => {
          const res = await this.store.skipOccurrence(t.id);
          if (!res.ok) { this._fail(res); return; }
          this.toast(`Đã bỏ qua. Lần tới: ${S.formatDeadline(res.task)}`, 'success', 3600);
        }
      });
      this._mountSheet('details', ctrl);
    }

    /** Đồng bộ sheet đang mở khi dữ liệu thay đổi (kể cả từ tab khác). */
    _syncSheet() {
      if (!this.sheet || this.sheet.kind !== 'details') return;
      const t = this._find(this.sheet.ctrl.taskId);
      if (!t) { this.closeSheet(true); this.toast('Công việc này đã bị xóa.'); return; }
      this.sheet.ctrl.update(t);
    }

    _setViewAndNotify(view) {
      this.setView(view);
      if (this.opts.onViewChange) this.opts.onViewChange(view);
    }

    /* ======================= mở / đóng & định vị ======================= */

    /** @param {boolean} takeFocus – chỉ lấy focus khi người dùng chủ động mở (không giành focus của website khi tải trang) */
    open(takeFocus = true) {
      if (this.isOpen) return;
      this.isOpen = true;
      this.render(true);
      this.fin.render();
      this.reposition();
      this.el.classList.add('is-open');
      if (takeFocus) this.el.focus({ preventScroll: true });
    }

    close() {
      if (!this.isOpen) return;
      this.isOpen = false;
      this.el.classList.remove('is-open');
      // không bỏ dở biểu mẫu: chỉ ẩn bảng, nội dung đang nhập vẫn còn khi mở lại
    }

    /** Đặt bảng gần mèo nhưng luôn nằm trọn trong màn hình. */
    reposition() {
      const vw = document.documentElement.clientWidth || window.innerWidth;
      const vh = document.documentElement.clientHeight || window.innerHeight;
      const W = Math.min(PANEL_W, vw - EDGE * 2);
      const H = Math.min(PANEL_H, vh - EDGE * 2);
      const c = this.opts.getCatRect();
      const catOnRight = c.left + c.width / 2 >= vw / 2;
      const clampX = (x) => Math.min(vw - W - EDGE, Math.max(EDGE, x));
      const clampY = (y) => Math.min(vh - H - EDGE, Math.max(EDGE, y));
      let left, top;

      if (c.top - GAP - EDGE >= H) {               // phía trên mèo
        top = c.top - GAP - H;
        left = clampX(catOnRight ? c.right - W : c.left);
      } else if (vh - c.bottom - GAP - EDGE >= H) { // phía dưới mèo
        top = c.bottom + GAP;
        left = clampX(catOnRight ? c.right - W : c.left);
      } else {                                      // bên cạnh mèo
        top = clampY(c.top + c.height / 2 - H / 2);
        left = clampX(catOnRight ? c.left - GAP - W : c.right + GAP);
      }
      const s = this.el.style;
      s.width = W + 'px';
      s.height = H + 'px';
      s.left = Math.round(left) + 'px';
      s.top = Math.round(top) + 'px';
      const ox = Math.min(W, Math.max(0, c.left + c.width / 2 - left));
      const oy = Math.min(H, Math.max(0, c.top + c.height / 2 - top));
      s.transformOrigin = `${Math.round(ox)}px ${Math.round(oy)}px`;
    }

    /* ======================= sự kiện ======================= */

    _bind() {
      this.el.addEventListener('click', (e) => {
        const tab = e.target.closest('[data-view]');
        if (tab) { this._setViewAndNotify(tab.dataset.view); return; }
        const modeBtn = e.target.closest('[data-mode]');
        if (modeBtn) {
          this.setMode(modeBtn.dataset.mode);
          if (this.opts.onModeChange) this.opts.onModeChange(this.mode);
          return;
        }
        const act = e.target.closest('[data-act]');
        if (!act || this.$sheet.contains(act)) return;
        const li = act.closest('[data-id]');
        const task = li ? this._find(li.dataset.id) : null;
        switch (act.dataset.act) {
          case 'close': this.opts.onClose(); break;
          case 'mascot': this.openMascotPicker(); break;
          case 'water-plus': this.drinkWater(1); break;
          case 'water-minus': this.drinkWater(-1); break;
          case 'add':
            if (this.mode === 'finance') this.openFinanceForm(null);
            else if (this.mode === 'info') this.openInfoForm(null);
            else this.openForm(null);
            break;
          case 'details': if (task) this.openDetails(task.id); break;
          case 'edit': if (task) this.openForm(task); break;
          case 'delete': if (task) this.remove(task); break;
          default: break;
        }
      });

      this.el.addEventListener('change', (e) => {
        const cb = e.target.closest('input[data-act="toggle"]');
        if (!cb) return;
        const li = cb.closest('[data-id]');
        const task = li && this._find(li.dataset.id);
        if (task) this.toggle(task, cb.checked);
      });

      this.el.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        if (this.el.querySelector('.mt-dialog-backdrop')) return; // hộp thoại tự xử lý
        e.preventDefault();
        if (this.sheet) this.closeSheet();
        else this.opts.onClose();
      });

      // Bàn phím trên tab chế độ xem: mũi tên trái/phải
      this.$tabs.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const i = S.VIEWS.indexOf(this.view);
        const next = S.VIEWS[(i + (e.key === 'ArrowRight' ? 1 : S.VIEWS.length - 1)) % S.VIEWS.length];
        this._setViewAndNotify(next);
        const btn = this.$tabs.querySelector(`[data-view="${next}"]`);
        if (btn) btn.focus();
      });
    }
  }

  root.MeowTask.Dashboard = Dashboard;
})(typeof globalThis !== 'undefined' ? globalThis : this);
