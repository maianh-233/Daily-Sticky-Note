/*
 * MeowTask – logic nhắc việc (thuần, không phụ thuộc chrome.* để unit test được).
 *
 * Service worker gọi planReminders() mỗi phút (chrome.alarms) và mỗi khi dữ liệu đổi.
 * Hàm trả về danh sách thông báo cần hiện + trạng thái mới (lưu ở meow_notify):
 *   state = {
 *     fired:   { [taskId]: deadlineMs }  // đã nhắc cho deadline này (sửa deadline => nhắc lại)
 *     snooze:  { [taskId]: untilMs }     // "Nhắc lại sau 10 phút"
 *     digestDay:  'YYYY-MM-DD'           // ngày đã gửi tóm tắt buổi sáng
 *     previewDay: 'YYYY-MM-DD'           // ngày đã gửi báo trước lịch ngày mai
 *   }
 */
(function (root) {
  'use strict';
  const S = root.MeowTask.schema;

  const MIN = 60 * 1000;
  const STALE_MS = 6 * 60 * MIN;   // máy tắt quá lâu: bỏ qua nhắc đã trễ hơn 6 giờ
  const SNOOZE_MS = 10 * MIN;

  const emptyState = () => ({ fired: {}, snooze: {}, digestDay: null, previewDay: null });

  function normalizeState(st) {
    const s = st && typeof st === 'object' ? st : {};
    return {
      fired: s.fired && typeof s.fired === 'object' ? { ...s.fired } : {},
      snooze: s.snooze && typeof s.snooze === 'object' ? { ...s.snooze } : {},
      digestDay: typeof s.digestDay === 'string' ? s.digestDay : null,
      previewDay: typeof s.previewDay === 'string' ? s.previewDay : null
    };
  }

  /** Mốc giờ HH:mm của ngày chứa `now` (ms). */
  function timeToday(hhmm, now) {
    const [h, m] = (S.isValidTimeStr(hhmm) ? hhmm : '00:00').split(':').map(Number);
    const d = new Date(now);
    d.setHours(h, m, 0, 0);
    return d.getTime();
  }

  function remindAt(task) {
    if (task.remindBefore === null || task.remindBefore === undefined || !task.deadlineTime) return null;
    const dl = S.deadlineMs(task);
    return dl === null ? null : dl - task.remindBefore * MIN;
  }

  const byTime = (a, b) => (a.deadlineTime || '99:99').localeCompare(b.deadlineTime || '99:99');
  const short = (s, n = 48) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

  function itemLine(t) {
    const icon = t.kind === 'event' ? '📅' : '•';
    const time = t.deadlineTime ? t.deadlineTime + ' ' : '';
    const loc = t.kind === 'event' && t.location ? ` – ${t.location}` : '';
    return `${icon} ${time}${short(t.title + loc)}`;
  }

  /** Nội dung thông báo tóm tắt cho một ngày (dayKey). Trả về null nếu không có gì. */
  function buildDayDigest(tasks, dayKey, now, { includeOverdue }) {
    const pending = tasks.filter((t) => t.status === S.STATUS.PENDING);
    const onDay = pending.filter((t) => t.deadlineDate === dayKey).sort(byTime);
    const events = onDay.filter((t) => t.kind === 'event');
    const todos = onDay.filter((t) => t.kind !== 'event');
    const overdue = includeOverdue ? pending.filter((t) => S.isOverdue(t, now) && t.deadlineDate !== dayKey) : [];
    if (!events.length && !todos.length && !overdue.length) return null;

    const lines = events.concat(todos).slice(0, 5).map(itemLine);
    const more = events.length + todos.length - lines.length;
    if (more > 0) lines.push(`… và ${more} mục khác`);
    if (overdue.length) lines.push(`⚠️ ${overdue.length} việc quá hạn chưa xong`);

    const parts = [];
    if (events.length) parts.push(`${events.length} lịch hẹn`);
    if (todos.length) parts.push(`${todos.length} việc`);
    return { counts: parts.join(', '), message: lines.join('\n'), events: events.length };
  }

  function dayLabel(dayKey) {
    const [y, m, d] = dayKey.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    return `${['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'][date.getDay()]} ${S.pad(d)}/${S.pad(m)}`;
  }

  function taskNotification(t, now, { snoozed } = {}) {
    const dl = S.deadlineMs(t);
    const mins = Math.round((dl - now) / MIN);
    let when;
    if (mins > 90) when = `lúc ${t.deadlineTime} (còn ${Math.round(mins / 60)} giờ)`;
    else if (mins > 0) when = `lúc ${t.deadlineTime} (còn ${mins} phút)`;
    else if (mins === 0) when = `ngay bây giờ (${t.deadlineTime})`;
    else when = `đã quá giờ ${t.deadlineTime}`;
    const isEvent = t.kind === 'event';
    const lines = [`${isEvent ? 'Lịch hẹn' : 'Hạn chót'} ${when}${dl - now > 20 * 60 * MIN ? ' · ' + S.formatDeadline(t, now) : ''}`];
    if (isEvent && t.location) lines.push(`📍 ${t.location}`);
    if (S.isRecurring(t)) lines.push(`🔁 ${S.repeatLabel(t.repeat, t.repeatAnchor)}`);
    return {
      id: 'meow:task:' + t.id,
      kind: 'task',
      taskId: t.id,
      title: `${snoozed ? '⏰ ' : isEvent ? '📅 ' : '🐾 '}${short(t.title, 70)}`,
      message: lines.join('\n'),
      priority: mins <= 0 || t.priority === 'high' ? 2 : 1,
      requireInteraction: true,
      buttons: ['✓ Xong rồi', '⏰ Nhắc lại sau 10 phút']
    };
  }

  /**
   * @param {object[]} tasks – danh sách đã sanitize
   * @param {object} stateIn – meow_notify
   * @param {object} settings – meow_settings (đã gộp DEFAULT_SETTINGS)
   * @param {number} now
   * @returns {{notifications: object[], state: object, changed: boolean}}
   */
  function planReminders(tasks, stateIn, settings, now = Date.now()) {
    const st = normalizeState(stateIn);
    const before = JSON.stringify(st);
    const out = [];
    const cfg = { ...S.DEFAULT_SETTINGS, ...(settings || {}) };
    const byId = new Map(tasks.map((t) => [t.id, t]));

    // dọn trạng thái của việc đã xóa / đã xong
    Object.keys(st.fired).forEach((id) => { const t = byId.get(id); if (!t || t.status !== S.STATUS.PENDING) delete st.fired[id]; });
    Object.keys(st.snooze).forEach((id) => { const t = byId.get(id); if (!t || t.status !== S.STATUS.PENDING) delete st.snooze[id]; });

    /* ---- nhắc từng việc ---- */
    tasks.forEach((t) => {
      if (t.status !== S.STATUS.PENDING) return;
      const dl = S.deadlineMs(t);
      if (st.snooze[t.id]) {
        if (now >= st.snooze[t.id]) {
          delete st.snooze[t.id];
          if (cfg.notifyEnabled) out.push(taskNotification(t, now, { snoozed: true }));
        }
        return;
      }
      const at = remindAt(t);
      if (at === null || st.fired[t.id] === dl || now < at) return;
      st.fired[t.id] = dl;
      // không làm phiền với việc tạo ra khi đã quá giờ, hoặc nhắc đã trễ quá lâu (máy tắt cả đêm)
      if (!cfg.notifyEnabled || t.createdAt > dl || now - dl > STALE_MS) return;
      out.push(taskNotification(t, now));
    });

    /* ---- tóm tắt buổi sáng ---- */
    const today = S.dateKey(new Date(now));
    if (cfg.digestEnabled && st.digestDay !== today && now >= timeToday(cfg.digestTime, now)) {
      st.digestDay = today;
      const d = buildDayDigest(tasks, today, now, { includeOverdue: true });
      out.push({
        id: 'meow:digest',
        kind: 'digest',
        title: d ? `☀️ Hôm nay ${dayLabel(today)}: ${d.counts || 'không có lịch mới'}` : `☀️ Chào buổi sáng! ${dayLabel(today)}`,
        message: d ? d.message : 'Hôm nay chưa có lịch hẹn hay việc có hạn. Thêm việc ở bảng MeowTask nhé!',
        priority: d && d.events ? 2 : 0,
        requireInteraction: !!(d && d.events)
      });
    }

    /* ---- báo trước lịch ngày mai (buổi tối) ---- */
    if (cfg.previewEnabled && st.previewDay !== today && now >= timeToday(cfg.previewTime, now)) {
      st.previewDay = today;
      const t = new Date(now); t.setDate(t.getDate() + 1);
      const tomorrow = S.dateKey(t);
      const d = buildDayDigest(tasks, tomorrow, now, { includeOverdue: false });
      if (d) {
        out.push({
          id: 'meow:preview',
          kind: 'preview',
          title: `🌙 Ngày mai ${dayLabel(tomorrow)}: ${d.counts}`,
          message: d.message + (d.events ? '\nChuẩn bị trước cho buổi hẹn nhé!' : ''),
          priority: d.events ? 2 : 1,
          requireInteraction: !!d.events
        });
      }
    }

    const changed = JSON.stringify(st) !== before;
    return { notifications: out, state: st, changed };
  }

  function snooze(stateIn, taskId, now = Date.now(), ms = SNOOZE_MS) {
    const st = normalizeState(stateIn);
    st.snooze[taskId] = now + ms;
    return st;
  }

  /** Số hiển thị trên biểu tượng: việc quá hạn + việc/lịch hẹn còn lại trong hôm nay. */
  function badgeInfo(tasks, now = Date.now()) {
    const today = S.dateKey(new Date(now));
    const pending = tasks.filter((t) => t.status === S.STATUS.PENDING);
    const overdue = pending.filter((t) => S.isOverdue(t, now)).length;
    const dueToday = pending.filter((t) => t.deadlineDate === today && !S.isOverdue(t, now)).length;
    const n = overdue + dueToday;
    return { text: n ? (n > 99 ? '99+' : String(n)) : '', color: overdue ? '#c4505a' : '#9c7558', overdue, dueToday };
  }

  const api = { planReminders, snooze, badgeInfo, buildDayDigest, emptyState, normalizeState, SNOOZE_MS };
  root.MeowTask.reminders = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
