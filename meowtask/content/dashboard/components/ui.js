/*
 * MeowTask – tiện ích UI dùng chung cho bảng Todo: escape HTML, icon SVG, toast, hộp xác nhận.
 */
(function (root) {
  'use strict';

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);

  const svg = (body, size = 16) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;

  const icons = {
    close: (s) => svg('<path d="M6 6l12 12M18 6L6 18"/>', s),
    plus: (s) => svg('<path d="M12 5v14M5 12h14"/>', s),
    eye: (s) => svg('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>', s),
    edit: (s) => svg('<path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M14.5 7.5l3 3"/>', s),
    trash: (s) => svg('<path d="M4 7h16M9.5 7V4.8h5V7M6.5 7l.9 12.2a1.6 1.6 0 0 0 1.6 1.5h6a1.6 1.6 0 0 0 1.6-1.5L17.5 7"/><path d="M10 11v6M14 11v6"/>', s),
    clock: (s) => svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', s),
    check: (s) => svg('<path d="M5 12.5l4.2 4.2L19 7"/>', s),
    back: (s) => svg('<path d="M15 5l-7 7 7 7"/>', s),
    note: (s) => svg('<path d="M6 3.5h9l3.5 3.5v13.5H6z"/><path d="M9 10h6M9 13.5h6M9 17h3.5"/>', s),
    calendar: (s) => svg('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>', s),
    bell: (s) => svg('<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>', s),
    pin: (s) => svg('<path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>', s),
    repeat: (s) => svg('<path d="M17 3.5l3 3-3 3"/><path d="M20 6.5H8.5a4.5 4.5 0 0 0-4.5 4.5v.5"/><path d="M7 20.5l-3-3 3-3"/><path d="M4 17.5h11.5a4.5 4.5 0 0 0 4.5-4.5v-.5"/>', s),
    skip: (s) => svg('<path d="M5 6l8 6-8 6z"/><path d="M17 6v12"/>', s),
    wallet: (s) => svg('<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H17v2.5"/><rect x="3.5" y="7.5" width="17" height="12" rx="2.5"/><path d="M16 13.5h1.5"/>', s),
    arrowUp: (s) => svg('<path d="M12 19V5M6 11l6-6 6 6"/>', s),
    arrowDown: (s) => svg('<path d="M12 5v14M6 13l6 6 6-6"/>', s),
    list: (s) => svg('<path d="M9 6.5h11M9 12h11M9 17.5h11"/><path d="M4 6.5l1 1 2-2M4 12l1 1 2-2M4 17.5l1 1 2-2"/>', s),
    undo: (s) => svg('<path d="M9 7L4.5 11.5 9 16"/><path d="M5 11.5h9a5 5 0 0 1 0 10h-2"/>', s),
    copy: (s) => svg('<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.2"/><path d="M15.5 8.5V6.2A2.2 2.2 0 0 0 13.3 4H6.2A2.2 2.2 0 0 0 4 6.2v7.1a2.2 2.2 0 0 0 2.2 2.2h2.3"/>', s),
    idCard: (s) => svg('<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="8.6" cy="11" r="2"/><path d="M5.8 16c.5-1.5 1.5-2.2 2.8-2.2s2.3.7 2.8 2.2M14 10h4M14 13.5h3"/>', s),
    search: (s) => svg('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>', s),
    paw: (s) =>
      `<svg width="${s || 18}" height="${s || 18}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><ellipse cx="12" cy="16" rx="5" ry="4.2"/><ellipse cx="5.6" cy="10.6" rx="2.1" ry="2.6"/><ellipse cx="9.4" cy="6.4" rx="2.1" ry="2.7"/><ellipse cx="14.6" cy="6.4" rx="2.1" ry="2.7"/><ellipse cx="18.4" cy="10.6" rx="2.1" ry="2.6"/></svg>`
  };

  /** Toast nhỏ ở cuối bảng. */
  function createToaster(host) {
    const el = document.createElement('div');
    el.className = 'mt-toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    host.appendChild(el);
    let t;
    return function toast(msg, kind = 'info', ms = 2600) {
      el.textContent = msg;
      el.dataset.kind = kind;
      el.classList.add('is-visible');
      clearTimeout(t);
      t = setTimeout(() => el.classList.remove('is-visible'), ms);
    };
  }

  /**
   * Hộp thoại xác nhận nằm trong bảng Todo (không dùng window.confirm của trang).
   * @returns {Promise<boolean>}
   */
  function confirmDialog(host, { title, message, confirmText = 'Xác nhận', cancelText = 'Hủy', danger = false }) {
    return new Promise((resolve) => {
      const prevFocus = host.getRootNode().activeElement;
      const back = document.createElement('div');
      back.className = 'mt-dialog-backdrop';
      back.innerHTML = `
        <div class="mt-dialog" role="alertdialog" aria-modal="true" aria-labelledby="mt-dlg-title" aria-describedby="mt-dlg-msg">
          <h3 id="mt-dlg-title">${esc(title)}</h3>
          <p id="mt-dlg-msg">${esc(message)}</p>
          <div class="mt-dialog-actions">
            <button type="button" class="mt-btn mt-btn-ghost" data-r="0">${esc(cancelText)}</button>
            <button type="button" class="mt-btn ${danger ? 'mt-btn-danger' : 'mt-btn-primary'}" data-r="1">${esc(confirmText)}</button>
          </div>
        </div>`;
      host.appendChild(back);
      requestAnimationFrame(() => back.classList.add('is-visible'));
      const cancelBtn = back.querySelector('[data-r="0"]');
      cancelBtn.focus(); // mặc định focus nút Hủy để tránh xoá nhầm khi nhấn Enter

      let done = false;
      const finish = (val) => {
        if (done) return;
        done = true;
        back.classList.remove('is-visible');
        setTimeout(() => back.remove(), 160);
        try { if (prevFocus && prevFocus.focus) prevFocus.focus(); } catch (_) { /* ignore */ }
        resolve(val);
      };
      back.addEventListener('click', (e) => {
        const b = e.target.closest('[data-r]');
        if (b) finish(b.dataset.r === '1');
        else if (e.target === back) finish(false);
      });
      back.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); finish(false); }
        if (e.key === 'Tab') { // giữ focus trong hộp thoại
          const btns = back.querySelectorAll('button');
          const first = btns[0], last = btns[btns.length - 1];
          const active = host.getRootNode().activeElement;
          if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
        }
      });
    });
  }

  root.MeowTask.ui = { esc, icons, createToaster, confirmDialog };
})(typeof globalThis !== 'undefined' ? globalThis : this);
