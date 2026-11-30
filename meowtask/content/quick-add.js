/*
 * MeowTask – thanh "Thêm nhanh" (mở bằng phím tắt Alt+M hoặc nút ⚡ trên bảng).
 * Gõ câu tự nhiên → xem trước các nhãn đã hiểu → Enter lưu, Ctrl+Enter mở form đầy đủ, Esc đóng.
 */
(function (root) {
  'use strict';
  const MT = root.MeowTask;
  const { esc } = MT.ui;

  const EXAMPLES = [
    'Tiếp khách ABC mai 9h @Nhà hàng Sen',
    'Gửi báo giá thứ 6 3h chiều !cao',
    'Họp giao ban hằng tuần thứ 2 8h30',
    'Sinh nhật mẹ 15/3 hằng năm',
    'Đóng tiền nhà ngày 5 hằng tháng'
  ];

  class QuickAdd {
    /**
     * @param {HTMLElement} container
     * @param {{store, onAdded?: Function, onOpenForm?: Function}} opts
     */
    constructor(container, opts) {
      this.opts = opts;
      this.isOpen = false;
      this.saving = false;
      this.prevFocus = null;
      const el = (this.el = document.createElement('div'));
      el.className = 'mt-qa';
      el.hidden = true;
      el.innerHTML = `
        <div class="mt-qa-backdrop" data-act="close"></div>
        <div class="mt-qa-box" role="dialog" aria-modal="true" aria-label="Thêm nhanh công việc hoặc lịch hẹn">
          <div class="mt-qa-row">
            <span class="mt-qa-ico" aria-hidden="true">⚡</span>
            <input class="mt-qa-input" type="text" maxlength="400" autocomplete="off" spellcheck="false"
                   aria-label="Thêm nhanh" aria-describedby="mt-qa-chips mt-qa-help">
            <button type="button" class="mt-qa-save" data-act="save" title="Lưu (Enter)">Lưu</button>
          </div>
          <div class="mt-qa-chips" id="mt-qa-chips" aria-live="polite"></div>
          <div class="mt-qa-help" id="mt-qa-help">
            <span><kbd>Enter</kbd> lưu</span>
            <span><kbd>Ctrl</kbd>+<kbd>Enter</kbd> mở form chi tiết</span>
            <span><kbd>Esc</kbd> đóng</span>
            <button type="button" class="mt-qa-tips-btn" data-act="tips" aria-expanded="false">Cách gõ?</button>
          </div>
          <div class="mt-qa-tips" hidden>
            <p><b>Ngày:</b> hôm nay, mai, mốt, thứ 2…CN, t5 tuần sau, cuối tuần, 15/12, ngày 5</p>
            <p><b>Giờ:</b> 9h, 9h30, 14:00, 2h chiều, tối 8h, 12h rưỡi</p>
            <p><b>Địa điểm:</b> @Nhà hàng Sen (tự thành <i>Lịch hẹn</i>) · <b>Ưu tiên:</b> !cao, !thấp</p>
            <p><b>Lặp:</b> hằng ngày / tuần / tháng / năm, ngày thường, mỗi thứ 3</p>
            <p><b>Nhắc:</b> nhắc 30p, nhắc trước 1 tiếng, không nhắc · <b>Loại:</b> #hẹn, #việc</p>
            <p>Gõ không dấu cũng được: <i>gap khach t3 2h chieu</i></p>
          </div>
          <p class="mt-qa-msg" role="status"></p>
        </div>`;
      container.appendChild(el);

      this.$input = el.querySelector('.mt-qa-input');
      this.$chips = el.querySelector('.mt-qa-chips');
      this.$msg = el.querySelector('.mt-qa-msg');
      this.$tips = el.querySelector('.mt-qa-tips');

      this.$input.addEventListener('input', () => this.preview());
      this.$input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.openForm(); }
        else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); this.save(); }
      });
      el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); this.close(); } });
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        if (b.dataset.act === 'close') this.close();
        else if (b.dataset.act === 'save') this.save();
        else if (b.dataset.act === 'tips') {
          this.$tips.hidden = !this.$tips.hidden;
          b.setAttribute('aria-expanded', String(!this.$tips.hidden));
          this.$input.focus();
        }
      });
    }

    open() {
      if (this.isOpen) { this.$input.focus(); this.$input.select(); return; }
      this.prevFocus = document.activeElement;
      this.isOpen = true;
      this.saving = false;
      this.$input.value = '';
      this.$input.placeholder = 'Ví dụ: ' + EXAMPLES[Math.floor(Math.random() * EXAMPLES.length)];
      this.$msg.textContent = '';
      this.$msg.className = 'mt-qa-msg';
      this.el.hidden = false;
      this.preview();
      requestAnimationFrame(() => {
        this.el.classList.add('is-open');
        this.$input.focus();
      });
    }

    close() {
      if (!this.isOpen) return;
      this.isOpen = false;
      this.el.classList.remove('is-open');
      this.el.hidden = true;
      try { if (this.prevFocus && this.prevFocus.focus) this.prevFocus.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
    }

    toggle() { if (this.isOpen) this.close(); else this.open(); }

    parse() { return MT.quick.parseQuick(this.$input.value); }

    preview() {
      const text = this.$input.value.trim();
      if (!text) {
        this.$chips.innerHTML = '<span class="mt-qa-chip is-muted">Gõ tên việc kèm ngày giờ, MeowTask sẽ tự hiểu 🐾</span>';
        return;
      }
      const r = this.parse();
      const title = r.value.title
        ? `<span class="mt-qa-chip is-title">${esc(r.value.title)}</span>`
        : '<span class="mt-qa-chip is-warn">Thiếu tên việc</span>';
      this.$chips.innerHTML = title + r.chips
        .map((c) => `<span class="mt-qa-chip is-${esc(c.type)}">${esc(c.label)}</span>`).join('');
    }

    async save() {
      if (this.saving) return;
      const r = this.parse();
      if (!r.ok) { this.flash(r.error, 'error'); return; }
      this.saving = true;
      const res = await this.opts.store.createTask(r.value);
      this.saving = false;
      if (!res || !res.ok) {
        const err = res && res.errors ? Object.values(res.errors)[0] : res && res.error;
        this.flash(err || 'Không lưu được, hãy thử lại.', 'error');
        return;
      }
      const when = res.task.deadlineDate ? ' · ' + MT.schema.formatDeadline(res.task) : '';
      this.flash(`✓ Đã thêm "${res.task.title}"${when}`, 'ok');
      if (this.opts.onAdded) this.opts.onAdded(res.task);
      this.$input.value = '';
      this.preview();
      clearTimeout(this._t);
      this._t = setTimeout(() => { if (!this.$input.value) this.close(); }, 1400);
    }

    openForm() {
      const r = this.parse();
      this.close();
      if (this.opts.onOpenForm) this.opts.onOpenForm(r.value);
    }

    flash(msg, kind) {
      this.$msg.textContent = msg;
      this.$msg.className = 'mt-qa-msg is-' + kind;
    }
  }

  MT.QuickAdd = QuickAdd;
})(typeof globalThis !== 'undefined' ? globalThis : this);
