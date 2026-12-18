const Database = require('better-sqlite3');
const db = new Database('campus.db');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  id_number TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  password TEXT NOT NULL,
  role TEXT NOT NULL,            -- admin, representative, student, staff
  department TEXT,
  class_section TEXT
);

CREATE TABLE IF NOT EXISTS rooms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_no TEXT UNIQUE NOT NULL,
  building TEXT,
  floor TEXT,
  room_type TEXT DEFAULT 'Classroom',   -- Classroom or Lab
  seats INTEGER,
  facility TEXT,                        -- Smartboard or Whiteboard
  department TEXT,
  status TEXT DEFAULT 'available'       -- available, booked, maintenance
);

CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id INTEGER NOT NULL REFERENCES rooms(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  booking_date TEXT NOT NULL,           -- e.g. 2026-12-20
  start_time TEXT NOT NULL,             -- e.g. 10:00
  end_time TEXT NOT NULL,               -- e.g. 12:00
  purpose TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS complaints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id),
  room_id INTEGER REFERENCES rooms(id),
  description TEXT NOT NULL,
  worker TEXT,
  priority TEXT DEFAULT 'Medium',       -- High, Medium, Low
  status TEXT DEFAULT 'Pending',        -- Pending, In Progress, Resolved
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS teaching_staff (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  staff_id TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  department TEXT
);

CREATE TABLE IF NOT EXISTS teaching_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  staff_id INTEGER NOT NULL REFERENCES teaching_staff(id),
  department TEXT,
  subject TEXT,
  class_section TEXT,
  day TEXT,
  start_time TEXT,
  end_time TEXT
);
`);

console.log('All tables created');
db.close();