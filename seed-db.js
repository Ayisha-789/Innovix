const Database = require('better-sqlite3');
const db = new Database('campus.db');

const TODAY = new Date().toLocaleDateString('en-CA');
const fmt = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

// ===== Data copied from front.html =====
const BUILDINGS = [
  { code: 'RLHC', name: 'RLHC Block' },
  { code: 'LHC', name: 'LHC Block' },
  { code: 'IT', name: 'IT Dept Block' }
];
const FLOORS = ['G', '1', '2'];
const CLASS_ALLOC = {
  RLHC: [['IT', 3], ['ECE', 6], ['AI/DS', 3], ['CT', 3]],
  LHC: [['IT', 3], ['CT', 3], ['AERO', 3], ['RPT', 2], ['AUTO', 2], ['E&I', 2]]
};
const CLASS_CAPACITY = { RLHC: 80, LHC: 70 };
const IT_LABS = [
  { name: 'PL Lab 1', floor: 'G', capacity: 70 },
  { name: 'PL Lab 2', floor: '1', capacity: 85 },
  { name: 'PL Lab 3', floor: '1', capacity: 85 },
  { name: 'PL Lab 4', floor: '2', capacity: 85 },
  { name: 'PL Lab 5', floor: '2', capacity: 85 }
];
const USERS = [
  { id: '21IT045', password: 'IT@4521', name: 'Arjun Kumar', role: 'Student', dept: 'IT', cls: 'II Year IT-A', isRep: true },
  { id: '21EC017', password: 'EC@1721', name: 'Priya S', role: 'Student', dept: 'ECE', cls: 'III Year ECE-B', isRep: true },
  { id: '22IT012', password: 'IT@2212', name: 'Vikram R', role: 'Student', dept: 'IT', cls: 'II Year IT-B', isRep: true },
  { id: '21IT081', password: 'IT@4581', name: 'Meena K', role: 'Student', dept: 'IT', cls: 'II Year IT-A', isRep: false },
  { id: 'STF101', password: 'Staff@101', name: 'Dr. R. Kumar', role: 'Staff', dept: 'CT', cls: null, isRep: false }
];
const TEACH = [
  { id: 'T101', name: 'Dr. R. Kumar', dept: 'CT' },
  { id: 'T102', name: 'Prof. S. Devi', dept: 'IT' },
  { id: 'T103', name: 'Mr. A. Raj', dept: 'ECE' }
];
const ALLOC = [
  { staffId: 'T102', dept: 'IT', subject: 'Programming Lab', cls: 'II Year IT-A', day: 'Monday', start: 540 }
];
const BOOKINGS = [
  { room: 'RLHC-G01', user: '21IT045', start: 540, purpose: 'Lecture' },
  { room: 'RLHC-101', user: '21EC017', start: 660, purpose: 'Tutorial' },
  { room: 'PL Lab 2', user: '22IT012', start: 780, purpose: 'Lab session' }
];

// ===== Build the 35 rooms, same logic as front.html =====
const rooms = [];
Object.entries(CLASS_ALLOC).forEach(([code, alloc]) => {
  const depts = alloc.flatMap(([d, c]) => Array(c).fill(d));
  let idx = 0;
  FLOORS.forEach(f => {
    for (let n = 1; n <= 5; n++) {
      rooms.push({
        room_no: `${code}-${f}0${n}`, building: code, floor: f, room_type: 'Classroom',
        seats: CLASS_CAPACITY[code], facility: idx % 2 === 0 ? 'Smartboard' : 'Whiteboard',
        department: depts[idx]
      });
      idx++;
    }
  });
});
IT_LABS.forEach(l => rooms.push({
  room_no: l.name, building: 'IT', floor: l.floor, room_type: 'Lab',
  seats: l.capacity, facility: 'Lab PCs, Smartboard', department: 'IT'
}));

// ===== Insert statements =====
const insertUser = db.prepare('INSERT OR IGNORE INTO users (id_number, name, password, role, department, class_section) VALUES (?, ?, ?, ?, ?, ?)');
const insertRoom = db.prepare('INSERT OR IGNORE INTO rooms (room_no, building, floor, room_type, seats, facility, department) VALUES (?, ?, ?, ?, ?, ?, ?)');
const insertStaff = db.prepare('INSERT OR IGNORE INTO teaching_staff (staff_id, name, department) VALUES (?, ?, ?)');
const insertAlloc = db.prepare('INSERT INTO teaching_allocations (staff_id, department, subject, class_section, day, start_time, end_time) VALUES (?, ?, ?, ?, ?, ?, ?)');
const insertBooking = db.prepare('INSERT INTO bookings (room_id, user_id, booking_date, start_time, end_time, purpose) VALUES (?, ?, ?, ?, ?, ?)');
const getRoomId = db.prepare('SELECT id FROM rooms WHERE room_no = ?');
const getUserId = db.prepare('SELECT id FROM users WHERE id_number = ?');
const getStaffId = db.prepare('SELECT id FROM teaching_staff WHERE staff_id = ?');
const countRows = t => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;

db.transaction(() => {
  insertUser.run('admin', 'Administrator', 'admin123', 'admin', null, null);
  USERS.forEach(u => insertUser.run(
    u.id, u.name, u.password,
    u.isRep ? 'representative' : (u.role === 'Staff' ? 'staff' : 'student'),
    u.dept, u.cls
  ));

  rooms.forEach(r => insertRoom.run(r.room_no, r.building, r.floor, r.room_type, r.seats, r.facility, r.department));
  TEACH.forEach(s => insertStaff.run(s.id, s.name, s.dept));

  // These two tables have no unique key, so only fill them when empty
  if (countRows('teaching_allocations') === 0) {
    ALLOC.forEach(a => {
      const staffRow = getStaffId.get(a.staffId);
      insertAlloc.run(staffRow.id, a.dept, a.subject, a.cls, a.day, fmt(a.start), fmt(a.start + 120));
    });
  }
  if (countRows('bookings') === 0) {
    BOOKINGS.forEach(b => insertBooking.run(
      getRoomId.get(b.room).id, getUserId.get(b.user).id,
      TODAY, fmt(b.start), fmt(b.start + 120), b.purpose
    ));
  }
})();

console.log('Sample data added');
['users', 'rooms', 'teaching_staff', 'teaching_allocations', 'bookings']
  .forEach(t => console.log(`${t}: ${countRows(t)}`));
db.close();