/*
 * MeowTask – chế độ "Thông tin" trong bảng: các thông tin hay dùng (SĐT, email công ty, mã nhân viên,
 * mẫu tin nhắn…). Bấm vào một mục để chép nội dung, dán sang Zalo / form / email cho nhanh.
 */
(function (root) {
  'use strict';
  const MT = root.MeowTask;
  const I = MT.info;
  const { esc, icons } = MT.ui;

  /** Hiện ô tìm khi có từ chừng này mục trở lên. */
  const SEARCH_FROM = 5;

  function setHtml(el, html) {
    if (el.__mtHtml === html) return false;
    el.__mtHtml = html;
    el.innerHTML = html;
    return true;
  }

  /**
   * Chép chữ vào clipboard. navigator.clipboard chỉ chạy trên trang https; trang http / file:// dùng
   * cách cũ (ô ẩn + execCommand) – ô ẩn đặt trong Shadow DOM của MeowTask nên không đụng tới trang web.
   */
  async function copyText(text, host) {
    try {
      if (root.navigator && navigator.clipboard && root.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) { /* thử cách cũ bên dưới */ }
    const prev = host.getRootNode().activeElement;
    const ta = document.createElement('textarea');
    ta.className = 'mt-copy-buf';
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.setAttribute('aria-hidden', 'true');
    ta.tabIndex = -1;
    host.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
    ta.remove();
    try { if (prev && prev.focus) prev.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
    return ok;
  }

  class InfoView {
    /**
     * @param {HTMLElement} container
     * @param {{onAdd: (label?: string) => void, onEdit: (item) => void, onCopied: (item, ok: boolean) => void}} opts
     */
    constructor(container, opts) {
      this.opts = opts;
      this.items = [];
      this.query = '';
      const el = document.createElement('div');
      el.className = 'mt-info';
      el.innerHTML = `
        <div class="mt-info-top">
          <p class="mt-info-tip">${icons.copy(14)}<span>Bấm vào một mục để chép, rồi dán (Ctrl + V) vào nơi cần dùng.</span></p>
          <label class="mt-info-search" hidden>
            ${icons.search(15)}
            <input type="search" placeholder="Tìm: sđt, email, mẫu chào…" aria-label="Tìm thông tin" autocomplete="off" maxlength="60">
          </label>
        </div>
        <div class="mt-list-wrap"><div class="mt-list mt-info-list"></div></div>`;
      container.appendChild(el);
      this.el = el;
      this.$top = el.querySelector('.mt-info-top');
      this.$search = el.querySelector('.mt-info-search');
      this.$q = this.$search.querySelector('input');
      this.$wrap = el.querySelector('.mt-list-wrap');
      this.$list = el.querySelector('.mt-info-list');
      this._bind();
    }

    setItems(list) { this.items = list; this.render(); }

    render() {
      const hasSearch = this.items.length >= SEARCH_FROM;
      this.$search.hidden = !hasSearch;
      if (!hasSearch && this.query) { this.query = ''; this.$q.value = ''; }
      this.$top.hidden = !this.items.length;

      if (!this.items.length) {
        setHtml(this.$list, `
          <div class="mt-empty mt-info-empty">
            <div class="mt-empty-art" aria-hidden="true">${icons.idCard(26)}</div>
            <p class="mt-empty-title">Lưu sẵn thông tin hay dùng</p>
            <p class="mt-empty-sub">Số điện thoại, email công ty cấp, mã nhân viên, mẫu tin nhắn chào khách… Lưu một lần, sau đó bấm là chép được ngay.</p>
            <div class="mt-quick mt-info-presets">
              ${I.PRESETS.slice(0, 5).map((p) => `<button type="button" class="mt-chip-btn" data-iact="preset" data-label="${esc(p)}">${icons.plus(12)}${esc(p)}</button>`).join('')}
            </div>
          </div>`);
        return;
      }

      const list = I.filterItems(this.items, this.query);
      if (!list.length) {
        setHtml(this.$list, `
          <div class="mt-empty">
            <p class="mt-empty-title">Không có mục nào khớp “${esc(this.query.trim())}”.</p>
            <p class="mt-empty-sub">Thử từ khác, hoặc bấm nút bên dưới để thêm mới.</p>
          </div>`);
        return;
      }
      setHtml(this.$list, `<ul class="mt-info-items">${list.map((e) => this._itemHtml(e)).join('')}</ul>`);
    }

    _itemHtml(e) {
      const multi = e.value.includes('\n');
      return `
        <li class="mt-info-item" data-iid="${esc(e.id)}">
          <button type="button" class="mt-info-main" data-iact="copy" title="Bấm để chép" aria-label="Chép ${esc(e.label)}: ${esc(e.value.length > 80 ? e.value.slice(0, 80) + '…' : e.value)}">
            <span class="mt-info-label">${esc(e.label)}</span>
            <span class="mt-info-value ${multi ? 'is-multi' : ''}">${esc(e.value)}</span>
          </button>
          <span class="mt-info-copied" aria-hidden="true">${icons.check(13)}Đã chép</span>
          <div class="mt-info-side">
            <button type="button" class="mt-icon-btn mt-sm" data-iact="copy" aria-label="Chép ${esc(e.label)}" title="Chép">${icons.copy(15)}</button>
            <button type="button" class="mt-icon-btn mt-sm" data-iact="edit" aria-label="Sửa ${esc(e.label)}" title="Sửa">${icons.edit(15)}</button>
          </div>
        </li>`;
    }

    async _copy(item, li) {
      const ok = await copyText(item.value, this.el);
      if (ok && li) {
        li.classList.add('is-copied');
        clearTimeout(li.__mtCopied);
        li.__mtCopied = setTimeout(() => li.classList.remove('is-copied'), 1400);
      }
      if (this.opts.onCopied) this.opts.onCopied(item, ok);
    }

    _bind() {
      this.el.addEventListener('click', (e) => {
        const act = e.target.closest('[data-iact]');
        if (!act) return;
        if (act.dataset.iact === 'preset') { this.opts.onAdd(act.dataset.label); return; }
        const li = act.closest('[data-iid]');
        const item = li ? this.items.find((x) => x.id === li.dataset.iid) : null;
        if (!item) return;
        if (act.dataset.iact === 'copy') this._copy(item, li);
        else if (act.dataset.iact === 'edit') this.opts.onEdit(item);
      });
      this.$q.addEventListener('input', () => {
        this.query = this.$q.value;
        this.$wrap.scrollTop = 0;
        this.render();
      });
      this.$q.addEventListener('keydown', (e) => {
        // Esc lần đầu: xóa ô tìm (không đóng bảng); Enter: chép mục đầu tiên đang hiện
        if (e.key === 'Escape' && this.$q.value) { e.preventDefault(); this.$q.value = ''; this.query = ''; this.render(); }
        if (e.key === 'Enter') {
          e.preventDefault();
          const first = I.filterItems(this.items, this.query)[0];
          if (first) this._copy(first, this.$list.querySelector(`[data-iid="${CSS.escape(first.id)}"]`));
        }
      });
    }
  }

  /* ======================= biểu mẫu thêm / sửa ======================= */

  /**
   * @param {{item?: object, label?: string, onSubmit: (data) => Promise<object>, onCancel: () => void, onDelete?: (item) => void}} opts
   */
  function createInfoForm(opts) {
    const item = opts.item || null;
    const isEdit = !!item;
    const init = { label: item ? item.label : opts.label || '', value: item ? item.value : '' };

    const el = document.createElement('form');
    el.className = 'mt-form mt-info-form';
    el.noValidate = true;
    el.setAttribute('aria-label', isEdit ? 'Sửa thông tin' : 'Thêm thông tin');
    el.innerHTML = `
      <div class="mt-sheet-head">
        <button type="button" class="mt-icon-btn" data-act="cancel" aria-label="Quay lại" title="Quay lại">${icons.back(18)}</button>
        <h2>${isEdit ? 'Sửa thông tin' : 'Thêm thông tin'}</h2>
      </div>
      <div class="mt-sheet-body">
        <div class="mt-field">
          <label for="mt-info-label">Tên gọi <span class="mt-req" aria-hidden="true">*</span></label>
          <input id="mt-info-label" name="label" type="text" maxlength="${I.LABEL_MAX}" autocomplete="off" required aria-required="true"
                 placeholder="Ví dụ: SĐT công ty" value="${esc(init.label)}">
          ${isEdit ? '' : `<div class="mt-quick">${I.PRESETS.map((p) => `<button type="button" class="mt-chip-btn" data-preset="${esc(p)}">${esc(p)}</button>`).join('')}</div>`}
          <p class="mt-error" data-err="label" role="alert"></p>
        </div>

        <div class="mt-field">
          <label for="mt-info-value">Nội dung <span class="mt-req" aria-hidden="true">*</span></label>
          <textarea id="mt-info-value" name="value" rows="5" maxlength="${I.VALUE_MAX}" required aria-required="true" aria-describedby="mt-info-hint"
                    placeholder="Ví dụ: 0901 234 567&#10;&#10;Hoặc một mẫu tin nhắn: Dạ em chào anh/chị, em là … bên công ty …">${esc(init.value)}</textarea>
          <p class="mt-hint" id="mt-info-hint">Nhiều dòng cũng được – khi chép sẽ giữ nguyên xuống dòng. Không nên lưu mật khẩu ở đây.</p>
          <p class="mt-error" data-err="value" role="alert"></p>
        </div>

        ${isEdit ? `<p class="mt-meta-line">Lưu lúc ${esc(MT.schema.formatDateTime(item.createdAt))}${item.updatedAt !== item.createdAt ? ' · Sửa ' + esc(MT.schema.formatDateTime(item.updatedAt)) : ''}</p>` : ''}
      </div>
      <div class="mt-sheet-foot">
        ${isEdit ? `<button type="button" class="mt-btn mt-btn-ghost mt-btn-danger-text" data-act="info-delete">${icons.trash(15)}<span>Xóa</span></button>` : ''}
        <button type="button" class="mt-btn mt-btn-ghost" data-act="cancel">Hủy</button>
        <button type="submit" class="mt-btn mt-btn-primary" data-act="save">${icons.check(16)}<span>${isEdit ? 'Lưu thay đổi' : 'Lưu'}</span></button>
      </div>`;

    const fLabel = el.querySelector('#mt-info-label');
    const fValue = el.querySelector('#mt-info-value');
    const saveBtn = el.querySelector('[data-act="save"]');
    let saving = false;
    const read = () => ({ label: fLabel.value, value: fValue.value });

    const syncPresets = () => {
      const cur = fLabel.value.trim();
      el.querySelectorAll('[data-preset]').forEach((b) => b.classList.toggle('is-active', b.dataset.preset === cur));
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
      const pre = e.target.closest('[data-preset]');
      if (pre) { fLabel.value = pre.dataset.preset; syncPresets(); fValue.focus(); return; }
      if (e.target.closest('[data-act="cancel"]')) { opts.onCancel(); return; }
      if (e.target.closest('[data-act="info-delete"]') && opts.onDelete) opts.onDelete(item);
    });
    fLabel.addEventListener('input', syncPresets);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); el.requestSubmit(); }
    });

    el.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (saving) return;
      const v = I.validateItem(read());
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

    syncPresets();
    const snapshot = JSON.stringify(read());
    return {
      el,
      infoId: item ? item.id : null,
      isDirty: () => JSON.stringify(read()) !== snapshot,
      // đã chọn sẵn tên (từ gợi ý) thì vào thẳng ô nội dung
      focus: () => { const f = init.label && !isEdit ? fValue : fLabel; f.focus(); }
    };
  }

  MT.InfoView = InfoView;
  MT.createInfoForm = createInfoForm;
})(typeof globalThis !== 'undefined' ? globalThis : this);
