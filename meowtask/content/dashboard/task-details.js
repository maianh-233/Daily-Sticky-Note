/*
 * MeowTask – màn hình Xem chi tiết công việc (hiển thị trong "sheet" của bảng Todo).
 */
(function (root) {
  'use strict';
  const S = root.MeowTask.schema;
  const { esc, icons } = root.MeowTask.ui;

  function deadlineFull(task) {
    if (!task.deadlineDate) return 'Không có deadline';
    const [y, m, d] = task.deadlineDate.split('-').map(Number);
    const date = `${S.pad(d)}/${S.pad(m)}/${y}`;
    return task.deadlineTime ? `${task.deadlineTime} ngày ${date}` : `${date} (cuối ngày)`;
  }

  function historyHtml(task) {
    const items = (task.history || []).slice().reverse();
    if (!items.length) return '<p class="mt-muted">Chưa có lịch sử.</p>';
    return `<ol class="mt-history">${items.map((h) => {
      let label = S.HISTORY_LABEL[h.action] || h.action;
      if (h.detail && /^\d{4}-\d{2}-\d{2}>\d{4}-\d{2}-\d{2}$/.test(h.detail)) {
        const [a, b] = h.detail.split('>').map((k) => k.split('-').reverse().slice(0, 2).join('/'));
        label += ` (${a} → ${b})`;
      } else if (h.action === 'edited' && h.detail) {
        label += ': ' + h.detail.split(',').map((k) => S.FIELD_LABEL[k] || k).join(', ');
      }
      return `<li><span>${esc(label)}</span><time>${esc(S.formatDateTime(h.at))}</time></li>`;
    }).join('')}</ol>`;
  }

  /**
   * @param {{task: object, onEdit: Function, onDelete: Function, onToggle: Function, onClose: Function}} opts
   */
  function createTaskDetails(opts) {
    const el = document.createElement('div');
    el.className = 'mt-details';
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', 'Chi tiết công việc');

    function render(task) {
      const now = Date.now();
      const done = task.status === S.STATUS.COMPLETED;
      const overdue = S.isOverdue(task, now);
      const soon = S.isDueSoon(task, now);
      const notes = task.notes && task.notes.trim();
      const scrollTop = el.querySelector('.mt-sheet-body')?.scrollTop || 0;
      const historyOpen = !!el.querySelector('.mt-history-block')?.open;

      el.innerHTML = `
        <div class="mt-sheet-head">
          <button type="button" class="mt-icon-btn" data-act="close" aria-label="Quay lại danh sách" title="Quay lại">${icons.back(18)}</button>
          <h2>${task.kind === 'event' ? 'Chi tiết lịch hẹn' : 'Chi tiết công việc'}</h2>
        </div>
        <div class="mt-sheet-body">
          <h3 class="mt-detail-title ${done ? 'is-done' : ''}">${esc(task.title)}</h3>
          <div class="mt-chips">
            <span class="mt-chip mt-prio-${task.priority}"><i class="mt-dot"></i>Ưu tiên ${esc(S.PRIORITY_LABEL[task.priority])}</span>
            <span class="mt-chip ${done ? 'mt-chip-done' : 'mt-chip-pending'}">${esc(S.STATUS_LABEL[task.status])}</span>
            ${overdue ? '<span class="mt-chip mt-chip-overdue">Quá hạn</span>' : ''}
            ${soon ? '<span class="mt-chip mt-chip-soon">Sắp đến hạn</span>' : ''}
          </div>

          <dl class="mt-meta">
            <div><dt>Loại</dt><dd>${esc(S.KIND_LABEL[task.kind] || S.KIND_LABEL.task)}</dd></div>
            <div><dt>${task.kind === 'event' ? 'Thời gian' : 'Deadline'}</dt><dd class="${overdue ? 'is-overdue' : ''}">${esc(deadlineFull(task))}</dd></div>
            ${task.kind === 'event' ? `<div class="mt-meta-wide"><dt>Địa điểm / Khách hàng</dt><dd>${esc(task.location || '—')}</dd></div>` : ''}
            ${S.isRecurring(task) ? `<div class="mt-meta-wide"><dt>Lặp lại</dt><dd class="mt-repeat-row"><span>${icons.repeat(14)} ${esc(S.repeatLabel(task.repeat, task.repeatAnchor))}</span>
              ${done ? '' : `<button type="button" class="mt-chip-btn" data-act="skip" title="Chuyển sang lần kế tiếp mà không đánh dấu hoàn thành">${icons.skip(12)} Bỏ qua lần này</button>`}</dd></div>` : ''}
            <div><dt>Nhắc nhở</dt><dd>${esc(task.deadlineTime ? S.remindLabel(task.remindBefore) : 'Trong tóm tắt buổi sáng')}</dd></div>
            <div><dt>Trạng thái</dt><dd>${esc(S.STATUS_LABEL[task.status])}</dd></div>
            <div><dt>Hoàn thành lúc</dt><dd>${done ? esc(S.formatDateTime(task.completedAt)) : '—'}</dd></div>
            <div><dt>Mức ưu tiên</dt><dd>${esc(S.PRIORITY_LABEL[task.priority])}</dd></div>
            <div><dt>Ngày tạo</dt><dd>${esc(S.formatDateTime(task.createdAt))}</dd></div>
            <div><dt>Cập nhật</dt><dd>${esc(S.formatDateTime(task.updatedAt))}</dd></div>
          </dl>

          <section class="mt-notes-block">
            <h4>${icons.note(15)} Ghi chú / Yêu cầu bổ sung</h4>
            ${notes
              ? `<div class="mt-notes-full" tabindex="0">${esc(task.notes)}</div>`
              : '<p class="mt-muted">Không có ghi chú.</p>'}
          </section>

          <details class="mt-history-block" ${historyOpen ? 'open' : ''}>
            <summary>Lịch sử thay đổi (${(task.history || []).length})</summary>
            ${historyHtml(task)}
          </details>
        </div>
        <div class="mt-sheet-foot mt-detail-actions">
          <button type="button" class="mt-btn mt-btn-ghost mt-btn-danger-text" data-act="delete">${icons.trash(16)}<span>Xóa</span></button>
          <button type="button" class="mt-btn mt-btn-ghost" data-act="toggle">${done ? icons.undo(16) : icons.check(16)}<span>${done ? 'Bỏ hoàn thành' : 'Hoàn thành'}</span></button>
          <button type="button" class="mt-btn mt-btn-primary" data-act="edit">${icons.edit(16)}<span>Chỉnh sửa</span></button>
        </div>`;
      const body = el.querySelector('.mt-sheet-body');
      if (body) body.scrollTop = scrollTop;
    }

    let current = opts.task;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      if (act === 'close') opts.onClose();
      else if (act === 'edit') opts.onEdit(current);
      else if (act === 'delete') opts.onDelete(current);
      else if (act === 'toggle') opts.onToggle(current, current.status !== S.STATUS.COMPLETED);
      else if (act === 'skip' && opts.onSkip) opts.onSkip(current);
    });

    render(current);
    return {
      el,
      taskId: current.id,
      update(task) { current = task; render(task); },
      focus() { el.querySelector('[data-act="close"]').focus(); }
    };
  }

  root.MeowTask.createTaskDetails = createTaskDetails;
})(typeof globalThis !== 'undefined' ? globalThis : this);
