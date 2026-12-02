/*
 * Kiểm thử nghiệp vụ & lưu trữ của MeowTask.  Chạy: node --test tests/
 * chrome.storage.local được giả lập trong bộ nhớ CHỈ cho mục đích kiểm thử.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

/* ---------- giả lập chrome.storage.local (giữ dữ liệu qua JSON để giống thật) ---------- */
function installFakeChrome() {
  let db = {};
  const listeners = [];
  globalThis.chrome = {
    runtime: { id: 'test' },
    storage: {
      local: {
        async get(keys) {
          const ks = Array.isArray(keys) ? keys : [keys];
          const out = {};
          ks.forEach((k) => { if (k in db) out[k] = JSON.parse(JSON.stringify(db[k])); });
          return out;
        },
        async set(obj) {
          const changes = {};
          Object.entries(obj).forEach(([k, v]) => {
            changes[k] = { oldValue: db[k], newValue: JSON.parse(JSON.stringify(v)) };
            db[k] = JSON.parse(JSON.stringify(v));
          });
          listeners.forEach((l) => l(changes, 'local'));
        }
      },
      onChanged: { addListener: (l) => listeners.push(l), removeListener: () => {} }
    }
  };
  return { dump: () => db, reset: () => { db = {}; } };
}

const fake = installFakeChrome();
globalThis.MeowTask = {};
require('../storage/schema.js');
require('../storage/storage.js');
require('../storage/finance.js');
require('../storage/info.js');
require('../storage/water.js');
require('../storage/reminders.js');
require('../storage/backup.js');
require('../storage/quickparse.js');
require('../storage/sync.js');
const S = globalThis.MeowTask.schema;
const repo = globalThis.MeowTask.repo;
const store = globalThis.MeowTask.store;
const handle = globalThis.MeowTask.handleCommand;

const at = (y, m, d, hh = 9, mm = 0) => new Date(y, m - 1, d, hh, mm).getTime();
const NOW = at(2026, 11, 30, 10, 0);

test('validate: bắt buộc tiêu đề, cho phép không deadline', () => {
  assert.equal(S.validateTaskInput({ title: '   ' }).ok, false);
  assert.equal(S.validateTaskInput({}).errors.title, 'Vui lòng nhập tiêu đề công việc.');
  const ok = S.validateTaskInput({ title: '  Viết   báo cáo ' });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.title, 'Viết báo cáo');
  assert.equal(ok.value.deadlineDate, null);
  assert.equal(ok.value.priority, 'medium');
});

test('validate: ngày/giờ không hợp lệ, giờ không có ngày, ghi chú quá dài', () => {
  assert.ok(S.validateTaskInput({ title: 'a', deadlineDate: '2026-02-30' }).errors.deadlineDate);
  assert.ok(S.validateTaskInput({ title: 'a', deadlineTime: '10:00' }).errors.deadlineTime);
  assert.ok(S.validateTaskInput({ title: 'a', deadlineDate: '2026-12-01', deadlineTime: '25:00' }).errors.deadlineTime);
  assert.ok(S.validateTaskInput({ title: 'a', notes: 'x'.repeat(S.LIMITS.NOTES_MAX + 1) }).errors.notes);
});

test('ghi chú nhiều dòng & dài được giữ nguyên', () => {
  const notes = 'Dòng 1\nDòng 2\n\n- yêu cầu A\n' + 'x'.repeat(15000);
  const r = S.createTask({ title: 'Ghi chú dài', notes }, NOW);
  assert.equal(r.task.notes, notes);
});

test('tạo task: đủ trường, trạng thái pending, có lịch sử', () => {
  const r = S.createTask({ title: 'A', deadlineDate: '2026-12-01', deadlineTime: '14:30', priority: 'high', notes: 'n' }, NOW);
  assert.equal(r.ok, true);
  const t = r.task;
  for (const k of ['id', 'title', 'createdAt', 'updatedAt', 'deadlineDate', 'deadlineTime', 'priority', 'status', 'completedAt', 'notes']) {
    assert.ok(k in t, 'thiếu trường ' + k);
  }
  assert.equal(t.status, 'pending');
  assert.equal(t.completedAt, null);
  assert.equal(t.createdAt, NOW);
  assert.equal(t.history[0].action, 'created');
});

test('sửa task: giữ ngày tạo, cập nhật ngày sửa, không đổi id', () => {
  const t = S.createTask({ title: 'A' }, NOW).task;
  const later = NOW + 60000;
  const r = S.updateTask(t, { title: 'B', priority: 'low' }, later);
  assert.equal(r.task.id, t.id);
  assert.equal(r.task.createdAt, NOW);
  assert.equal(r.task.updatedAt, later);
  assert.deepEqual(r.changed.sort(), ['priority', 'title']);
  // không thay đổi gì => không đổi updatedAt
  const r2 = S.updateTask(r.task, { title: 'B' }, later + 1000);
  assert.equal(r2.changed.length, 0);
  assert.equal(r2.task.updatedAt, later);
});

test('hoàn thành ghi nhận thời gian; bỏ hoàn thành xóa thời gian cũ', () => {
  const t = S.createTask({ title: 'A' }, NOW).task;
  const doneAt = at(2026, 11, 30, 14, 35);
  const c = S.setCompleted(t, true, doneAt).task;
  assert.equal(c.status, 'completed');
  assert.equal(c.completedAt, doneAt);
  assert.equal(S.formatDateTime(c.completedAt), '14:35 ngày 30/11/2026');
  const u = S.setCompleted(c, false, doneAt + 1000).task;
  assert.equal(u.status, 'pending');
  assert.equal(u.completedAt, null);
});

test('phân loại theo ngày: hôm nay / sắp tới / quá hạn / đã xong / tất cả', () => {
  const mk = (o) => ({ ...S.createTask({ title: 'x', ...o }, at(2026, 11, 20)).task });
  const today = mk({ deadlineDate: '2026-11-30', deadlineTime: '18:00' });
  const todayPast = mk({ deadlineDate: '2026-11-30', deadlineTime: '08:00' }); // quá hạn trong ngày
  const yesterday = mk({ deadlineDate: '2026-11-29' });
  const tomorrow = mk({ deadlineDate: '2026-12-01' });
  const noDl = mk({});
  const oldDone = S.setCompleted(mk({ deadlineDate: '2026-11-25' }), true, at(2026, 11, 25)).task;
  const noDlDoneOld = S.setCompleted(mk({}), true, at(2026, 11, 28)).task;
  const all = [today, todayPast, yesterday, tomorrow, noDl, oldDone, noDlDoneOld];

  const ids = (v) => S.filterTasks(all, v, NOW).map((t) => t.id).sort();
  assert.deepEqual(ids('today'), [today, todayPast, yesterday, noDl].map((t) => t.id).sort());
  assert.deepEqual(ids('upcoming'), [tomorrow.id]);
  assert.deepEqual(ids('overdue'), [todayPast, yesterday].map((t) => t.id).sort());
  assert.deepEqual(ids('completed'), [oldDone, noDlDoneOld].map((t) => t.id).sort());
  assert.equal(ids('all').length, all.length);

  // deadline không có giờ chỉ quá hạn sau khi hết ngày
  assert.equal(S.isOverdue(mk({ deadlineDate: '2026-11-30' }), at(2026, 11, 30, 23, 58)), false);
  assert.equal(S.isOverdue(mk({ deadlineDate: '2026-11-30' }), at(2026, 12, 1, 0, 0)), true);
  // việc đã hoàn thành không bao giờ là quá hạn
  assert.equal(S.isOverdue(oldDone, NOW), false);
  // sắp đến hạn trong 24h
  assert.equal(S.isDueSoon(today, NOW), true);
  assert.equal(S.isDueSoon(mk({ deadlineDate: '2026-12-05' }), NOW), false);
});

test('qua ngày mới: không xóa, không tự hoàn thành, việc cũ chuyển sang Quá hạn', () => {
  const t = S.createTask({ title: 'Hôm qua', deadlineDate: '2026-11-30' }, NOW).task;
  const nextDay = at(2026, 12, 1, 8, 0);
  assert.equal(t.status, 'pending');
  assert.deepEqual(S.filterTasks([t], 'overdue', nextDay).length, 1);
  assert.deepEqual(S.filterTasks([t], 'today', nextDay).length, 1);
  assert.deepEqual(S.filterTasks([t], 'all', nextDay).length, 1);
  // hoàn thành việc trễ hạn trong ngày mới: vẫn nằm trong "Hôm nay", hết "Quá hạn"
  const done = S.setCompleted(t, true, nextDay).task;
  assert.equal(S.filterTasks([done], 'today', nextDay).length, 1);
  assert.equal(S.filterTasks([done], 'overdue', nextDay).length, 0);
  assert.equal(S.filterTasks([done], 'today', at(2026, 12, 2, 8, 0)).length, 0);
});

test('thống kê & phần trăm tiến độ', () => {
  const a = S.createTask({ title: 'a' }, NOW).task;
  const b = S.setCompleted(S.createTask({ title: 'b' }, NOW).task, true, NOW).task;
  const c = S.createTask({ title: 'c', deadlineDate: '2026-11-29' }, NOW).task;
  const st = S.computeStats([a, b, c], NOW);
  assert.deepEqual(st, { total: 3, completed: 1, pending: 2, overdue: 1, percent: 33 });
  assert.equal(S.computeStats([], NOW).percent, 0);
});

test('định dạng ngày tiếng Việt', () => {
  assert.equal(S.formatLongDate(new Date(2026, 10, 30)), 'Thứ Hai, ngày 30 tháng 11 năm 2026');
});

test('migrate: khởi tạo schema & chuẩn hoá dữ liệu hỏng mà không mất task', () => {
  const r = S.migrate({ meow_tasks: [{ id: 'x', title: 'Cũ', status: 'weird', priority: '???' }, null, { id: 'x', title: 'dup' }] }, NOW);
  assert.equal(r.changed, true);
  assert.equal(r.data.meow_meta.schemaVersion, S.SCHEMA_VERSION);
  assert.equal(r.data.meow_tasks.length, 1);
  assert.equal(r.data.meow_tasks[0].status, 'pending');
  assert.equal(r.data.meow_tasks[0].priority, 'medium');
  // chạy lại trên dữ liệu đã chuẩn => không đổi
  const again = S.migrate({ ...r.data }, NOW);
  assert.equal(again.changed, false);
});

test('repo: CRUD qua handleCommand và lưu vào chrome.storage.local', async () => {
  fake.reset();
  await repo.ensureSchema();
  const created = await handle({ type: 'task:create', payload: { data: { title: 'Mua sữa cho mèo', priority: 'high' } } });
  assert.equal(created.ok, true);
  const id = created.task.id;
  assert.equal(fake.dump().meow_tasks.length, 1);

  const bad = await handle({ type: 'task:create', payload: { data: { title: '' } } });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.title);
  assert.equal(fake.dump().meow_tasks.length, 1);

  const upd = await handle({ type: 'task:update', payload: { id, data: { title: 'Mua pate cho mèo', notes: 'Hai hộp' } } });
  assert.equal(upd.ok, true);
  assert.equal(fake.dump().meow_tasks.length, 1, 'sửa không được tạo task mới');
  assert.equal(fake.dump().meow_tasks[0].title, 'Mua pate cho mèo');
  assert.equal(fake.dump().meow_tasks[0].createdAt, created.task.createdAt);

  const done = await handle({ type: 'task:setCompleted', payload: { id, completed: true } });
  assert.equal(done.task.status, 'completed');
  assert.ok(Number.isFinite(fake.dump().meow_tasks[0].completedAt));

  const undo = await handle({ type: 'task:setCompleted', payload: { id, completed: false } });
  assert.equal(undo.task.completedAt, null);

  const del = await handle({ type: 'task:delete', payload: { id } });
  assert.equal(del.ok, true);
  assert.equal(fake.dump().meow_tasks.length, 0);
  const del2 = await handle({ type: 'task:delete', payload: { id } });
  assert.equal(del2.ok, false);
});

test('repo: nhiều lệnh đồng thời không ghi đè lẫn nhau', async () => {
  fake.reset();
  await repo.ensureSchema();
  await Promise.all(Array.from({ length: 25 }, (_, i) => repo.create({ title: 'Việc ' + i })));
  assert.equal(fake.dump().meow_tasks.length, 25);
});

test('store: đọc lại dữ liệu sau "khởi động lại" & nhận thay đổi giữa các tab', async () => {
  fake.reset();
  await repo.ensureSchema();
  await repo.create({ title: 'Giữ lại sau restart' });
  const state = await store.loadAll();
  assert.equal(state.tasks[0].title, 'Giữ lại sau restart');
  assert.equal(state.settings.catVisible, true);

  let got = null;
  store.subscribe((p) => { got = p; });
  await store.patchUi({ catPos: { fx: 0.2, fy: 0.5 }, by: 'tabA' });
  assert.deepEqual(got.ui.catPos, { fx: 0.2, fy: 0.5 });
  assert.equal(got.ui.by, 'tabA');
  await store.patchSettings({ catVisible: false });
  assert.equal((await store.loadAll()).settings.catVisible, false);
  assert.deepEqual((await store.loadAll()).ui.catPos, { fx: 0.2, fy: 0.5 });
});

/* =====================  v1.1: lịch hẹn & nhắc việc  ===================== */
const R = globalThis.MeowTask.reminders;

function mk(input, now = NOW - 60 * 60 * 1000) {
  const r = S.createTask(input, now);
  assert.ok(r.ok, JSON.stringify(r.errors));
  return r.task;
}

test('schema v2: lịch hẹn có địa điểm & nhắc trước; nhắc bị tắt khi không có giờ', () => {
  const ev = mk({ title: 'Tiếp khách ABC', kind: 'event', location: '  Nhà hàng  Sen ', deadlineDate: '2026-11-30', deadlineTime: '12:00', remindBefore: 60 });
  assert.equal(ev.kind, 'event');
  assert.equal(ev.location, 'Nhà hàng Sen');
  assert.equal(ev.remindBefore, 60);
  const noTime = mk({ title: 'a', deadlineDate: '2026-11-30', remindBefore: 15 });
  assert.equal(noTime.remindBefore, null);
  const task = mk({ title: 'b', location: 'bỏ qua', deadlineDate: '2026-11-30', deadlineTime: '12:00', remindBefore: 7 });
  assert.equal(task.kind, 'task');
  assert.equal(task.location, '');
  assert.equal(task.remindBefore, 15, 'giá trị lạ => mặc định');
});

test('migrate v1 -> v2: giữ việc cũ, bật nhắc mặc định cho việc có giờ, bổ sung thiết lập mới', () => {
  const old = { id: 'x1', title: 'Việc cũ', deadlineDate: '2026-12-01', deadlineTime: '09:00', priority: 'high', status: 'pending', createdAt: 1, updatedAt: 1, notes: '', history: [] };
  const r = S.migrate({ meow_meta: { schemaVersion: 1 }, meow_tasks: [old], meow_settings: { catVisible: false, sleepAfterMinutes: 5 }, meow_ui: {} });
  assert.equal(r.data.meow_meta.schemaVersion, S.SCHEMA_VERSION);
  assert.equal(r.data.meow_tasks[0].remindBefore, 15);
  assert.equal(r.data.meow_tasks[0].kind, 'task');
  assert.equal(r.data.meow_settings.catVisible, false, 'giữ thiết lập cũ');
  assert.equal(r.data.meow_settings.digestTime, '07:30');
});

test('nhắc việc: đúng thời điểm, chỉ một lần, sửa giờ thì nhắc lại', () => {
  const t = mk({ title: 'Tiếp khách', kind: 'event', deadlineDate: '2026-11-30', deadlineTime: '12:00', remindBefore: 60 });
  const cfg = { digestEnabled: false, previewEnabled: false };
  let p = R.planReminders([t], null, cfg, at(2026, 11, 30, 10, 59));
  assert.equal(p.notifications.length, 0, 'chưa tới giờ nhắc');
  p = R.planReminders([t], p.state, cfg, at(2026, 11, 30, 11, 0));
  assert.equal(p.notifications.length, 1);
  assert.match(p.notifications[0].message, /còn 60 phút/);
  assert.deepEqual(p.notifications[0].buttons.length, 2);
  p = R.planReminders([t], p.state, cfg, at(2026, 11, 30, 11, 5));
  assert.equal(p.notifications.length, 0, 'không nhắc trùng');
  const moved = S.updateTask(t, { deadlineTime: '15:00' }).task;
  p = R.planReminders([moved], p.state, cfg, at(2026, 11, 30, 14, 0));
  assert.equal(p.notifications.length, 1, 'đổi giờ => nhắc lại');
});

test('nhắc việc: snooze 10 phút, bỏ qua việc đã xong / nhắc quá cũ / tắt thông báo', () => {
  const t = mk({ title: 'Gọi khách', deadlineDate: '2026-11-30', deadlineTime: '12:00', remindBefore: 15 });
  const cfg = { digestEnabled: false, previewEnabled: false };
  let p = R.planReminders([t], null, cfg, at(2026, 11, 30, 11, 45));
  assert.equal(p.notifications.length, 1);
  let st = R.snooze(p.state, t.id, at(2026, 11, 30, 11, 46));
  p = R.planReminders([t], st, cfg, at(2026, 11, 30, 11, 50));
  assert.equal(p.notifications.length, 0);
  p = R.planReminders([t], p.state, cfg, at(2026, 11, 30, 11, 56));
  assert.equal(p.notifications.length, 1, 'nhắc lại sau snooze');
  assert.match(p.notifications[0].title, /⏰/);

  const done = S.setCompleted(t, true).task;
  assert.equal(R.planReminders([done], null, cfg, at(2026, 11, 30, 11, 50)).notifications.length, 0);
  assert.equal(R.planReminders([t], null, cfg, at(2026, 11, 30, 19, 0)).notifications.length, 0, 'trễ > 6 giờ: bỏ qua');
  assert.equal(R.planReminders([t], null, { ...cfg, notifyEnabled: false }, at(2026, 11, 30, 11, 50)).notifications.length, 0);
});

test('tóm tắt buổi sáng & báo trước ngày mai: mỗi ngày một lần, liệt kê lịch hẹn', () => {
  const ev = mk({ title: 'Tiếp khách ABC', kind: 'event', location: 'Văn phòng', deadlineDate: '2026-11-30', deadlineTime: '09:00', remindBefore: null });
  const todo = mk({ title: 'Gửi báo giá', deadlineDate: '2026-11-30' });
  const late = mk({ title: 'Việc trễ', deadlineDate: '2026-11-28' });
  const tmr = mk({ title: 'Họp đối tác', kind: 'event', deadlineDate: '2026-12-01', deadlineTime: '14:00' });
  const tasks = [ev, todo, late, tmr];
  const cfg = { notifyEnabled: false };

  let p = R.planReminders(tasks, null, cfg, at(2026, 11, 30, 7, 0));
  assert.equal(p.notifications.length, 0, 'chưa tới 7:30');
  p = R.planReminders(tasks, p.state, cfg, at(2026, 11, 30, 7, 30));
  assert.equal(p.notifications.length, 1);
  const d = p.notifications[0];
  assert.equal(d.kind, 'digest');
  assert.match(d.title, /1 lịch hẹn, 1 việc/);
  assert.match(d.message, /📅 09:00 Tiếp khách ABC – Văn phòng/);
  assert.match(d.message, /1 việc quá hạn/);
  p = R.planReminders(tasks, p.state, cfg, at(2026, 11, 30, 12, 0));
  assert.equal(p.notifications.length, 0, 'một lần mỗi ngày');

  p = R.planReminders(tasks, p.state, cfg, at(2026, 11, 30, 20, 0));
  assert.equal(p.notifications.length, 1);
  assert.equal(p.notifications[0].kind, 'preview');
  assert.match(p.notifications[0].message, /14:00 Họp đối tác/);

  p = R.planReminders(tasks, p.state, cfg, at(2026, 12, 1, 8, 0));
  assert.equal(p.notifications.filter((n) => n.kind === 'digest').length, 1, 'ngày mới => tóm tắt mới');
});

test('badge: đếm việc hôm nay + quá hạn', () => {
  const a = mk({ title: 'a', deadlineDate: '2026-11-30' });
  const b = mk({ title: 'b', deadlineDate: '2026-11-29' });
  const c = mk({ title: 'c', deadlineDate: '2026-12-05' });
  const b2 = R.badgeInfo([a, b, c], NOW);
  assert.equal(b2.text, '2');
  assert.equal(b2.overdue, 1);
  assert.equal(R.badgeInfo([c], NOW).text, '');
});

/* =====================  v1.2: lặp lại  ===================== */

test('nextOccurrence: hằng ngày / T2–T6 / tuần / tháng (bám ngày gốc) / năm (29/02)', () => {
  const n = S.nextOccurrence;
  assert.equal(n('daily', '2026-11-30', '2026-11-30'), '2026-12-01');
  assert.equal(n('weekdays', '2026-11-27', '2026-11-27'), '2026-11-30', 'Thứ Sáu → Thứ Hai');
  assert.equal(n('weekly', '2026-11-30', '2026-12-02'), '2026-12-07', 'luôn vào Thứ Hai');
  assert.equal(n('monthly', '2026-01-31', '2026-01-31'), '2026-02-28');
  assert.equal(n('monthly', '2026-01-31', '2026-02-28'), '2026-03-31', 'không bị trôi về 28');
  assert.equal(n('monthly', '2026-12-15', '2026-12-31'), '2027-01-15', 'qua năm mới');
  assert.equal(n('yearly', '2024-02-29', '2025-01-01'), '2025-02-28');
  assert.equal(n('yearly', '2024-02-29', '2027-12-31'), '2028-02-29');
  assert.equal(n('daily', '2026-12-05', '2026-11-30'), '2026-12-05', 'không trước ngày bắt đầu');
  assert.equal(n('none', '2026-12-05', '2026-11-30'), null);
});

test('lặp lại: cần có ngày; sửa ngày/kiểu lặp thì đổi mốc, sửa việc khác thì giữ mốc', () => {
  assert.ok(S.validateTaskInput({ title: 'a', repeat: 'weekly' }).errors.repeat);
  const t = mk({ title: 'Họp giao ban', kind: 'event', deadlineDate: '2026-01-31', deadlineTime: '08:00', repeat: 'monthly' });
  assert.equal(t.repeatAnchor, '2026-01-31');
  const moved = { ...t, deadlineDate: '2026-02-28' };            // đã chuyển sang lần sau
  assert.equal(S.updateTask(moved, { title: 'Họp giao ban tháng' }).task.repeatAnchor, '2026-01-31');
  assert.equal(S.updateTask(moved, { deadlineDate: '2026-03-10' }).task.repeatAnchor, '2026-03-10');
  assert.equal(S.updateTask(moved, { repeat: 'none' }).task.repeatAnchor, null);
});

test('hoàn thành việc lặp: lưu bản đã xong + chuyển sang lần sau hôm nay (qua repo)', async () => {
  fake.reset();
  await repo.ensureSchema();
  const today = S.dateKey(new Date());
  const c = await repo.create({ title: 'Nộp báo cáo tuần', deadlineDate: today, deadlineTime: '17:00', repeat: 'weekly', remindBefore: 15 });
  const r = await handle({ type: 'task:setCompleted', payload: { id: c.task.id, completed: true } });
  assert.equal(r.ok, true);
  assert.equal(r.recurring, true);
  const all = await repo.readTasks();
  assert.equal(all.length, 2);
  const series = all.find((t) => t.id === c.task.id);
  const done = all.find((t) => t.id !== c.task.id);
  assert.equal(series.status, 'pending');
  assert.equal(series.deadlineDate, S.nextOccurrence('weekly', today, today));
  assert.equal(done.status, 'completed');
  assert.equal(done.repeat, 'none');
  assert.equal(done.seriesId, c.task.id);
  assert.equal(done.deadlineDate, today);
  assert.ok(S.inView(done, 'today'), 'bản đã xong được tính vào tiến độ hôm nay');

  const s = await handle({ type: 'task:skip', payload: { id: c.task.id } });
  assert.equal(s.task.deadlineDate, S.nextOccurrence('weekly', today, series.deadlineDate), 'bỏ qua → thêm 1 tuần');
  assert.equal((await repo.readTasks()).length, 2, 'bỏ qua không tạo bản đã xong');
});

test('lịch hẹn lặp đã qua 2 giờ thì tự chuyển sang lần kế tiếp; việc thường thì không', () => {
  const ev = mk({ title: 'Tiếp khách định kỳ', kind: 'event', deadlineDate: '2026-11-23', deadlineTime: '09:00', repeat: 'weekly' });
  assert.equal(S.rollPassedEvent(ev, at(2026, 11, 23, 10, 30)), null, 'mới qua 1.5 giờ: giữ nguyên');
  const rolled = S.rollPassedEvent(ev, at(2026, 11, 30, 12, 0));
  assert.equal(rolled.deadlineDate, '2026-12-07', 'máy tắt 1 tuần vẫn nhảy đúng lần chưa qua');
  assert.equal(rolled.history.filter((h) => h.action === 'rolled').length, 1);
  const bday = mk({ title: 'Sinh nhật mẹ', kind: 'event', deadlineDate: '2026-11-29', repeat: 'yearly' });
  assert.equal(S.rollPassedEvent(bday, at(2026, 11, 30, 9, 0)).deadlineDate, '2027-11-29');
  const task = mk({ title: 'Việc', deadlineDate: '2026-11-23', deadlineTime: '09:00', repeat: 'weekly' });
  assert.equal(S.rollPassedEvent(task, at(2026, 11, 30, 12, 0)), null, 'việc lặp phải tự đánh dấu xong');
});

test('migrate v2 -> v3: thêm repeat = none, giữ dữ liệu', () => {
  const v2 = { id: 'y', title: 'Hẹn', kind: 'event', location: 'VP', deadlineDate: '2026-12-01', deadlineTime: '09:00', remindBefore: 60, priority: 'low', status: 'pending', createdAt: 1, updatedAt: 1, notes: '', history: [] };
  const r = S.migrate({ meow_meta: { schemaVersion: 2 }, meow_tasks: [v2], meow_settings: { ...S.DEFAULT_SETTINGS }, meow_ui: {} });
  const t = r.data.meow_tasks[0];
  assert.equal(r.data.meow_meta.schemaVersion, 3);
  assert.equal(t.repeat, 'none');
  assert.equal(t.repeatAnchor, null);
  assert.equal(t.remindBefore, 60, 'giữ lựa chọn nhắc');
  assert.equal(t.location, 'VP');
});

/* =====================  v1.3: sao lưu & khôi phục  ===================== */
const B = globalThis.MeowTask.backup;

test('sao lưu: xuất -> đọc lại giữ nguyên dữ liệu; từ chối file lạ / file mới hơn', () => {
  const a = mk({ title: 'Tiếp khách', kind: 'event', location: 'VP', deadlineDate: '2026-12-01', deadlineTime: '09:00', remindBefore: 60, repeat: 'monthly' });
  const b = mk({ title: 'Ghi chú "dài"', notes: 'dòng 1\ndòng 2' });
  const file = JSON.stringify(B.buildExport([a, b], { ...S.DEFAULT_SETTINGS, digestTime: '06:45', lastExportAt: 5 }));
  const p = B.parseImport(file);
  assert.equal(p.ok, true);
  assert.deepEqual(p.tasks, [a, b]);
  assert.equal(p.settings.digestTime, '06:45');
  assert.equal('lastExportAt' in p.settings, false);
  assert.equal(B.parseImport('xin chào').ok, false);
  assert.equal(B.parseImport('{"foo":1}').ok, false);
  assert.match(B.parseImport(JSON.stringify({ app: 'meowtask-backup', format: 1, schemaVersion: 99, tasks: [] })).error, /mới hơn/);
  assert.equal(B.parseImport('\uFEFF' + file).ok, true, 'chấp nhận BOM');
});

test('sao lưu: file v1 cũ được nâng cấp, mục hỏng bị bỏ qua', () => {
  const v1 = { id: 'o1', title: 'Việc cũ', deadlineDate: '2026-12-01', deadlineTime: '10:00', priority: 'high', status: 'pending', createdAt: 1, updatedAt: 1, notes: '', history: [] };
  const p = B.parseImport(JSON.stringify({ app: 'meowtask-backup', format: 1, schemaVersion: 1, tasks: [v1, null, { title: 'không id' }] }));
  assert.equal(p.ok, true);
  assert.equal(p.tasks.length, 1);
  assert.equal(p.dropped, 2);
  assert.equal(p.tasks[0].remindBefore, 15);
  assert.equal(p.tasks[0].repeat, 'none');
});

test('gộp: thêm mục mới, giữ bản cập nhật mới hơn, không xóa gì', () => {
  const a = mk({ title: 'A' }), b = mk({ title: 'B' });
  const bNewer = { ...b, title: 'B (sửa)', updatedAt: b.updatedAt + 1000 };
  const aOlder = { ...a, title: 'A cũ', updatedAt: a.updatedAt - 1000 };
  const c = mk({ title: 'C' });
  const r = B.mergeTasks([a, b], [aOlder, bNewer, c]);
  assert.deepEqual(r.stats, { added: 1, updated: 1, unchanged: 1 });
  assert.deepEqual(r.tasks.map((t) => t.title), ['A', 'B (sửa)', 'C']);
  const pv = B.previewImport([a, b, mk({ title: 'chỉ trên máy' })], [c]);
  assert.equal(pv.replaceRemoves, 3);
});

test('CSV: có BOM, escape dấu phẩy/ngoặc kép/xuống dòng, chống chèn công thức', () => {
  const t = mk({ title: '=SUM(A1), "x"', notes: 'a\nb', deadlineDate: '2026-12-01' });
  const csv = B.toCSV([t]);
  assert.ok(csv.startsWith('\uFEFFLoại,Tiêu đề'));
  assert.ok(csv.includes(`"'=SUM(A1), ""x"""`));
  assert.ok(csv.includes('"a\nb"'));
  assert.ok(csv.includes('01/12/2026'));
});

test('bản sao tự động: mỗi ngày một bản, giữ 7 bản ngày + 3 bản khác', () => {
  const tasks = [mk({ title: 'x' })];
  let list = [];
  for (let i = 0; i < 10; i++) list = B.addSnapshot(list, tasks, 'daily', at(2026, 11, 1 + i, 8));
  for (let i = 0; i < 5; i++) list = B.addSnapshot(list, tasks, 'before-import', at(2026, 11, 20, 8, i));
  assert.equal(list.filter((s) => s.reason === 'daily').length, 7);
  assert.equal(list.filter((s) => s.reason !== 'daily').length, 3);
  assert.equal(B.needsDailySnapshot(list, tasks, at(2026, 11, 10, 20)), false, 'đã có bản hôm nay');
  assert.equal(B.needsDailySnapshot(list, tasks, at(2026, 11, 11, 8)), true);
  assert.equal(B.needsDailySnapshot(list, [], at(2026, 11, 11, 8)), false, 'không có việc thì không lưu');
});

test('khôi phục qua repo: gộp / thay thế / quay lại bản sao, luôn lưu bản trước khi ghi đè', async () => {
  fake.reset();
  await repo.ensureSchema();
  const a = (await repo.create({ title: 'Đang có' })).task;
  const fromFile = [mk({ title: 'Từ file 1' }), mk({ title: 'Từ file 2' })];

  let r = await handle({ type: 'task:import', payload: { tasks: fromFile, mode: 'merge' } });
  assert.equal(r.ok, true);
  assert.deepEqual(r.stats, { added: 2, updated: 0, unchanged: 0 });
  assert.equal((await repo.readTasks()).length, 3, "sau khi gộp");
  let snaps = await B.readSnapshots();
  assert.equal(snaps.length, 1);
  assert.equal(snaps[0].reason, 'before-import');
  assert.equal(snaps[0].tasks.length, 1);

  r = await handle({ type: 'task:import', payload: { tasks: [fromFile[0]], settings: { digestTime: '06:00' }, mode: 'replace' } });
  assert.equal(r.ok, true);
  assert.deepEqual((await repo.readTasks()).map((t) => t.title), ['Từ file 1']);
  assert.equal(fake.dump().meow_settings.digestTime, '06:00', 'thay thế => khôi phục cả cài đặt');

  snaps = await B.readSnapshots();
  const beforeReplace = snaps.find((s) => s.tasks.length === 3);
  r = await handle({ type: 'task:restoreSnapshot', payload: { id: beforeReplace.id } });
  assert.equal(r.ok, true);
  assert.equal((await repo.readTasks()).length, 3, "sau khi quay lại");
  assert.ok((await repo.readTasks()).some((t) => t.id === a.id));
  assert.equal((await handle({ type: 'task:restoreSnapshot', payload: { id: 'khong-co' } })).ok, false);

  await B.ensureDailySnapshot(repo);
  await B.ensureDailySnapshot(repo);
  assert.equal((await B.readSnapshots()).filter((s) => s.reason === 'daily').length, 1);
});

test('nhắc sao lưu: chưa từng xuất hoặc quá 14 ngày', () => {
  assert.equal(B.exportOverdue({ lastExportAt: null }, 3), true);
  assert.equal(B.exportOverdue({ lastExportAt: NOW - 3 * 86400000 }, 3, NOW), false);
  assert.equal(B.exportOverdue({ lastExportAt: NOW - 15 * 86400000 }, 3, NOW), true);
  assert.equal(B.exportOverdue({ lastExportAt: null }, 0), false);
});

/* =====================  v1.4: thêm nhanh  ===================== */
const Q = globalThis.MeowTask.quick;
const QNOW = at(2026, 11, 30, 10, 0); // Thứ Hai 30/11/2026 10:00
const qp = (s) => Q.parseQuick(s, QNOW).value;

test('thêm nhanh: lịch hẹn đầy đủ (ngày, giờ, địa điểm, ưu tiên), giữ dấu tiêu đề', () => {
  const v = qp('Tiếp khách ABC mai 9h @Nhà hàng Sen !cao');
  assert.deepEqual(
    { title: v.title, kind: v.kind, d: v.deadlineDate, t: v.deadlineTime, loc: v.location, p: v.priority, r: v.remindBefore },
    { title: 'Tiếp khách ABC', kind: 'event', d: '2026-12-01', t: '09:00', loc: 'Nhà hàng Sen', p: 'high', r: 60 }
  );
});

test('thêm nhanh: gõ không dấu, buổi trong ngày, giờ rưỡi', () => {
  let v = qp('gui bao gia thu 6 3h chieu');
  assert.equal(v.title, 'gui bao gia');
  assert.equal(v.deadlineDate, '2026-12-04');
  assert.equal(v.deadlineTime, '15:00');
  v = qp('Mua quà tối nay 8h !thấp');
  assert.deepEqual([v.deadlineDate, v.deadlineTime, v.priority], ['2026-11-30', '20:00', 'low']);
  v = qp('Ăn trưa với đối tác lúc 12h rưỡi');
  assert.equal(v.deadlineTime, '12:30');
  assert.equal(v.kind, 'event', '"ăn trưa với" là lịch hẹn');
  v = qp('Gặp khách chiều mai 2h');
  assert.deepEqual([v.deadlineDate, v.deadlineTime], ['2026-12-01', '14:00']);
});

test('thêm nhanh: các kiểu ngày', () => {
  assert.equal(qp('a mốt').deadlineDate, '2026-12-02');
  assert.equal(qp('a t4 tuần sau').deadlineDate, '2026-12-09');
  assert.equal(qp('a chủ nhật').deadlineDate, '2026-12-06');
  assert.equal(qp('a cuối tuần').deadlineDate, '2026-12-05');
  assert.equal(qp('a 20/12').deadlineDate, '2026-12-20');
  assert.equal(qp('a 15/3').deadlineDate, '2027-03-15', 'ngày đã qua trong năm => năm sau');
  assert.equal(qp('a 31/12/2027').deadlineDate, '2027-12-31');
  assert.equal(qp('a ngày 5').deadlineDate, '2026-12-05');
  assert.equal(qp('Gọi khách 15h').deadlineDate, '2026-11-30', 'chỉ có giờ, chưa qua => hôm nay');
  assert.equal(qp('Gọi khách 9h').deadlineDate, '2026-12-01', 'chỉ có giờ, đã qua => ngày mai');
  assert.equal(qp('Họp thứ 2 8h').deadlineDate, '2026-12-07', 'thứ Hai 8h đã qua => tuần sau');
  assert.equal(qp('Họp thứ 2 14h').deadlineDate, '2026-11-30');
});

test('thêm nhanh: lặp lại & nhắc', () => {
  let v = qp('Họp giao ban hằng tuần thứ 2 8h30');
  assert.deepEqual([v.repeat, v.deadlineDate, v.title], ['weekly', '2026-12-07', 'Họp giao ban']);
  v = qp('Sinh nhật mẹ 15/3 hằng năm');
  assert.deepEqual([v.repeat, v.kind, v.deadlineDate], ['yearly', 'event', '2027-03-15']);
  v = qp('Uống thuốc mỗi ngày 21h nhắc 5p');
  assert.deepEqual([v.repeat, v.deadlineTime, v.remindBefore], ['daily', '21:00', 5]);
  v = qp('Báo cáo cuối ngày ngày thường 17h');
  assert.equal(v.repeat, 'weekdays');
  v = qp('Tưới cây mỗi thứ 3');
  assert.deepEqual([v.repeat, v.deadlineDate, v.title], ['weekly', '2026-12-01', 'Tưới cây']);
  assert.equal(qp('họp 16h nhắc trước 2 tiếng').remindBefore, 120);
  assert.equal(qp('họp 16h nhắc trước 1 ngày').remindBefore, 1440);
  assert.equal(qp('họp 16h không nhắc').remindBefore, null);
  assert.equal(qp('họp 16h nhắc 20p').remindBefore, 15, 'làm tròn về mức gần nhất');
});

test('thêm nhanh: không hiểu nhầm tên người, lá thư, số thường', () => {
  let v = qp('Gặp chị Mai');
  assert.deepEqual([v.title, v.deadlineDate], ['Gặp chị Mai', null]);
  v = qp('Gặp chị Mai mai 10h30');
  assert.deepEqual([v.title, v.deadlineDate, v.deadlineTime], ['Gặp chị Mai', '2026-12-01', '10:30']);
  v = qp('Gửi thư 2 bản cho khách');
  assert.deepEqual([v.title, v.deadlineDate], ['Gửi thư 2 bản cho khách', null]);
  v = qp('Mua 3 hộp sữa');
  assert.deepEqual([v.title, v.deadlineDate, v.kind], ['Mua 3 hộp sữa', null, 'task']);
  assert.equal(qp('Review code 9.45').deadlineDate, null, '9.45 không phải ngày hợp lệ');
});

test('thêm nhanh: #loại, @địa điểm với việc thường, câu trống', () => {
  let v = qp('#việc gặp kế toán lấy hóa đơn mai');
  assert.equal(v.kind, 'task');
  v = qp('#hẹn khám răng 31/12 16h');
  assert.deepEqual([v.kind, v.title], ['event', 'khám răng']);
  v = qp('#việc mua mực in @Nhà sách');
  assert.deepEqual([v.kind, v.location, v.notes], ['task', '', 'Địa điểm: Nhà sách']);
  const r = Q.parseQuick('mai 9h', QNOW);
  assert.equal(r.ok, false);
  assert.ok(r.error);
  const ok = Q.parseQuick('Tiếp khách mai 9h', QNOW);
  assert.ok(ok.chips.some((c) => c.type === 'time' && /09:00/.test(c.label)));
  assert.equal(S.validateTaskInput(ok.value).ok, true, 'kết quả hợp lệ để lưu');
});

/* =====================  v1.5: đồng bộ giữa các máy  ===================== */
const SY = globalThis.MeowTask.sync;

function makeArea() {
  const db = {};
  return {
    dump: () => db,
    async get(keys) {
      if (keys === null || keys === undefined) return JSON.parse(JSON.stringify(db));
      const ks = Array.isArray(keys) ? keys : [keys];
      const out = {};
      ks.forEach((k) => { if (k in db) out[k] = JSON.parse(JSON.stringify(db[k])); });
      return out;
    },
    async set(obj) { Object.entries(obj).forEach(([k, v]) => { db[k] = JSON.parse(JSON.stringify(v)); }); },
    async remove(keys) { (Array.isArray(keys) ? keys : [keys]).forEach((k) => delete db[k]); }
  };
}

/** Giả lập nhiều máy: mỗi máy một storage.local riêng, chung một storage.sync. */
function makeDevices() {
  const realLocal = globalThis.chrome.storage.local;
  const shared = makeArea();
  globalThis.chrome.storage.sync = shared;
  const devs = { A: makeArea(), B: makeArea() };
  const on = async (name, fn) => {
    globalThis.chrome.storage.local = devs[name];
    try { return await fn(); } finally { globalThis.chrome.storage.local = realLocal; }
  };
  return { shared, devs, on };
}
const titles = async (on, name) => on(name, async () => (await repo.readTasks()).map((t) => t.title).sort());

test('mergeSync: bản mới hơn thắng, giữ lịch sử máy này, dấu xóa, sửa sau khi xóa thì giữ', () => {
  const a = { ...mk({ title: 'A' }), updatedAt: 100 };
  const b = { ...mk({ title: 'B' }), updatedAt: 100 };
  const c = { ...mk({ title: 'C' }), updatedAt: 100 };
  const remoteA = { ...a, title: 'A (máy kia sửa)', updatedAt: 200, history: undefined };
  const remoteB = { ...b, title: 'B cũ', updatedAt: 50 };
  const d = { ...mk({ title: 'D mới từ máy kia' }), updatedAt: 150 };
  const r = SY.mergeSync([a, b, c], {}, { tasks: [remoteA, remoteB, d], tombs: { [c.id]: 300 } }, 1000);
  assert.deepEqual(r.tasks.map((t) => t.title), ['A (máy kia sửa)', 'B', 'D mới từ máy kia']);
  assert.deepEqual(r.tasks[0].history, a.history, 'giữ lịch sử cục bộ');
  assert.deepEqual(r.stats, { added: 1, updated: 1, removed: 1 });
  assert.equal(r.localChanged, true);
  // máy kia xóa C lúc 300, nhưng máy này sửa C lúc 400 => giữ C, bỏ dấu xóa
  const c2 = { ...c, updatedAt: 400 };
  const r2 = SY.mergeSync([c2], {}, { tasks: [], tombs: { [c.id]: 300 } }, 1000);
  assert.equal(r2.tasks.length, 1);
  assert.equal(c.id in r2.tombs, false);
  // không có gì mới => không đổi
  assert.equal(SY.mergeSync([a], {}, { tasks: [a], tombs: {} }, 1000).localChanged, false);
});

test('nén + chia mảnh: giải mã lại đúng, mỗi mảnh < 8 KB, phát hiện dữ liệu về dở', async () => {
  const tasks = [];
  for (let i = 0; i < 300; i++) {
    tasks.push(mk({ title: `Tiếp khách công ty số ${i}`, kind: 'event', location: 'Văn phòng tầng ' + i,
      deadlineDate: '2026-12-01', deadlineTime: '09:00', notes: 'Chuẩn bị tài liệu, báo giá và hợp đồng mẫu. '.repeat(5) }));
  }
  const built = await SY.buildRemote(tasks, { x: 5 }, NOW);
  assert.equal(built.ok, true);
  assert.ok(built.chunks.length > 1);
  assert.ok(built.chunks.every((c) => c.length <= SY.CHUNK_CHARS));
  assert.ok(built.chars < JSON.stringify(tasks).length / 3, 'nén tốt (> 3 lần)');
  const all = { [SY.META]: { v: 1, hash: built.hash, n: built.chunks.length } };
  built.chunks.forEach((c, i) => { all[SY.CHUNK_PREFIX + i] = c; });
  const dec = await SY.decodeRemote(all);
  assert.equal(dec.ok, true);
  assert.equal(dec.data.tasks.length, 300);
  assert.equal(dec.data.tasks[0].history, undefined, 'không gửi lịch sử');
  assert.deepEqual(dec.data.tombs, { x: 5 });
  delete all[SY.CHUNK_PREFIX + '1'];
  assert.equal((await SY.decodeRemote(all)).incomplete, true);
  assert.equal((await SY.decodeRemote({})).empty, true);
});

test('vượt dung lượng: bỏ việc đã xong cũ trước, không bao giờ bỏ việc chưa xong', async () => {
  const rnd = () => Math.random().toString(36).slice(2).repeat(6);
  const mkDone = (i, daysAgo) => S.setCompleted(mk({ title: 'Xong ' + i + ' ' + rnd() }), true, NOW - daysAgo * 86400000).task;
  const pending = [mk({ title: 'Chưa xong 1' }), mk({ title: 'Chưa xong 2' })];
  const done = [];
  for (let i = 0; i < 200; i++) done.push(mkDone(i, i));
  const built = await SY.buildRemote(pending.concat(done), {}, NOW, 4000);
  assert.equal(built.ok, true);
  assert.ok(built.chars <= 4000);
  assert.ok(built.trimmed > 0);
  const all = { [SY.META]: { v: 1, hash: built.hash, n: built.chunks.length } };
  built.chunks.forEach((c, i) => { all[SY.CHUNK_PREFIX + i] = c; });
  const dec = await SY.decodeRemote(all);
  const ids = new Set(dec.data.tasks.map((t) => t.id));
  assert.ok(pending.every((t) => ids.has(t.id)), 'giữ đủ việc chưa xong');
  assert.ok(ids.has(done[0].id) && !ids.has(done[199].id), 'giữ việc xong gần đây, bỏ việc xong lâu');
  const tooMany = [];
  for (let i = 0; i < 400; i++) tooMany.push(mk({ title: rnd() }));
  assert.equal((await SY.buildRemote(tooMany, {}, NOW, 4000)).ok, false);
});

test('hai máy: thêm / sửa / xóa ở mỗi bên đều sang máy kia, không mất dữ liệu khi cùng sửa', async () => {
  const { on, shared } = makeDevices();
  const enable = (n) => on(n, async () => {
    await repo.ensureSchema();
    await chrome.storage.local.set({ meow_settings: { ...S.DEFAULT_SETTINGS, syncEnabled: true } });
  });
  await enable('A');
  await enable('B');
  const sync = (n) => on(n, () => SY.syncOnce(repo));

  const t1 = await on('A', () => repo.create({ title: 'Tiếp khách ABC', kind: 'event', deadlineDate: '2026-12-01', deadlineTime: '09:00' }));
  const t2 = await on('A', () => repo.create({ title: 'Gửi báo giá' }));
  assert.equal((await sync('A')).pushed, true);
  assert.equal((await sync('A')).pushed, false, 'không có gì mới => không ghi lên tài khoản');
  await sync('B');
  assert.deepEqual(await titles(on, 'B'), ['Gửi báo giá', 'Tiếp khách ABC']);

  // B: sửa t1, xóa t2, thêm t3
  await on('B', () => repo.update(t1.task.id, { title: 'Tiếp khách ABC (đổi giờ)', deadlineTime: '10:00' }));
  await on('B', () => repo.remove(t2.task.id));
  await on('B', () => repo.create({ title: 'Họp giao ban', repeat: 'weekly', deadlineDate: '2026-12-07' }));
  await sync('B');
  await sync('A');
  assert.deepEqual(await titles(on, 'A'), ['Họp giao ban', 'Tiếp khách ABC (đổi giờ)']);

  // cùng offline: A sửa "Họp giao ban", B hoàn thành t1 và thêm việc mới
  const hop = (await on('A', () => repo.readTasks())).find((t) => t.title === 'Họp giao ban');
  await new Promise((r) => setTimeout(r, 5));
  await on('A', () => repo.update(hop.id, { title: 'Họp giao ban sáng thứ Hai' }));
  await on('B', () => repo.setCompleted(t1.task.id, true));
  await on('B', () => repo.create({ title: 'Mua quà sinh nhật' }));
  await sync('A');
  await sync('B');
  await sync('A');
  const A = await titles(on, 'A');
  const Bt = await titles(on, 'B');
  assert.deepEqual(A, ['Họp giao ban sáng thứ Hai', 'Mua quà sinh nhật', 'Tiếp khách ABC (đổi giờ)']);
  assert.deepEqual(Bt, A, 'hai máy giống nhau');
  const t1OnA = (await on('A', () => repo.readTasks())).find((t) => t.id === t1.task.id);
  assert.equal(t1OnA.status, 'completed', 'trạng thái hoàn thành từ máy B sang A');
  assert.ok(t1OnA.history.length >= 1, 'A vẫn giữ lịch sử của mình');

  // danh sách máy
  assert.equal(Object.keys(shared.dump()[SY.DEVICES]).length, 2);

  // dữ liệu về dở => chờ, không ghi đè
  const meta = shared.dump()[SY.META];
  await shared.set({ [SY.META]: { ...meta, hash: 'sai', device: { id: 'khac', name: 'X' } } });
  const r = await sync('A');
  assert.equal(r.waiting, true);
  assert.equal(shared.dump()[SY.META].hash, 'sai', 'không ghi đè khi dữ liệu chưa đủ');
});

test('đồng bộ tắt => không làm gì; khôi phục mục đã xóa thì không bị máy kia xóa lại', async () => {
  const { on } = makeDevices();
  await on('A', async () => { await repo.ensureSchema(); });
  assert.equal((await on('A', () => SY.syncOnce(repo))).skipped, true);
  await on('A', async () => {
    const t = (await repo.create({ title: 'Quan trọng' })).task;
    await repo.remove(t.id);
    assert.ok(t.id in (await chrome.storage.local.get('meow_tombs')).meow_tombs);
    await repo.transaction(async (ts) => ({ ok: true, tasks: ts.concat(t) }));
    const tombs = (await chrome.storage.local.get('meow_tombs')).meow_tombs;
    assert.equal(t.id in tombs, false);
    const back = (await repo.readTasks()).find((x) => x.id === t.id);
    assert.ok(back.updatedAt > t.updatedAt);
  });
});

/* =====================  v1.6: quản lý thu chi  ===================== */
const FI = globalThis.MeowTask.finance;

test('tiền: hiểu cách gõ của người Việt, định dạng có dấu chấm', () => {
  const cases = {
    '50000': 50000, '50.000': 50000, '50,000': 50000, '1.250.000': 1250000, '45k': 45000, '45 K': 45000,
    '1tr': 1e6, '1.5tr': 1500000, '1,5tr': 1500000, '1tr5': 1500000, '2k5': 2500, '2 triệu': 2e6,
    '200 nghìn': 200000, '3 tỷ': 3e9, '50000đ': 50000, '50.000 VNĐ': 50000, '2m': 2e6
  };
  Object.entries(cases).forEach(([s, v]) => assert.equal(FI.parseAmount(s), v, s));
  ['', 'abc', '0', '-5', '1.2.3tr', '12.34', 'k'].forEach((s) => assert.equal(FI.parseAmount(s), null, s));
  assert.equal(FI.formatMoney(1500000), '1.500.000 đ');
  assert.equal(FI.formatMoney(-25000), '−25.000 đ');
  assert.equal(FI.formatShort(1250000), '1,25tr');
  assert.equal(FI.formatShort(45000), '45k');
});

test('thu chi: kiểm tra dữ liệu, danh mục sai thì về "Khác", sửa giữ ngày tạo', () => {
  assert.equal(FI.validateEntry({ amount: '', date: '2026-11-30' }).ok, false);
  assert.ok(FI.validateEntry({ amount: '50k', date: '2026-13-01' }).errors.date);
  const r = FI.createEntry({ type: 'expense', amount: '45k', category: 'khong-co', date: '2026-11-30', note: '  cơm   trưa ' }, 1000);
  assert.equal(r.ok, true);
  assert.equal(r.entry.amount, 45000);
  assert.equal(r.entry.category, 'other');
  assert.equal(r.entry.note, 'cơm trưa');
  const u = FI.updateEntry(r.entry, { amount: 50000 }, 2000);
  assert.equal(u.changed, true);
  assert.equal(u.entry.createdAt, 1000);
  assert.equal(u.entry.updatedAt, 2000);
  assert.equal(FI.updateEntry(u.entry, { amount: '50.000' }, 3000).changed, false);
  assert.equal(FI.sanitizeEntry({ id: 'x', amount: -1, date: '2026-11-30' }), null);
});

test('tổng kết tháng: thu, chi, còn lại, theo danh mục, nhóm theo ngày', () => {
  const e = (type, amount, category, date) => FI.createEntry({ type, amount, category, date }).entry;
  const list = [
    e('income', 15e6, 'salary', '2026-11-05'),
    e('expense', 45000, 'food', '2026-11-30'),
    e('expense', 55000, 'food', '2026-11-30'),
    e('expense', 300000, 'transport', '2026-11-12'),
    e('expense', 999000, 'shopping', '2026-10-31') // tháng trước
  ];
  const s = FI.summarizeMonth(list, '2026-11');
  assert.equal(s.income, 15e6);
  assert.equal(s.expense, 400000);
  assert.equal(s.balance, 15e6 - 400000);
  assert.equal(s.count, 4);
  assert.deepEqual(s.byCategory.expense.map((c) => [c.id, c.total, c.count, c.percent]), [['transport', 300000, 1, 75], ['food', 100000, 2, 25]]);
  const g = FI.groupByDate(FI.entriesInMonth(list, '2026-11'));
  assert.deepEqual(g.map((x) => x.date), ['2026-11-30', '2026-11-12', '2026-11-05']);
  assert.equal(g[0].expense, 100000);
  assert.equal(FI.shiftMonth('2026-01', -1), '2025-12');
  assert.equal(FI.shiftMonth('2026-12', 1), '2027-01');
  assert.equal(FI.monthLabel('2026-11'), 'Tháng 11/2026');
});

test('thu chi qua repo: thêm / sửa / xóa, dữ liệu tới các tab, xóa thì có dấu xóa', async () => {
  fake.reset();
  await repo.ensureSchema();
  const got = [];
  store.subscribe((p) => { if (p.finance) got.push(p.finance); });
  const c = await handle({ type: 'fin:create', payload: { data: { type: 'expense', amount: '45k', category: 'food', date: '2026-11-30' } } });
  assert.equal(c.ok, true);
  const bad = await handle({ type: 'fin:create', payload: { data: { amount: 'abc', date: '2026-11-30' } } });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.amount);
  // ghi đồng thời với công việc – cùng hàng đợi, không mất gì
  await Promise.all([
    handle({ type: 'fin:create', payload: { data: { type: 'income', amount: '10tr', category: 'salary', date: '2026-11-05' } } }),
    handle({ type: 'task:create', payload: { data: { title: 'Đóng tiền điện' } } }),
    handle({ type: 'fin:update', payload: { id: c.entry.id, data: { amount: '50k' } } })
  ]);
  const all = await store.loadAll();
  assert.equal(all.finance.length, 2);
  assert.equal(all.tasks.length, 1);
  assert.equal(all.finance.find((x) => x.id === c.entry.id).amount, 50000);
  assert.ok(got.length >= 3, 'tab khác nhận thay đổi');
  await handle({ type: 'fin:delete', payload: { id: c.entry.id } });
  assert.equal((await store.loadAll()).finance.length, 1);
  assert.ok(c.entry.id in fake.dump().meow_tombs);
});

test('sao lưu có thu chi: xuất / đọc lại / gộp / thay thế / quay lại bản sao', async () => {
  const B = globalThis.MeowTask.backup;
  fake.reset();
  await repo.ensureSchema();
  await repo.create({ title: 'Việc A' });
  const e1 = (await FI.repo.create({ type: 'expense', amount: '30k', category: 'food', date: '2026-11-29' })).entry;
  const file = JSON.stringify(B.buildExport(await repo.readTasks(), {}, NOW, await FI.repo.readAll()));
  const parsed = B.parseImport(file);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.finance.length, 1);
  assert.equal(parsed.finance[0].amount, 30000);
  // file cũ (không có finance) vẫn đọc được
  assert.deepEqual(B.parseImport(JSON.stringify({ app: B.APP, format: 1, tasks: [] })).finance, []);

  await FI.repo.remove(e1.id);
  await FI.repo.create({ type: 'income', amount: '1tr', category: 'bonus', date: '2026-11-30' });
  const p = B.previewImport(await repo.readTasks(), parsed.tasks, await FI.repo.readAll(), parsed.finance);
  assert.equal(p.financeMerge.added, 1);
  const m = await B.importIntoRepo(repo, { tasks: parsed.tasks, finance: parsed.finance, mode: 'merge' });
  assert.equal(m.ok, true);
  assert.equal((await FI.repo.readAll()).length, 2, 'gộp: giữ khoản mới + lấy lại khoản trong file');
  assert.equal(e1.id in (fake.dump().meow_tombs || {}), false, 'khoản được khôi phục không còn dấu xóa');

  await B.importIntoRepo(repo, { tasks: parsed.tasks, finance: parsed.finance, mode: 'replace' });
  assert.deepEqual((await FI.repo.readAll()).map((x) => x.amount), [30000]);
  const snaps = await B.readSnapshots();
  const before = snaps.find((s) => s.reason === 'before-import' && s.finance.length === 2);
  assert.ok(before, 'bản sao trước khi khôi phục có cả thu chi');
  await B.restoreSnapshot(repo, before.id);
  assert.equal((await FI.repo.readAll()).length, 2);
});

test('đồng bộ thu chi giữa hai máy: thêm, sửa, xóa; người chưa dùng thì dữ liệu đồng bộ không đổi', async () => {
  // không có khoản nào => định dạng y như trước (máy dùng bản cũ vẫn khớp mã hash)
  assert.equal(SY.canonical([], {}, []), SY.canonical([], {}));
  const { on } = makeDevices();
  const enable = (n) => on(n, async () => {
    await repo.ensureSchema();
    await chrome.storage.local.set({ meow_settings: { ...S.DEFAULT_SETTINGS, syncEnabled: true } });
  });
  await enable('A');
  await enable('B');
  const sync = (n) => on(n, () => SY.syncOnce(repo));
  const amounts = (n) => on(n, async () => (await FI.repo.readAll()).map((e) => e.amount).sort((a, b) => a - b));

  const a1 = await on('A', () => FI.repo.create({ type: 'expense', amount: '45k', category: 'food', date: '2026-11-30' }));
  await on('A', () => FI.repo.create({ type: 'income', amount: '10tr', category: 'salary', date: '2026-11-05' }));
  await sync('A');
  await sync('B');
  assert.deepEqual(await amounts('B'), [45000, 10e6]);

  await new Promise((r) => setTimeout(r, 5));
  await on('B', () => FI.repo.update(a1.entry.id, { amount: '55k' }));
  await on('B', () => FI.repo.create({ type: 'expense', amount: '200k', category: 'fun', date: '2026-11-29' }));
  await sync('B');
  await sync('A');
  assert.deepEqual(await amounts('A'), [55000, 200000, 10e6]);

  await on('A', () => FI.repo.remove(a1.entry.id));
  await sync('A');
  await sync('B');
  assert.deepEqual(await amounts('B'), [200000, 10e6]);
  assert.equal((await sync('B')).pushed, false, 'ổn định – không đẩy lại liên tục');
});

/* =====================  v1.7: thông tin hay dùng  ===================== */
const IN = globalThis.MeowTask.info;

test('thông tin: kiểm tra, làm gọn, giữ xuống dòng, sửa giữ ngày tạo', () => {
  assert.ok(IN.validateItem({ label: '', value: '0901' }).errors.label);
  assert.ok(IN.validateItem({ label: 'SĐT', value: '   \n ' }).errors.value);
  assert.ok(IN.validateItem({ label: 'x'.repeat(IN.LABEL_MAX + 1), value: '1' }).errors.label);
  const r = IN.createItem({ label: '  SĐT   công ty ', value: '\n0901 234 567  \n' }, 1000);
  assert.equal(r.ok, true);
  assert.equal(r.item.label, 'SĐT công ty');
  assert.equal(r.item.value, '0901 234 567');
  const tpl = IN.createItem({ label: 'Mẫu chào', value: 'Dạ em chào anh/chị,  \r\nEm là Miu.' }).item;
  assert.equal(tpl.value, 'Dạ em chào anh/chị,\nEm là Miu.');
  const u = IN.updateItem(r.item, { value: '0909 999 999' }, 2000);
  assert.equal(u.changed, true);
  assert.equal(u.item.createdAt, 1000);
  assert.equal(u.item.updatedAt, 2000);
  assert.equal(IN.updateItem(u.item, { label: 'SĐT công ty ' }, 3000).changed, false);
  assert.equal(IN.sanitizeItem({ id: 'x', label: 'A' }), null);
  assert.equal(IN.sanitizeList([{ id: 'a', label: 'A', value: '1' }, { id: 'a', label: 'B', value: '2' }]).length, 1);
});

test('thông tin: tìm không phân biệt dấu / hoa thường, giữ thứ tự thêm vào', () => {
  const mk = (label, value, at) => ({ ...IN.createItem({ label, value }, at).item });
  const list = [mk('Email công ty', 'miu@congty.vn', 3), mk('SĐT công ty', '0901 234 567', 1), mk('Mẫu chào khách', 'Dạ em chào anh chị', 2)];
  assert.deepEqual(IN.filterItems(list, '').map((e) => e.label), ['SĐT công ty', 'Mẫu chào khách', 'Email công ty']);
  assert.deepEqual(IN.filterItems(list, 'sdt').map((e) => e.label), ['SĐT công ty']);
  assert.deepEqual(IN.filterItems(list, 'CONG TY').length, 2);
  assert.deepEqual(IN.filterItems(list, 'chao anh').map((e) => e.label), ['Mẫu chào khách']);
  assert.deepEqual(IN.filterItems(list, '0901').map((e) => e.label), ['SĐT công ty']);
  assert.deepEqual(IN.filterItems(list, 'zalo'), []);
});

test('thông tin qua repo: thêm / sửa / xóa, tới các tab; sao lưu gồm cả thông tin', async () => {
  const B = globalThis.MeowTask.backup;
  fake.reset();
  await repo.ensureSchema();
  const got = [];
  store.subscribe((p) => { if (p.info) got.push(p.info); });
  const c = await handle({ type: 'info:create', payload: { data: { label: 'SĐT công ty', value: '0901 234 567' } } });
  assert.equal(c.ok, true);
  const bad = await handle({ type: 'info:create', payload: { data: { label: '', value: '' } } });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.label && bad.errors.value);
  await Promise.all([
    handle({ type: 'info:create', payload: { data: { label: 'Email', value: 'miu@congty.vn' } } }),
    handle({ type: 'task:create', payload: { data: { title: 'Gọi khách' } } }),
    handle({ type: 'info:update', payload: { id: c.item.id, data: { value: '0909 999 999' } } })
  ]);
  let all = await store.loadAll();
  assert.equal(all.info.length, 2);
  assert.equal(all.tasks.length, 1);
  assert.equal(all.info.find((x) => x.id === c.item.id).value, '0909 999 999');
  assert.ok(got.length >= 2, 'tab khác nhận thay đổi');

  // sao lưu: xuất / đọc / gộp / thay thế / bản sao trước khi khôi phục
  const file = JSON.stringify(B.buildExport(all.tasks, {}, NOW, [], all.info));
  const parsed = B.parseImport(file);
  assert.equal(parsed.info.length, 2);
  assert.deepEqual(B.parseImport(JSON.stringify({ app: B.APP, format: 1, tasks: [] })).info, [], 'file cũ không có info');
  await handle({ type: 'info:delete', payload: { id: c.item.id } });
  assert.equal((await IN.repo.readAll()).length, 1);
  const p = B.previewImport(all.tasks, parsed.tasks, [], [], await IN.repo.readAll(), parsed.info);
  assert.equal(p.infoMerge.added, 1);
  const m = await B.importIntoRepo(repo, { tasks: [], info: parsed.info, mode: 'merge' });
  assert.equal(m.ok, true);
  assert.equal(m.infoStats.added, 1);
  assert.equal((await IN.repo.readAll()).length, 2);
  await B.importIntoRepo(repo, { tasks: [], info: [parsed.info[1]], mode: 'replace' });
  assert.equal((await IN.repo.readAll()).length, 1);
  const before = (await B.readSnapshots()).find((s) => s.reason === 'before-import' && s.info && s.info.length === 2);
  assert.ok(before, 'bản sao trước khi khôi phục có cả thông tin');
  assert.equal(B.describeSnapshots([before])[0].info, 2);
  await B.restoreSnapshot(repo, before.id);
  assert.equal((await IN.repo.readAll()).length, 2);
});

/* =====================  v1.7: nhắc uống nước  ===================== */
const WA = globalThis.MeowTask.water;

test('nước: chỉ nhắc khi bật, trong khung giờ, đủ khoảng cách; uống thì tính lại; đủ ly thì thôi', () => {
  const on = { waterEnabled: true, waterEvery: 60, waterStart: '08:00', waterEnd: '18:00', waterGoal: 3 };
  const t = (h, m = 0) => at(2026, 12, 2, h, m);
  assert.equal(WA.planWater(null, { ...on, waterEnabled: false }, t(10)).notification, null, 'tắt thì không nhắc');
  assert.equal(WA.planWater(null, on, t(7, 30)).notification, null, 'trước giờ bắt đầu');
  assert.equal(WA.planWater(null, on, t(8, 59)).notification, null, 'chưa đủ 60 phút từ 08:00');
  const r1 = WA.planWater(null, on, t(9));
  assert.ok(r1.notification && /0\/3 ly/.test(r1.notification.message), r1.notification);
  assert.equal(r1.notification.id, WA.NOTIFY_ID);
  assert.equal(WA.planWater(r1.state, on, t(9, 30)).notification, null, 'không nhắc lại ngay');
  // uống lúc 9:40 => lần nhắc sau là 10:40, không phải 10:00
  let st = WA.drink(r1.state, 1, t(9, 40));
  assert.equal(WA.cupsToday(st, t(9, 40)), 1);
  assert.equal(WA.planWater(st, on, t(10, 20)).notification, null);
  assert.ok(WA.planWater(st, on, t(10, 40)).notification);
  // nhắc lại sau 15 phút
  st = WA.snooze(st, t(10, 40));
  assert.equal(WA.planWater(st, on, t(10, 50)).notification, null);
  const sn = WA.planWater(st, on, t(10, 55));
  assert.ok(sn.notification);
  assert.equal(sn.state.snoozeUntil, null);
  // đủ mục tiêu => thôi nhắc
  st = WA.drink(WA.drink(sn.state, 1, t(11)), 1, t(11, 5));
  assert.equal(WA.todayInfo(st, on, t(12)).done, true);
  assert.equal(WA.planWater(st, on, t(15)).notification, null);
  assert.equal(WA.planWater(st, on, t(18, 30)).notification, null, 'sau giờ kết thúc');
  // sang ngày mới: về 0 ly, nhắc lại từ 09:00
  const next = at(2026, 12, 3, 9, 0);
  assert.equal(WA.cupsToday(st, next), 0);
  assert.ok(WA.planWater(st, on, next).notification);
  // vừa bật: không nhắc ngay
  assert.equal(WA.planWater(WA.restart(null, t(14)), on, t(14, 1)).notification, null);
  assert.ok(WA.planWater(WA.restart(null, t(14)), on, t(15)).notification);
});

test('nước: bớt ly không âm, thiết lập lạ về mặc định, chỉ giữ ~1 tháng', () => {
  const now = at(2026, 12, 2, 10, 0);
  let st = WA.drink(null, -1, now);
  assert.equal(WA.cupsToday(st, now), 0);
  st = WA.drink(WA.drink(st, 1, now), 1, now);
  st = WA.drink(st, -1, now);
  assert.equal(WA.cupsToday(st, now), 1);
  const cfg = WA.config({ waterEvery: 3, waterStart: '25:00', waterGoal: 0 });
  assert.deepEqual([cfg.every, cfg.start, cfg.goal, cfg.enabled], [60, '08:00', 8, false]);
  st = { days: { '2026-10-01': 5, '2026-12-01': 4, 'rác': 3 } };
  assert.deepEqual(Object.keys(WA.normalizeState(st).days), ['2026-10-01', '2026-12-01']);
  assert.deepEqual(Object.keys(WA.drink(st, 1, now).days).sort(), ['2026-12-01', '2026-12-02']);
  // khung giờ sai (kết thúc trước bắt đầu) => không nhắc
  assert.equal(WA.planWater(null, { waterEnabled: true, waterStart: '18:00', waterEnd: '08:00' }, at(2026, 12, 2, 20, 0)).notification, null);
});

test('nước qua service worker: lệnh "Đã uống 1 ly" ghi vào meow_water, tab khác nhận được', async () => {
  fake.reset();
  await repo.ensureSchema();
  const got = [];
  store.subscribe((p) => { if (p.water) got.push(p.water); });
  const r = await handle({ type: 'water:drink', payload: { delta: 1 } });
  assert.deepEqual(r, { ok: true, cups: 1 });
  await Promise.all([handle({ type: 'water:drink', payload: {} }), handle({ type: 'task:create', payload: { data: { title: 'Gọi khách' } } })]);
  assert.equal((await handle({ type: 'water:drink', payload: { delta: -1 } })).cups, 1);
  const all = await store.loadAll();
  assert.equal(WA.cupsToday(all.water), 1);
  assert.equal(all.settings.waterEnabled, false, 'mặc định tắt');
  assert.ok(got.length >= 3);
});
