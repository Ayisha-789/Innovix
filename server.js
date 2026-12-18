const express = require('express');
const Database = require('better-sqlite3');
const path = require('path');

const app = express();
const db = new Database('campus.db');
try { db.exec("ALTER TABLE complaints ADD COLUMN category TEXT"); } catch (e) { /* column already exists */ }

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const DURATION = 120; // minutes, every booking is 2 hours

// "10:00" <-> minutes since midnight
const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const fromMin = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

const findUser = db.prepare('SELECT * FROM users WHERE UPPER(id_number) = UPPER(?) AND password = ?');
const userByIdNo = db.prepare('SELECT * FROM users WHERE id_number = ?');
const roomByNo = db.prepare('SELECT * FROM rooms WHERE room_no = ?');
const allRooms = db.prepare('SELECT room_no AS id, building, floor, room_type AS type, seats AS capacity, facility, department FROM rooms ORDER BY building, floor, room_no');
const listBookings = db.prepare(`
  SELECT b.id, r.room_no AS room, r.building, r.floor, r.facility,
         b.booking_date AS date, b.start_time, b.end_time, b.purpose,
         u.id_number AS roll, u.name AS rep, u.department AS dept, u.class_section AS cls
  FROM bookings b
  JOIN rooms r ON r.id = b.room_id
  JOIN users u ON u.id = b.user_id
  ORDER BY b.id`);
const conflictCount = db.prepare(`
  SELECT COUNT(*) AS n FROM bookings
  WHERE room_id = ? AND booking_date = ? AND start_time < ? AND ? < end_time`);
const insertBooking = db.prepare(
  'INSERT INTO bookings (room_id, user_id, booking_date, start_time, end_time, purpose) VALUES (?, ?, ?, ?, ?, ?)');

app.get('/api/ping', (req, res) => {
  res.json({ ok: true, message: 'Server is running' });
});

// ===== Login (unchanged from Step 4) =====
app.post('/api/login', (req, res) => {
  const { type, id, password, name, role } = req.body;

  if (type === 'admin') {
    const u = findUser.get('admin', password || '');
    if (!u) return res.status(401).json({ ok: false, message: 'Invalid admin username or password.' });
    return res.json({ ok: true, session: { type: 'admin', id: u.id_number, name: u.name, role: 'Admin' } });
  }

  if (type === 'user') {
    const u = findUser.get(String(id || '').trim(), password || '');
    if (!u || u.role === 'admin') return res.status(401).json({ ok: false, message: 'Invalid ID or password.' });
    return res.json({
      ok: true,
      session: {
        type: 'user', id: u.id_number, name: u.name,
        role: u.role === 'staff' ? 'Staff' : 'Student',
        dept: u.department, cls: u.class_section,
        isRep: u.role === 'representative'
      }
    });
  }

  if (type === 'info') {
    const sid = String(id || '').trim();
    const sname = String(name || '').trim();
    if (!sid || !sname) return res.status(400).json({ ok: false, message: 'Please enter your ID and name.' });
    return res.json({
      ok: true,
      session: { type: 'info', id: sid, name: sname, role: role === 'Staff' ? 'Staff' : 'Student' }
    });
  }

  res.status(400).json({ ok: false, message: 'Unknown login type.' });
});

// ===== Rooms =====
app.get('/api/rooms', (req, res) => {
  res.json(allRooms.all());
});

// ===== Bookings =====
// Optional filter: /api/bookings?date=2026-12-20
app.get('/api/bookings', (req, res) => {
  let list = listBookings.all();
  if (req.query.date) list = list.filter(b => b.date === req.query.date);
  res.json(list);
});

// Create a booking. Body: { roll, room, date, start, purpose }
// start is "HH:MM", e.g. "10:00"
app.post('/api/bookings', (req, res) => {
  const { roll, room, date, start, purpose } = req.body;
  const fail = (code, message) => res.status(code).json({ ok: false, message });

  if (!roll || !room || !date || !start) return fail(400, 'Missing booking details.');

  const user = userByIdNo.get(String(roll).trim());
  if (!user || user.role !== 'representative')
    return fail(403, 'Only class representatives can book rooms.');

  const r = roomByNo.get(room);
  if (!r) return fail(404, 'Room not found.');
  if (r.department !== user.department)
    return fail(403, `${r.room_no} is not allotted to ${user.department}.`);

  const startMin = toMin(start);
  const endTime = fromMin(startMin + DURATION);
  if (conflictCount.get(r.id, date, endTime, start).n > 0)
    return fail(409, `${r.room_no} is already booked for that slot.`);

  const info = insertBooking.run(r.id, user.id, date, start, endTime, purpose || '');
  res.status(201).json({
    ok: true,
    message: `${r.room_no} booked from ${start} to ${endTime}.`,
    booking: { id: info.lastInsertRowid, room: r.room_no, date, start, end: endTime }
  });
});
// ===== Maintenance queries =====
const listComplaints = db.prepare(`
  SELECT c.id, c.description, c.category, c.worker, c.priority, c.status, c.created_at,
         r.room_no AS room, u.id_number AS roll, u.name AS rep
  FROM complaints c
  LEFT JOIN rooms r ON r.id = c.room_id
  LEFT JOIN users u ON u.id = c.user_id
  ORDER BY c.id`);
const insertComplaint = db.prepare(
  'INSERT INTO complaints (user_id, room_id, description, category, priority) VALUES (?, ?, ?, ?, ?)');
const updateComplaint = db.prepare(
  'UPDATE complaints SET status = COALESCE(?, status), worker = COALESCE(?, worker), priority = COALESCE(?, priority) WHERE id = ?');

app.get('/api/complaints', (req, res) => {
  res.json(listComplaints.all());
});

// Body: { roll, room, description, category, priority }
app.post('/api/complaints', (req, res) => {
  const { roll, room, description, category, priority } = req.body;
  if (!description) return res.status(400).json({ ok: false, message: 'Please describe the problem.' });
  const user = userByIdNo.get(String(roll || '').trim());
  const r = room ? roomByNo.get(room) : null;
  const info = insertComplaint.run(
    user ? user.id : null, r ? r.id : null, description, category || null, priority || 'Medium');
  res.status(201).json({ ok: true, message: 'Complaint submitted.', id: info.lastInsertRowid });
});

// Body: { status, worker }. Send only the fields you want to change.
app.patch('/api/complaints/:id', (req, res) => {
    const { status, worker, priority } = req.body;
  const info = updateComplaint.run(status || null, worker || null, priority || null, req.params.id);
  if (info.changes === 0) return res.status(404).json({ ok: false, message: 'Complaint not found.' });
  res.json({ ok: true, message: 'Complaint updated.' });
});
// ===== Teaching staff =====
const listStaff = db.prepare('SELECT id, staff_id, name, department FROM teaching_staff ORDER BY staff_id');
const staffByCode = db.prepare('SELECT * FROM teaching_staff WHERE staff_id = ?');
const insertStaff = db.prepare('INSERT INTO teaching_staff (staff_id, name, department) VALUES (?, ?, ?)');
const listAlloc = db.prepare(`
  SELECT a.id, s.staff_id, s.name AS staff_name, a.department AS dept, a.subject,
         a.class_section AS cls, a.day, a.start_time, a.end_time
  FROM teaching_allocations a JOIN teaching_staff s ON s.id = a.staff_id
  ORDER BY a.id`);
const allocClash = db.prepare(`
  SELECT a.class_section, s.staff_id FROM teaching_allocations a
  JOIN teaching_staff s ON s.id = a.staff_id
  WHERE a.day = ? AND a.start_time < ? AND ? < a.end_time
    AND (s.staff_id = ? OR LOWER(a.class_section) = LOWER(?))`);
const insertAlloc = db.prepare(
  'INSERT INTO teaching_allocations (staff_id, department, subject, class_section, day, start_time, end_time) VALUES (?, ?, ?, ?, ?, ?, ?)');
const deleteAlloc = db.prepare('DELETE FROM teaching_allocations WHERE id = ?');

app.get('/api/teaching-staff', (req, res) => {
  res.json(listStaff.all());
});

app.post('/api/teaching-staff', (req, res) => {
  const code = String(req.body.staffId || '').trim().toUpperCase();
  const name = String(req.body.name || '').trim();
  if (!code || !name) return res.status(400).json({ ok: false, message: 'Enter staff name and ID.' });
  if (staffByCode.get(code)) return res.status(409).json({ ok: false, message: `Staff ID ${code} already exists.` });
  insertStaff.run(code, name, req.body.dept || null);
  res.status(201).json({ ok: true, message: `${name} added.` });
});

app.get('/api/allocations', (req, res) => {
  res.json(listAlloc.all());
});

// Body: { staffId, dept, subject, cls, day, start } where start is "HH:MM"
app.post('/api/allocations', (req, res) => {
  const { staffId, dept, subject, cls, day, start } = req.body;
  const staff = staffByCode.get(staffId);
  if (!staff) return res.status(400).json({ ok: false, message: 'Select a teaching staff member.' });
  if (!subject || !cls) return res.status(400).json({ ok: false, message: 'Enter subject and class / section.' });
  const end = fromMin(toMin(start) + DURATION);
  const clash = allocClash.get(day, end, start, staffId, cls);
  if (clash) {
    return res.status(409).json({
      ok: false,
      message: clash.staff_id === staffId
        ? `${staff.name} is already teaching at that time on ${day}.`
        : `${clash.class_section} already has a teacher at that time on ${day}.`
    });
  }
  insertAlloc.run(staff.id, dept || staff.department, subject, cls, day, start, end);
  res.status(201).json({ ok: true, message: `${staff.name} allocated to ${cls}.` });
});

app.delete('/api/allocations/:id', (req, res) => {
  deleteAlloc.run(req.params.id);
  res.json({ ok: true, message: 'Allocation removed.' });
});
const deleteBooking = db.prepare('DELETE FROM bookings WHERE id = ?');

app.delete('/api/bookings/:id', (req, res) => {
  const info = deleteBooking.run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ ok: false, message: 'Booking not found.' });
  res.json({ ok: true, message: 'Booking cancelled.' });
});

app.listen(3000, () => {
  console.log('Open http://localhost:3000 in your browser');
});