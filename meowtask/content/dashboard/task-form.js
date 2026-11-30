/*
 * MeowTask – biểu mẫu Thêm / Chỉnh sửa công việc (hiển thị trong "sheet" của bảng Todo).
 */
(function (root) {
  'use strict';
  const S = root.MeowTask.schema;
  const { esc, icons } = root.MeowTask.ui;

  function addDays(n) {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return S.dateKey(d);
  }

  /**
   * @param {{task?: object, onSubmit: (data) => Promise<object>, onCancel: () => void}} opts
   * @returns {{el: HTMLElement, isDirty: () => boolean, focus: () => void}}
   */
  function createTaskForm(opts) {
    const isEdit = !!opts.task;
    // `draft` = dữ liệu điền sẵn từ ô Thêm nhanh (Ctrl+Enter) – dùng như một mục chưa lưu
    const task = opts.task || opts.draft || null;
    const isDraft = !isEdit && !!opts.draft;
    const init = {
      title: task ? task.title : '',
      deadlineDate: task ? task.deadlineDate || '' : '',
      deadlineTime: task ? task.deadlineTime || '' : '',
      priority: task ? task.priority : 'medium',
      kind: task ? task.kind || 'task' : 'task',
      location: task ? task.location || '' : '',
      remindBefore: task ? task.remindBefore : S.DEFAULT_REMIND.task,
      repeat: task ? task.repeat || 'none' : 'none',
      notes: task ? task.notes || '' : ''
    };
    // Việc cũ chưa có giờ => remindBefore = null; khi người dùng thêm giờ thì gợi ý mức mặc định.
    let remindTouched = (isEdit || isDraft) && !!init.deadlineTime; // giữ nguyên lựa chọn cũ (kể cả "Không nhắc")

    const el = document.createElement('form');
    el.className = 'mt-form';
    el.noValidate = true;
    el.setAttribute('aria-label', isEdit ? 'Chỉnh sửa công việc' : 'Thêm công việc mới');
    const prio = S.PRIORITIES.map((p) => `
      <label class="mt-seg mt-seg-${p}">
        <input type="radio" name="priority" value="${p}" ${init.priority === p ? 'checked' : ''}>
        <span><i class="mt-dot"></i>${S.PRIORITY_LABEL[p]}</span>
      </label>`).join('');
    const kinds = S.KINDS.map((k) => `
      <label class="mt-seg mt-seg-kind">
        <input type="radio" name="kind" value="${k}" ${init.kind === k ? 'checked' : ''}>
        <span>${k === 'event' ? icons.calendar(15) : icons.check(15)}${S.KIND_LABEL[k]}</span>
      </label>`).join('');
    const remindOpts = ['', ...S.REMIND_OPTIONS].map((m) => {
      const v = m === '' ? null : m;
      return `<option value="${m}" ${init.remindBefore === v ? 'selected' : ''}>${esc(S.remindLabel(v))}</option>`;
    }).join('');

    el.innerHTML = `
      <div class="mt-sheet-head">
        <button type="button" class="mt-icon-btn" data-act="cancel" aria-label="Quay lại" title="Quay lại">${icons.back(18)}</button>
        <h2>${isEdit ? 'Chỉnh sửa công việc' : 'Thêm công việc mới'}</h2>
      </div>
      <div class="mt-sheet-body">
        <fieldset class="mt-field mt-fieldset">
          <legend class="mt-sr-only">Loại</legend>
          <div class="mt-segs">${kinds}</div>
        </fieldset>

        <div class="mt-field">
          <label for="mt-f-title"><span data-title-label>Tiêu đề công việc</span> <span class="mt-req" aria-hidden="true">*</span></label>
          <input id="mt-f-title" name="title" type="text" maxlength="${S.LIMITS.TITLE_MAX}" autocomplete="off"
                 placeholder="Ví dụ: Gửi báo cáo tuần cho nhóm" value="${esc(init.title)}" required aria-required="true">
          <p class="mt-error" data-err="title" role="alert"></p>
        </div>

        <div class="mt-field" data-only="event">
          <label for="mt-f-location">Địa điểm / Khách hàng <span class="mt-optional">(không bắt buộc)</span></label>
          <input id="mt-f-location" name="location" type="text" maxlength="${S.LIMITS.LOCATION_MAX}" autocomplete="off"
                 placeholder="Ví dụ: Nhà hàng Sen – anh Minh, công ty ABC" value="${esc(init.location)}">
          <p class="mt-error" data-err="location" role="alert"></p>
        </div>

        <div class="mt-field">
          <span class="mt-label"><span data-deadline-label>Deadline</span> <span class="mt-optional">(không bắt buộc)</span></span>
          <div class="mt-quick">
            <button type="button" class="mt-chip-btn" data-quick="0">Hôm nay</button>
            <button type="button" class="mt-chip-btn" data-quick="1">Ngày mai</button>
            <button type="button" class="mt-chip-btn" data-quick="7">Tuần sau</button>
            <button type="button" class="mt-chip-btn" data-quick="none">Không deadline</button>
          </div>
          <div class="mt-row">
            <div class="mt-sub">
              <label for="mt-f-date">Ngày</label>
              <input id="mt-f-date" name="deadlineDate" type="date" value="${esc(init.deadlineDate)}">
            </div>
            <div class="mt-sub">
              <label for="mt-f-time">Giờ</label>
              <input id="mt-f-time" name="deadlineTime" type="time" value="${esc(init.deadlineTime)}">
            </div>
          </div>
          <p class="mt-hint" data-hint="deadline"></p>
          <p class="mt-error" data-err="deadlineDate" role="alert"></p>
          <p class="mt-error" data-err="deadlineTime" role="alert"></p>
          <div class="mt-sub mt-repeat">
            <label for="mt-f-repeat">${icons.repeat(13)} Lặp lại</label>
            <select id="mt-f-repeat" name="repeat">
              ${S.REPEATS.map((r) => `<option value="${r}" ${init.repeat === r ? 'selected' : ''}></option>`).join('')}
            </select>
          </div>
          <p class="mt-hint" data-hint="repeat"></p>
          <p class="mt-error" data-err="repeat" role="alert"></p>
        </div>

        <div class="mt-field">
          <label for="mt-f-remind">${icons.bell(14)} Nhắc tôi</label>
          <select id="mt-f-remind" name="remindBefore">${remindOpts}</select>
          <p class="mt-hint" data-hint="remind"></p>
        </div>

        <fieldset class="mt-field mt-fieldset">
          <legend>Mức độ ưu tiên</legend>
          <div class="mt-segs">${prio}</div>
        </fieldset>

        <div class="mt-field">
          <label for="mt-f-notes">Ghi chú / Yêu cầu bổ sung <span class="mt-optional">(không bắt buộc)</span></label>
          <textarea id="mt-f-notes" name="notes" rows="6" maxlength="${S.LIMITS.NOTES_MAX}"
                    placeholder="Mô tả chi tiết, các bước cần làm, yêu cầu bổ sung…">${esc(init.notes)}</textarea>
          <div class="mt-counter"><span data-count>0</span> / ${S.LIMITS.NOTES_MAX.toLocaleString('vi-VN')}</div>
          <p class="mt-error" data-err="notes" role="alert"></p>
        </div>

        ${isEdit ? `<p class="mt-meta-line">Tạo lúc ${esc(S.formatDateTime(task.createdAt))} · Cập nhật ${esc(S.formatDateTime(task.updatedAt))}</p>` : ''}
      </div>
      <div class="mt-sheet-foot">
        <button type="button" class="mt-btn mt-btn-ghost" data-act="cancel">Hủy</button>
        <button type="submit" class="mt-btn mt-btn-primary" data-act="save">${icons.check(16)}<span>${isEdit ? 'Lưu thay đổi' : 'Lưu công việc'}</span></button>
      </div>`;

    const $ = (sel) => el.querySelector(sel);
    const fTitle = $('#mt-f-title'), fDate = $('#mt-f-date'), fTime = $('#mt-f-time'), fNotes = $('#mt-f-notes');
    const fLoc = $('#mt-f-location'), fRemind = $('#mt-f-remind'), fRepeat = $('#mt-f-repeat');
    const saveBtn = $('[data-act="save"]');
    let saving = false;

    const kindNow = () => (el.querySelector('input[name="kind"]:checked') || {}).value || 'task';
    const read = () => ({
      title: fTitle.value,
      deadlineDate: fDate.value || null,
      deadlineTime: fDate.value && fTime.value ? fTime.value : null,
      priority: (el.querySelector('input[name="priority"]:checked') || {}).value || 'medium',
      kind: kindNow(),
      location: kindNow() === 'event' ? fLoc.value : '',
      remindBefore: fRemind.value === '' ? null : Number(fRemind.value),
      repeat: fDate.value ? fRepeat.value : 'none',
      notes: fNotes.value
    });

    // Nhãn các lựa chọn lặp phụ thuộc ngày đã chọn ("Hằng tuần vào Thứ Hai", "Hằng năm vào 15/03"…)
    const syncRepeatUi = () => {
      const has = !!fDate.value;
      fRepeat.disabled = !has;
      [...fRepeat.options].forEach((o) => { o.textContent = S.repeatLabel(o.value, has ? fDate.value : null); });
      const hint = $('[data-hint="repeat"]');
      if (!has) hint.textContent = 'Chọn ngày để đặt lịch lặp lại (họp hằng tuần, sinh nhật hằng năm…).';
      else if (fRepeat.value === 'none') hint.textContent = '';
      else {
        const after = S.nextOccurrence(fRepeat.value, fDate.value, fDate.value);
        hint.textContent = (kindNow() === 'event'
          ? 'Sau buổi hẹn, lịch tự chuyển sang lần kế tiếp'
          : 'Khi đánh dấu xong, việc tự chuyển sang lần kế tiếp')
          + (after ? ` (lần sau: ${S.formatGroupDate(after)}).` : '.');
      }
    };

    const saveLabel = () => (isEdit ? 'Lưu thay đổi' : kindNow() === 'event' ? 'Lưu lịch hẹn' : 'Lưu công việc');
    const syncKindUi = () => {
      const ev = kindNow() === 'event';
      el.querySelectorAll('[data-only="event"]').forEach((n) => { n.hidden = !ev; });
      $('[data-deadline-label]').textContent = ev ? 'Ngày giờ hẹn' : 'Deadline';
      if (!saving) saveBtn.querySelector('span').textContent = saveLabel();
      $('[data-title-label]').textContent = ev ? 'Tên lịch hẹn' : 'Tiêu đề công việc';
      fTitle.placeholder = ev ? 'Ví dụ: Tiếp khách công ty ABC' : 'Ví dụ: Gửi báo cáo tuần cho nhóm';
      $('h2').textContent = isEdit ? (ev ? 'Chỉnh sửa lịch hẹn' : 'Chỉnh sửa công việc') : (ev ? 'Thêm lịch hẹn mới' : 'Thêm công việc mới');
      syncRemindUi();
      syncRepeatUi();
    };

    const syncRemindUi = () => {
      const hasTime = !!(fDate.value && fTime.value);
      fRemind.disabled = !hasTime;
      // chưa tự chọn => luôn theo mặc định của loại (việc: 15 phút, lịch hẹn: 1 giờ)
      if (hasTime && !remindTouched) fRemind.value = String(S.DEFAULT_REMIND[kindNow()]);
      const hint = $('[data-hint="remind"]');
      if (!hasTime) hint.textContent = 'Chọn giờ để bật nhắc. Mục chỉ có ngày sẽ nằm trong bản tóm tắt buổi sáng.';
      else if (fRemind.value === '') hint.textContent = 'Sẽ không có thông báo riêng cho mục này.';
      else hint.textContent = 'Thông báo hiện trên màn hình kể cả khi bạn đang ở tab hay ứng dụng khác.';
    };

    const syncDeadlineUi = () => {
      fTime.disabled = !fDate.value;
      syncRemindUi();
      syncRepeatUi();
      const hint = $('[data-hint="deadline"]');
      if (!fDate.value) hint.textContent = 'Không có deadline – công việc vẫn được quản lý bình thường.';
      else if (!fTime.value) hint.textContent = 'Không chọn giờ: hạn chót là cuối ngày (23:59).';
      else hint.textContent = '';
      el.querySelectorAll('[data-quick]').forEach((b) => {
        const q = b.dataset.quick;
        b.classList.toggle('is-active', q === 'none' ? !fDate.value : fDate.value === addDays(Number(q)));
      });
    };
    const syncCount = () => { $('[data-count]').textContent = fNotes.value.length.toLocaleString('vi-VN'); };

    const showErrors = (errors) => {
      el.querySelectorAll('[data-err]').forEach((p) => {
        const msg = (errors && errors[p.dataset.err]) || '';
        p.textContent = msg;
        const input = el.querySelector(`[name="${p.dataset.err}"]`);
        if (input) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
      });
      const firstKey = errors && Object.keys(errors)[0];
      const first = firstKey && el.querySelector(`[name="${firstKey}"]`);
      if (first) first.focus();
    };

    el.addEventListener('click', (e) => {
      const q = e.target.closest('[data-quick]');
      if (q) {
        if (q.dataset.quick === 'none') { fDate.value = ''; fTime.value = ''; }
        else fDate.value = addDays(Number(q.dataset.quick));
        syncDeadlineUi();
        return;
      }
      if (e.target.closest('[data-act="cancel"]')) opts.onCancel();
    });
    fDate.addEventListener('input', () => { if (!fDate.value) fTime.value = ''; syncDeadlineUi(); });
    fTime.addEventListener('input', syncDeadlineUi);
    fNotes.addEventListener('input', syncCount);
    fRemind.addEventListener('change', () => { remindTouched = true; syncRemindUi(); });
    fRepeat.addEventListener('change', syncRepeatUi);
    el.querySelectorAll('input[name="kind"]').forEach((r) => r.addEventListener('change', syncKindUi));
    fTitle.addEventListener('input', () => { if (fTitle.value.trim()) showErrors({}); });

    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); el.requestSubmit(); }
    });

    el.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (saving) return; // chống bấm lưu 2 lần
      const data = read();
      const v = S.validateTaskInput(data);
      if (!v.ok) { showErrors(v.errors); return; }
      showErrors({});
      saving = true;
      saveBtn.disabled = true;
      saveBtn.querySelector('span').textContent = 'Đang lưu…';
      let res;
      try { res = await opts.onSubmit(v.value); } catch (err) { res = { ok: false, error: String(err && err.message) }; }
      saving = false;
      saveBtn.disabled = false;
      saveBtn.querySelector('span').textContent = saveLabel();
      if (res && !res.ok && res.errors) showErrors(res.errors);
    });

    syncKindUi();
    syncDeadlineUi();
    syncCount();

    const snapshot = JSON.stringify(read());
    return {
      el,
      isDirty: () => isDraft || JSON.stringify(read()) !== snapshot,
      focus: () => { fTitle.focus(); if (isEdit) fTitle.setSelectionRange(fTitle.value.length, fTitle.value.length); }
    };
  }

  root.MeowTask.createTaskForm = createTaskForm;
})(typeof globalThis !== 'undefined' ? globalThis : this);
