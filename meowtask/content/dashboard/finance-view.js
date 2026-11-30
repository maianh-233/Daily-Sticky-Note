/*
 * MeowTask – chế độ "Tài chính" trong bảng: tổng kết tháng (thu / chi / còn lại), danh sách khoản thu chi
 * theo ngày, chi tiêu theo danh mục, và biểu mẫu thêm / sửa khoản.
 */
(function (root) {
  'use strict';
  const MT = root.MeowTask;
  const S = MT.schema;
  const F = MT.finance;
  const { esc, icons } = MT.ui;

  const FIN_VIEWS = ['all', 'expense', 'income', 'category'];
  const FIN_VIEW_LABEL = { all: 'Tất cả', expense: 'Khoản chi', income: 'Khoản thu', category: 'Theo danh mục' };
  const WEEKDAY_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

  function setHtml(el, html) {
    if (el.__mtHtml === html) return false;
    el.__mtHtml = html;
    el.innerHTML = html;
    return true;
  }

  function dayLabel(dateKey, now) {
    const today = S.dateKey(new Date(now));
    const y = new Date(now); y.setDate(y.getDate() - 1);
    const [yy, mm, dd] = dateKey.split('-').map(Number);
    const wd = WEEKDAY_SHORT[new Date(yy, mm - 1, dd).getDay()];
    const base = `${wd}, ${S.pad(dd)}/${S.pad(mm)}`;
    if (dateKey === today) return 'Hôm nay · ' + base;
    if (dateKey === S.dateKey(y)) return 'Hôm qua · ' + base;
    return base;
  }

  class FinanceView {
    /**
     * @param {HTMLElement} container
     * @param {{onEdit: (entry) => void, onDelete: (entry) => void, onViewChange: (view) => void}} opts
     */
    constructor(container, opts) {
      this.opts = opts;
      this.entries = [];
      this.view = 'all';
      this.month = F.monthKey(new Date());
      const el = document.createElement('div');
      el.className = 'mt-fin';
      el.innerHTML = `
        <section class="mt-fin-card" aria-label="Tổng kết tháng"></section>
        <nav class="mt-tabs mt-fin-tabs" role="tablist" aria-label="Xem thu chi"></nav>
        <div class="mt-list-wrap"><div class="mt-list mt-fin-list"></div></div>`;
      container.appendChild(el);
      this.el = el;
      this.$card = el.querySelector('.mt-fin-card');
      this.$tabs = el.querySelector('.mt-fin-tabs');
      this.$wrap = el.querySelector('.mt-list-wrap');
      this.$list = el.querySelector('.mt-fin-list');
      this._bind();
    }

    setEntries(list) { this.entries = list; this.render(); }

    setView(v) {
      if (!FIN_VIEWS.includes(v) || v === this.view) return;
      this.view = v;
      this.$wrap.scrollTop = 0;
      this.render();
    }

    setMonth(mk) {
      if (mk === this.month) return;
      this.month = mk;
      this.$wrap.scrollTop = 0;
      this.render();
    }

    render() {
      const now = Date.now();
      const sum = F.summarizeMonth(this.entries, this.month);
      this._renderCard(sum, now);
      setHtml(this.$tabs, FIN_VIEWS.map((v) => `
        <button type="button" role="tab" class="mt-tab ${v === this.view ? 'is-active' : ''}" aria-selected="${v === this.view}" data-fview="${v}">${FIN_VIEW_LABEL[v]}</button>`).join(''));
      if (this.view === 'category') this._renderCategories(sum);
      else this._renderList(now);
    }

    _renderCard(sum, now) {
      const thisMonth = F.monthKey(new Date(now));
      const isCurrent = this.month === thisMonth;
      const today = S.dateKey(new Date(now));
      const todaySpent = isCurrent
        ? this.entries.filter((e) => e.date === today && e.type === 'expense').reduce((a, e) => a + e.amount, 0)
        : 0;
      setHtml(this.$card, `
        <div class="mt-fin-month">
          <button type="button" class="mt-icon-btn mt-sm" data-fact="prev" aria-label="Tháng trước" title="Tháng trước">${icons.back(15)}</button>
          <p class="mt-fin-month-label">${esc(F.monthLabel(this.month))}</p>
          <button type="button" class="mt-icon-btn mt-sm mt-flip" data-fact="next" aria-label="Tháng sau" title="Tháng sau" ${this.month >= thisMonth ? 'disabled' : ''}>${icons.back(15)}</button>
          ${isCurrent ? '' : '<button type="button" class="mt-chip-btn mt-fin-now" data-fact="now">Tháng này</button>'}
        </div>
        <p class="mt-fin-balance-label">Còn lại</p>
        <p class="mt-fin-balance ${sum.balance < 0 ? 'is-neg' : ''}">${esc(F.formatMoney(sum.balance))}</p>
        <dl class="mt-fin-sums">
          <div class="is-income"><dt>${icons.arrowDown(13)} Thu</dt><dd>${esc(F.formatMoney(sum.income))}</dd></div>
          <div class="is-expense"><dt>${icons.arrowUp(13)} Chi</dt><dd>${esc(F.formatMoney(sum.expense))}</dd></div>
        </dl>
        ${isCurrent ? `<p class="mt-fin-today">Hôm nay đã chi <b>${esc(F.formatMoney(todaySpent))}</b></p>` : ''}`);
    }

    _entryHtml(e) {
      const c = F.categoryOf(e.type, e.category);
      const sign = e.type === 'income' ? '+' : '−';
      return `
        <li class="mt-fin-item" data-fid="${esc(e.id)}">
          <button type="button" class="mt-fin-item-main" data-fact="edit" aria-label="Sửa: ${esc(c.label)} ${esc(F.formatMoney(e.amount))}${e.note ? ', ' + esc(e.note) : ''}">
            <span class="mt-fin-dot" data-color="${esc(c.color)}"></span>
            <span class="mt-fin-text">
              <span class="mt-fin-cat">${esc(c.label)}</span>
              ${e.note ? `<span class="mt-fin-note">${esc(e.note)}</span>` : ''}
            </span>
            <span class="mt-fin-amount is-${e.type}">${sign}${esc(F.formatMoney(e.amount))}</span>
          </button>
          <button type="button" class="mt-icon-btn mt-sm mt-danger mt-fin-del" data-fact="delete" aria-label="Xóa khoản ${esc(c.label)} ${esc(F.formatMoney(e.amount))}" title="Xóa">${icons.trash(14)}</button>
        </li>`;
    }

    _renderList(now) {
      let list = F.entriesInMonth(this.entries, this.month);
      if (this.view !== 'all') list = list.filter((e) => e.type === this.view);
      if (!list.length) {
        const sub = this.view === 'income' ? 'Ghi lại lương, thưởng hay tiền được cho nhé.' : 'Bấm "Thêm khoản thu / chi" để ghi khoản đầu tiên.';
        setHtml(this.$list, `
          <div class="mt-empty">
            <div class="mt-empty-art" aria-hidden="true">${icons.wallet(26)}</div>
            <p class="mt-empty-title">${this.view === 'income' ? 'Chưa có khoản thu nào' : this.view === 'expense' ? 'Chưa có khoản chi nào' : 'Chưa có khoản thu chi nào'} trong ${esc(F.monthLabel(this.month).toLowerCase())}.</p>
            <p class="mt-empty-sub">${esc(sub)}</p>
          </div>`);
        return;
      }
      const html = F.groupByDate(list).map((g) => {
        const tot = [g.income ? '+' + F.formatShort(g.income) : '', g.expense ? '−' + F.formatShort(g.expense) : ''].filter(Boolean).join(' · ');
        return `<h3 class="mt-group">${esc(dayLabel(g.date, now))} <span>${esc(tot)}</span></h3>
          <ul class="mt-fin-items">${g.items.map((e) => this._entryHtml(e)).join('')}</ul>`;
      }).join('');
      if (setHtml(this.$list, html)) this._paintDots();
    }

    _renderCategories(sum) {
      const block = (type, title) => {
        const rows = sum.byCategory[type];
        if (!rows.length) return '';
        return `<h3 class="mt-group">${esc(title)} <span>${esc(F.formatMoney(sum[type]))}</span></h3>
          <ul class="mt-fin-cats">${rows.map((r) => `
            <li class="mt-fin-catrow">
              <div class="mt-fin-catrow-top">
                <span class="mt-fin-dot" data-color="${esc(r.color)}"></span>
                <span class="mt-fin-cat">${esc(r.label)}</span>
                <span class="mt-fin-count">${r.count} lần</span>
                <span class="mt-fin-catamt">${esc(F.formatMoney(r.total))}</span>
              </div>
              <div class="mt-fin-bar" role="img" aria-label="${esc(r.label)}: ${r.percent}%"><span data-color="${esc(r.color)}" data-w="${r.percent}"></span></div>
              <span class="mt-fin-pct">${r.percent}%</span>
            </li>`).join('')}
          </ul>`;
      };
      const html = block('expense', 'Chi tiêu theo danh mục') + block('income', 'Thu nhập theo nguồn');
      if (!html) {
        setHtml(this.$list, `
          <div class="mt-empty">
            <div class="mt-empty-art" aria-hidden="true">${icons.wallet(26)}</div>
            <p class="mt-empty-title">Chưa có dữ liệu trong ${esc(F.monthLabel(this.month).toLowerCase())}.</p>
            <p class="mt-empty-sub">Khi bạn ghi thu chi, mèo sẽ tổng hợp theo từng danh mục ở đây.</p>
          </div>`);
        return;
      }
      if (setHtml(this.$list, html)) this._paintDots();
    }

    /** Màu & độ rộng gán qua CSSOM (không dùng style inline – tránh bị CSP của website chặn). */
    _paintDots() {
      this.$list.querySelectorAll('[data-color]').forEach((n) => { n.style.background = n.dataset.color; });
      this.$list.querySelectorAll('[data-w]').forEach((n) => { n.style.width = Math.max(2, Number(n.dataset.w)) + '%'; });
    }

    _bind() {
      this.el.addEventListener('click', (e) => {
        const tab = e.target.closest('[data-fview]');
        if (tab) { this.setView(tab.dataset.fview); if (this.opts.onViewChange) this.opts.onViewChange(this.view); return; }
        const act = e.target.closest('[data-fact]');
        if (!act) return;
        const li = act.closest('[data-fid]');
        const entry = li ? this.entries.find((x) => x.id === li.dataset.fid) : null;
        switch (act.dataset.fact) {
          case 'prev': this.setMonth(F.shiftMonth(this.month, -1)); break;
          case 'next': this.setMonth(F.shiftMonth(this.month, 1)); break;
          case 'now': this.setMonth(F.monthKey(new Date())); break;
          case 'edit': if (entry) this.opts.onEdit(entry); break;
          case 'delete': if (entry) this.opts.onDelete(entry); break;
          default: break;
        }
      });
      this.$tabs.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const i = FIN_VIEWS.indexOf(this.view);
        const next = FIN_VIEWS[(i + (e.key === 'ArrowRight' ? 1 : FIN_VIEWS.length - 1)) % FIN_VIEWS.length];
        this.setView(next);
        if (this.opts.onViewChange) this.opts.onViewChange(next);
        const btn = this.$tabs.querySelector(`[data-fview="${next}"]`);
        if (btn) btn.focus();
      });
    }
  }

  /* ======================= biểu mẫu thêm / sửa ======================= */

  const QUICK_AMOUNTS = [20000, 50000, 100000, 200000, 500000];

  /**
   * @param {{entry?: object, type?: string, onSubmit: (data) => Promise<object>, onCancel: () => void, onDelete?: (entry) => void}} opts
   */
  function createFinanceForm(opts) {
    const entry = opts.entry || null;
    const isEdit = !!entry;
    const today = S.dateKey(new Date());
    const yesterday = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return S.dateKey(d); })();
    const init = {
      type: entry ? entry.type : opts.type || 'expense',
      amount: entry ? F.formatMoney(entry.amount, false) : '',
      category: entry ? entry.category : null,
      date: entry ? entry.date : today,
      note: entry ? entry.note : ''
    };

    const el = document.createElement('form');
    el.className = 'mt-form mt-fin-form';
    el.noValidate = true;
    el.innerHTML = `
      <div class="mt-sheet-head">
        <button type="button" class="mt-icon-btn" data-act="cancel" aria-label="Quay lại" title="Quay lại">${icons.back(18)}</button>
        <h2></h2>
      </div>
      <div class="mt-sheet-body">
        <fieldset class="mt-field mt-fieldset">
          <legend class="mt-sr-only">Loại</legend>
          <div class="mt-segs mt-fin-types">
            ${F.TYPES.map((t) => `
              <label class="mt-seg mt-seg-${t}">
                <input type="radio" name="type" value="${t}" ${init.type === t ? 'checked' : ''}>
                <span>${t === 'income' ? icons.arrowDown(15) : icons.arrowUp(15)}${t === 'income' ? 'Khoản thu' : 'Khoản chi'}</span>
              </label>`).join('')}
          </div>
        </fieldset>

        <div class="mt-field">
          <label for="mt-fin-amount">Số tiền <span class="mt-req" aria-hidden="true">*</span></label>
          <div class="mt-fin-amount-box">
            <input id="mt-fin-amount" name="amount" type="text" inputmode="decimal" autocomplete="off" maxlength="24"
                   placeholder="Ví dụ: 45000, 45k, 1tr5" value="${esc(init.amount)}" required aria-required="true" aria-describedby="mt-fin-amount-preview">
            <span class="mt-fin-unit" aria-hidden="true">đ</span>
          </div>
          <p class="mt-hint" id="mt-fin-amount-preview" aria-live="polite"></p>
          <div class="mt-quick">
            ${QUICK_AMOUNTS.map((a) => `<button type="button" class="mt-chip-btn" data-amt="${a}">${F.formatShort(a)}</button>`).join('')}
          </div>
          <p class="mt-error" data-err="amount" role="alert"></p>
        </div>

        <fieldset class="mt-field mt-fieldset">
          <legend>Danh mục</legend>
          <div class="mt-fin-catpick" data-cats></div>
        </fieldset>

        <div class="mt-field">
          <span class="mt-label">Ngày</span>
          <div class="mt-quick">
            <button type="button" class="mt-chip-btn" data-day="${today}">Hôm nay</button>
            <button type="button" class="mt-chip-btn" data-day="${yesterday}">Hôm qua</button>
          </div>
          <input id="mt-fin-date" name="date" type="date" value="${esc(init.date)}" max="2100-12-31" aria-label="Ngày">
          <p class="mt-error" data-err="date" role="alert"></p>
        </div>

        <div class="mt-field">
          <label for="mt-fin-note">Ghi chú <span class="mt-optional">(không bắt buộc)</span></label>
          <input id="mt-fin-note" name="note" type="text" maxlength="${F.NOTE_MAX}" autocomplete="off"
                 placeholder="Ví dụ: Cơm trưa với team" value="${esc(init.note)}">
          <p class="mt-error" data-err="note" role="alert"></p>
        </div>

        ${isEdit ? `<p class="mt-meta-line">Ghi lúc ${esc(S.formatDateTime(entry.createdAt))}${entry.updatedAt !== entry.createdAt ? ' · Sửa ' + esc(S.formatDateTime(entry.updatedAt)) : ''}</p>` : ''}
      </div>
      <div class="mt-sheet-foot">
        ${isEdit ? `<button type="button" class="mt-btn mt-btn-ghost mt-btn-danger-text" data-act="fin-delete">${icons.trash(15)}<span>Xóa</span></button>` : ''}
        <button type="button" class="mt-btn mt-btn-ghost" data-act="cancel">Hủy</button>
        <button type="submit" class="mt-btn mt-btn-primary" data-act="save">${icons.check(16)}<span>${isEdit ? 'Lưu thay đổi' : 'Lưu'}</span></button>
      </div>`;

    const $ = (sel) => el.querySelector(sel);
    const fAmount = $('#mt-fin-amount'), fDate = $('#mt-fin-date'), fNote = $('#mt-fin-note');
    const $cats = $('[data-cats]'), $preview = $('#mt-fin-amount-preview');
    const saveBtn = $('[data-act="save"]');
    let saving = false;
    let category = init.category;

    const typeNow = () => (el.querySelector('input[name="type"]:checked') || {}).value || 'expense';
    const read = () => ({ type: typeNow(), amount: fAmount.value, category: category || F.CATEGORIES[typeNow()][0].id, date: fDate.value, note: fNote.value });

    const renderCats = () => {
      const t = typeNow();
      const list = F.CATEGORIES[t];
      if (!list.some((c) => c.id === category)) category = list[0].id;
      $cats.innerHTML = list.map((c) => `
        <label class="mt-fin-catopt">
          <input type="radio" name="category" value="${c.id}" ${c.id === category ? 'checked' : ''}>
          <span><i class="mt-fin-dot" data-color="${esc(c.color)}"></i>${esc(c.label)}</span>
        </label>`).join('');
      $cats.querySelectorAll('[data-color]').forEach((n) => { n.style.background = n.dataset.color; });
    };

    const syncType = () => {
      const t = typeNow();
      $('h2').textContent = (isEdit ? 'Sửa ' : 'Thêm ') + (t === 'income' ? 'khoản thu' : 'khoản chi');
      el.setAttribute('aria-label', $('h2').textContent);
      el.classList.toggle('is-income', t === 'income');
      renderCats();
    };

    const syncAmount = () => {
      const v = F.parseAmount(fAmount.value);
      $preview.textContent = !fAmount.value.trim() ? 'Gõ tắt được: 45k = 45.000 đ · 1tr5 = 1.500.000 đ'
        : v === null ? 'Chưa hiểu số tiền này.' : '= ' + F.formatMoney(v);
      $preview.classList.toggle('is-bad', !!fAmount.value.trim() && v === null);
      el.querySelectorAll('[data-amt]').forEach((b) => b.classList.toggle('is-active', Number(b.dataset.amt) === v));
    };

    const syncDate = () => {
      el.querySelectorAll('[data-day]').forEach((b) => b.classList.toggle('is-active', b.dataset.day === fDate.value));
    };

    const showErrors = (errors) => {
      el.querySelectorAll('[data-err]').forEach((p) => {
        const msg = (errors && errors[p.dataset.err]) || '';
        p.textContent = msg;
        const input = el.querySelector(`[name="${p.dataset.err}"]`);
        if (input) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
      });
      const k = errors && Object.keys(errors)[0];
      const first = k && el.querySelector(`[name="${k}"]`);
      if (first) first.focus();
    };

    el.addEventListener('click', (e) => {
      const amt = e.target.closest('[data-amt]');
      if (amt) { fAmount.value = F.formatMoney(Number(amt.dataset.amt), false); syncAmount(); showErrors({}); return; }
      const day = e.target.closest('[data-day]');
      if (day) { fDate.value = day.dataset.day; syncDate(); return; }
      if (e.target.closest('[data-act="cancel"]')) { opts.onCancel(); return; }
      if (e.target.closest('[data-act="fin-delete"]') && opts.onDelete) opts.onDelete(entry);
    });
    el.addEventListener('change', (e) => {
      if (e.target.name === 'type') syncType();
      if (e.target.name === 'category') category = e.target.value;
    });
    fAmount.addEventListener('input', () => { syncAmount(); if (F.parseAmount(fAmount.value) !== null) showErrors({}); });
    fAmount.addEventListener('blur', () => { const v = F.parseAmount(fAmount.value); if (v !== null) { fAmount.value = F.formatMoney(v, false); syncAmount(); } });
    fDate.addEventListener('input', syncDate);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); el.requestSubmit(); }
    });

    el.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (saving) return;
      const v = F.validateEntry(read());
      if (!v.ok) { showErrors(v.errors); return; }
      showErrors({});
      saving = true;
      saveBtn.disabled = true;
      let res;
      try { res = await opts.onSubmit(v.value); } catch (err) { res = { ok: false, error: String(err && err.message) }; }
      saving = false;
      saveBtn.disabled = false;
      if (res && !res.ok && res.errors) showErrors(res.errors);
    });

    syncType();
    syncAmount();
    syncDate();
    const snapshot = JSON.stringify(read());
    return {
      el,
      entryId: entry ? entry.id : null,
      isDirty: () => JSON.stringify(read()) !== snapshot,
      focus: () => { fAmount.focus(); fAmount.select(); }
    };
  }

  MT.FinanceView = FinanceView;
  MT.FIN_VIEWS = FIN_VIEWS;
  MT.createFinanceForm = createFinanceForm;
})(typeof globalThis !== 'undefined' ? globalThis : this);
