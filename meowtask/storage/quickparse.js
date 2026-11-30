/*
 * MeowTask – hiểu câu "thêm nhanh" bằng tiếng Việt (có dấu hoặc không dấu).
 *
 *   "Tiếp khách ABC mai 9h @Nhà hàng Sen !cao"
 *   → { title: 'Tiếp khách ABC', kind: 'event', deadlineDate: <ngày mai>, deadlineTime: '09:00',
 *       location: 'Nhà hàng Sen', priority: 'high', remindBefore: 60, repeat: 'none' }
 *
 * Nhận biết:
 *   ngày   : hôm nay, mai / ngày mai, mốt / ngày kia, thứ 2..7 / t2..t7 / thứ hai..bảy / chủ nhật / cn,
 *            "… tuần sau", tuần sau, cuối tuần, 15/12, 15/12/2027, ngày 15, sáng/trưa/chiều/tối nay|mai
 *   giờ    : 9h, 9h30, 9:30, 9 giờ, 9g15, 9h rưỡi, 2h chiều, tối 8h, lúc 14h
 *   lặp    : hằng/hàng/mỗi ngày|tuần|tháng|năm, ngày thường, thứ 2-6, mỗi thứ 3
 *   nhắc   : nhắc 30p, nhắc trước 1 tiếng, nhắc trước 1 ngày, nhắc đúng giờ, không nhắc
 *   ưu tiên: !cao / !gấp / !! (Cao), !tb (Trung bình), !thấp (Thấp)
 *   loại   : #hẹn / #việc; tự nhận lịch hẹn khi có @địa điểm hoặc từ khóa hẹn, gặp, họp, tiếp khách…
 *   địa điểm: @… (tới hết câu)
 *
 * Kỹ thuật: tạo bản "không dấu, chữ thường" CÙNG ĐỘ DÀI với câu gốc, so khớp trên bản đó,
 * rồi cắt đúng vị trí tương ứng khỏi câu gốc => tiêu đề giữ nguyên dấu & chữ hoa.
 */
(function (root) {
  'use strict';
  const S = root.MeowTask.schema;

  /** Bỏ dấu từng ký tự (giữ nguyên độ dài chuỗi). */
  function fold(str) {
    let out = '';
    for (const ch of str) {
      let c = ch.toLowerCase();
      if (c === 'đ') c = 'd';
      else c = c.normalize('NFD').replace(/[̀-ͯ]/g, '');
      // ký tự đặc biệt có thể tách thành nhiều đơn vị UTF-16 – giữ nguyên độ dài
      if (c.length !== ch.length) c = c.length > ch.length ? c.slice(0, ch.length) : c.padEnd(ch.length, ' ');
      out += c;
    }
    return out;
  }

  const B = '(?<![a-z0-9])';  // ranh giới đầu từ (trên chuỗi đã bỏ dấu)
  const E = '(?![a-z0-9])';   // ranh giới cuối từ
  const PART = '(sang|trua|chieu|toi|dem)';
  const WD = { hai: 1, ba: 2, tu: 3, nam: 4, sau: 5, bay: 6 }; // getDay(): thứ hai = 1
  const HONORIFIC = /(?:^|\s)(chi|anh|em|co|ba|ong|ban|be|c|a|e)\s*$/;

  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const startOfDay = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d; };

  function wdIndex(token) {
    if (/^(chu nhat|cn)$/.test(token)) return 0;
    const m = token.match(/^(?:thu\s*|t)([2-7])$/);
    if (m) return Number(m[1]) - 1;
    const w = token.match(/^thu\s*(hai|ba|tu|nam|sau|bay)$/);
    return w ? WD[w[1]] : null;
  }
  const WD_RE = '(thu\\s*[2-7]|thu\\s*(?:hai|ba|tu|nam|sau|bay)|t[2-7]|chu nhat|cn)';

  function nearestRemind(min) {
    const opts = S.REMIND_OPTIONS;
    if (opts.includes(min)) return min;
    return opts.reduce((best, o) => (Math.abs(o - min) < Math.abs(best - min) ? o : best), opts[0]);
  }

  function applyPart(h, part) {
    if (!part) return h;
    if ((part === 'chieu' || part === 'toi') && h < 12) return h + 12;
    if (part === 'dem' && h >= 7 && h < 12) return h + 12;
    if (part === 'trua' && h >= 1 && h <= 3) return h + 12;
    return h;
  }

  /**
   * @param {string} text
   * @param {number} now
   * @returns {{ok: boolean, error?: string, value?: object, chips: {type: string, label: string}[]}}
   */
  function parseQuick(text, now = Date.now()) {
    const src = String(text || '').normalize('NFC');
    let raw = src;
    let low = fold(src);
    const today = startOfDay(now);
    const out = { priority: 'medium', kind: null, location: '', repeat: 'none', remindBefore: undefined };
    let date = null;          // Date
    let time = null;          // {h, m}
    let part = null;          // buổi trong ngày gắn với ngày ("chiều mai")
    let dateFromRepeat = null;
    let byWeekday = false;    // ngày suy ra từ "thứ …" (không có "tuần sau")

    /**
     * Tìm regex trên bản không dấu; với kết quả đầu tiên được `accept` chấp nhận,
     * cắt đoạn khớp khỏi cả hai bản (thay bằng khoảng trắng để giữ vị trí) và trả về match.
     */
    function take(re, accept) {
      const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
      let m;
      while ((m = g.exec(low))) {
        const a = m.index, b = a + m[0].length;
        m.original = raw.slice(a, b);
        if (accept && !accept(m)) { if (b === a) g.lastIndex++; continue; }
        raw = raw.slice(0, a) + ' '.repeat(b - a) + raw.slice(b);
        low = low.slice(0, a) + ' '.repeat(b - a) + low.slice(b);
        return m;
      }
      return null;
    }

    /* ---- nhắc ---- */
    let m;
    if ((m = take(new RegExp(`${B}(khong nhac|ko nhac|k nhac)${E}`)))) out.remindBefore = null;
    else if ((m = take(new RegExp(`${B}nhac\\s*(?:dung gio|luc bat dau)${E}`)))) out.remindBefore = 0;
    else if ((m = take(new RegExp(`${B}nhac\\s*(?:truoc\\s*)?(\\d+)\\s*(phut|p|'|tieng|gio|h|ngay)${E}`)))) {
      const n = Number(m[1]);
      const mult = /^(tieng|gio|h)$/.test(m[2]) ? 60 : m[2] === 'ngay' ? 1440 : 1;
      out.remindBefore = nearestRemind(n * mult);
    }

    /* ---- ưu tiên ---- */
    if ((m = take(/(?:^|\s)!+\s*(cao|gap|quan trong|tb|trung binh|binh thuong|thap)?(?![a-z0-9])/))) {
      const w = m[1] || '';
      out.priority = /^(tb|trung binh|binh thuong)$/.test(w) ? 'medium' : w === 'thap' ? 'low' : 'high';
    }

    /* ---- loại ---- */
    if ((m = take(/(?:^|\s)#(hen|lich hen|su kien|viec|cong viec)(?![a-z0-9])/))) out.kind = /viec/.test(m[1]) ? 'task' : 'event';

    /* ---- lặp lại ---- */
    if ((m = take(new RegExp(`${B}(ngay thuong|(?:thu\\s*2|t2)\\s*(?:-|den|toi)\\s*(?:thu\\s*6|t6))${E}`)))) out.repeat = 'weekdays';
    else if ((m = take(new RegExp(`${B}(?:hang|moi)\\s+(ngay|tuan|thang|nam)${E}`)))) {
      out.repeat = { ngay: 'daily', tuan: 'weekly', thang: 'monthly', nam: 'yearly' }[m[1]];
    } else if ((m = take(new RegExp(`${B}moi(?=\\s+${WD_RE}${E})`)))) out.repeat = 'weekly'; // "mỗi thứ 3" – ngày do phần thứ xử lý

    /* ---- ngày ---- */
    if ((m = take(new RegExp(`${B}(?:${PART}\\s+)?(hom nay|hnay)${E}`))) ||
        (m = take(new RegExp(`${B}${PART}\\s+(nay)${E}`)))) {
      date = today; part = m[1] || null;
    } else if ((m = take(new RegExp(`${B}(?:${PART}\\s+)?(ngay mot|ngay kia|mot)${E}`)))) {
      date = addDays(today, 2); part = m[1] || null;
    } else if ((m = take(new RegExp(`${B}(?:${PART}\\s+)?(ngay mai|mai)${E}`),
      // "mai" – bỏ qua khi là tên người ("chị Mai", "anh Mai")
      (x) => !(x[2] === 'mai' && !x[1] && HONORIFIC.test(low.slice(0, x.index)))))) {
      date = addDays(today, 1); part = m[1] || null;
    }
    if (!date && (m = take(new RegExp(`${B}(?:${PART}\\s+)?(?:vao\\s+)?${WD_RE}(?:\\s+(tuan\\s+(?:sau|toi)))?${E}`),
      // "thư 2 bản" (lá thư) không phải "thứ 2"
      (x) => { const i = x[0].indexOf(x[2]); return x.original.slice(i, i + 3).toLowerCase() !== 'thư'; }))) {
      const target = wdIndex(m[2].replace(/\s+/g, ' '));
      part = m[1] || null;
      if (m[3]) {
        // thứ … tuần sau: tính theo tuần bắt đầu từ thứ Hai
        const mondayNext = addDays(today, ((8 - today.getDay()) % 7) || 7);
        date = addDays(mondayNext, (target + 6) % 7);
      } else {
        date = addDays(today, (target - today.getDay() + 7) % 7);
        byWeekday = true;
      }
    }
    if (!date && (m = take(new RegExp(`${B}cuoi tuan${E}`)))) date = addDays(today, (6 - today.getDay() + 7) % 7);
    if (!date && (m = take(new RegExp(`${B}(?:vao\\s+)?tuan\\s+(?:sau|toi)${E}`)))) date = addDays(today, 7);
    const dmy = (x) => {
      const d = Number(x[1]), mo = Number(x[2]);
      let y = x[3] ? Number(x[3]) : today.getFullYear();
      if (y < 100) y += 2000;
      const c = new Date(y, mo - 1, d);
      if (c.getMonth() !== mo - 1 || c.getDate() !== d) return null;
      return !x[3] && c < today ? new Date(y + 1, mo - 1, d) : c;
    };
    if (!date && (m = take(new RegExp(`${B}(?:ngay\\s+)?(\\d{1,2})[/.\\-](\\d{1,2})(?:[/.\\-](\\d{2,4}))?${E}`), (x) => !!dmy(x)))) {
      date = dmy(m);
    }
    if (!date && (m = take(new RegExp(`${B}ngay\\s+(\\d{1,2})${E}(?![/.\\-]\\d)`)))) {
      const d = Number(m[1]);
      for (let i = 0; i < 3 && !date; i++) {
        const c = new Date(today.getFullYear(), today.getMonth() + i, d);
        if (c.getDate() === d && c >= today) date = c;
      }
    }

    /* ---- giờ ---- */
    const hm = (x) => {
      const min = x[4] ? 30 : x[3] ? Number(x[3]) : 0;
      const h = applyPart(Number(x[2]), x[1] || x[5] || part);
      return h <= 23 && min <= 59 ? { h, m: min } : null;
    };
    if ((m = take(new RegExp(`${B}(?:${PART}\\s+)?(?:luc\\s+)?(\\d{1,2})\\s*(?:h|g|gio|:)\\s*(?:(\\d{1,2})|(ruoi))?\\s*(?:p|phut)?(?:\\s+${PART})?${E}`), (x) => !!hm(x)))) {
      time = hm(m);
    }

    /* ---- địa điểm: phần còn lại sau @ ---- */
    if ((m = take(/@\s*([^@]*)$/))) out.location = m.original.replace(/^@\s*/, '').replace(/\s+/g, ' ').trim();

    /* ---- hoàn thiện ---- */
    if (!date && time) {
      // chỉ có giờ: hôm nay nếu chưa qua, ngược lại ngày mai
      const t = new Date(today); t.setHours(time.h, time.m, 0, 0);
      date = t.getTime() > now ? today : addDays(today, 1);
    }
    if (byWeekday && time && date.getTime() === today.getTime()) {
      // "thứ 2 8h" gõ lúc 10h sáng thứ Hai => thứ Hai tuần sau
      const t = new Date(today); t.setHours(time.h, time.m, 0, 0);
      if (t.getTime() <= now) date = addDays(today, 7);
    }
    if (!date && out.repeat !== 'none') {
      date = out.repeat === 'weekdays' && (today.getDay() === 0 || today.getDay() === 6)
        ? addDays(today, today.getDay() === 6 ? 2 : 1) : today;
      dateFromRepeat = true;
    }

    let title = raw.replace(/\s+/g, ' ').trim()
      .replace(/^(?:luc|lúc|vao|vào)\s+|\s+(?:luc|lúc|vao|vào|,|-|–)$/giu, '')
      .replace(/[\s,;–-]+$/u, '')
      .trim();

    if (!out.kind) {
      const t = fold(title);
      // Câu có dấu => so đúng dấu ("hộp" ≠ "họp", "gấp" ≠ "gặp"); câu gõ không dấu => so bản không dấu.
      const accented = title.toLowerCase().normalize('NFC') !== t;
      const isEvent = !!out.location || (accented
        ? /(?<![\p{L}\d])(hẹn|gặp|họp|tiếp khách|sinh nhật|đám cưới|đám hỏi|đám giỗ|giỗ|phỏng vấn|khám bệnh|ăn trưa với|ăn tối với)(?![\p{L}\d])/iu.test(title.normalize('NFC'))
        : /(?<![a-z0-9])(hen|gap|hop|tiep khach|sinh nhat|dam cuoi|dam hoi|phong van|kham benh|an trua voi|an toi voi)(?![a-z0-9])/.test(t));
      out.kind = isEvent ? 'event' : 'task';
    }

    const value = {
      title,
      deadlineDate: date ? S.dateKey(date) : null,
      deadlineTime: date && time ? `${S.pad(time.h)}:${S.pad(time.m)}` : null,
      priority: out.priority,
      kind: out.kind,
      location: out.kind === 'event' ? out.location : '',
      repeat: date ? out.repeat : 'none',
      remindBefore: null,
      notes: out.kind !== 'event' && out.location ? `Địa điểm: ${out.location}` : ''
    };
    if (value.deadlineTime) value.remindBefore = out.remindBefore === undefined ? S.DEFAULT_REMIND[value.kind] : out.remindBefore;

    /* ---- nhãn xem trước ---- */
    const chips = [];
    chips.push({ type: 'kind', label: value.kind === 'event' ? '📅 Lịch hẹn' : '✓ Công việc' });
    if (value.deadlineDate) chips.push({ type: 'date', label: S.formatGroupDate(value.deadlineDate, now).replace(/^(Hôm nay|Ngày mai) · /, '$1, ') });
    if (value.deadlineTime) chips.push({ type: 'time', label: '⏰ ' + value.deadlineTime });
    if (value.location) chips.push({ type: 'location', label: '📍 ' + value.location });
    if (value.repeat !== 'none') chips.push({ type: 'repeat', label: '🔁 ' + S.repeatLabel(value.repeat, value.deadlineDate) + (dateFromRepeat ? ' (từ hôm nay)' : '') });
    if (value.deadlineTime) chips.push({ type: 'remind', label: '🔔 ' + S.remindLabel(value.remindBefore) });
    if (value.priority !== 'medium') chips.push({ type: 'priority', label: 'Ưu tiên ' + S.PRIORITY_LABEL[value.priority] });

    if (!title) return { ok: false, error: 'Nhập tên công việc hoặc lịch hẹn.', chips, value };
    if (value.deadlineDate && value.deadlineTime && S.deadlineMs(value) < now - 60000 && value.repeat === 'none') {
      chips.push({ type: 'warn', label: '⚠️ Thời điểm này đã qua' });
    }
    return { ok: true, value, chips };
  }

  const api = { parseQuick, fold };
  root.MeowTask.quick = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
