-- ===========================================================================
-- Smart Hospital OPD & Queue Management System — sample data
--
-- Apply after schema.sql:
--   mysql -u root -p < backend/seed.sql
--   (or) cd backend && npm run db:setup
--
-- The script is idempotent: re-running it updates the sample rows instead of
-- creating duplicates. All passwords are bcrypt hashes (cost 10).
--
-- Sample logins
--   Admin   : admin@smarthospital.test / Admin@123
--   Patient : aarav@example.com       / Patient@123
--   Patient : diya@example.com        / Patient@123
--   Patient : rohan@example.com       / Patient@123
-- ===========================================================================

USE smart_hospital_opd;

-- ---------------------------------------------------------------------------
-- Users. `$2b$10$...` hashes were generated with bcrypt (bcryptjs produces the
-- same format, so both libraries verify these hashes).
-- ---------------------------------------------------------------------------
INSERT INTO users (name, email, phone, password_hash, role) VALUES
  ('Hospital Administrator', 'admin@smarthospital.test', '9876543210',
   '$2b$10$FSiLbcquJnxDPPcY9.PeaO9mSxv/IMmozjyaSdRBW.PJwpIq6QnuC', 'admin'),
  ('Aarav Sharma', 'aarav@example.com', '9876543211',
   '$2b$10$9dDMGoOmQOap3ONWtr7w5uDR6nSuc15Y4k.ETm5nGQ5AO3FdaK/JG', 'patient'),
  ('Diya Nair', 'diya@example.com', '9876543212',
   '$2b$10$9dDMGoOmQOap3ONWtr7w5uDR6nSuc15Y4k.ETm5nGQ5AO3FdaK/JG', 'patient'),
  ('Rohan Iyer', 'rohan@example.com', '9876543213',
   '$2b$10$9dDMGoOmQOap3ONWtr7w5uDR6nSuc15Y4k.ETm5nGQ5AO3FdaK/JG', 'patient')
ON DUPLICATE KEY UPDATE
  name          = VALUES(name),
  phone         = VALUES(phone),
  password_hash = VALUES(password_hash),
  role          = VALUES(role);

-- ---------------------------------------------------------------------------
-- Doctors
-- ---------------------------------------------------------------------------
INSERT INTO doctors (name, department, is_active) VALUES
  ('Dr. Meera Krishnan', 'General Medicine', 1),
  ('Dr. Arjun Menon',    'Cardiology',       1),
  ('Dr. Kavya Reddy',    'Orthopaedics',     1),
  ('Dr. Sanjay Patil',   'Dermatology',      1),
  ('Dr. Ananya Bose',    'Paediatrics',      1)
ON DUPLICATE KEY UPDATE
  is_active = VALUES(is_active);

-- ---------------------------------------------------------------------------
-- Schedules: today plus the next two days for every doctor, so the booking
-- screen always has bookable slots when the demo is run.
-- ---------------------------------------------------------------------------
INSERT INTO schedules (doctor_id, date, start_time, end_time, slot_minutes, max_patients)
SELECT
  d.id,
  DATE_ADD(CURDATE(), INTERVAL offsets.day_offset DAY),
  plan.start_time,
  plan.end_time,
  plan.slot_minutes,
  plan.max_patients
FROM doctors d
JOIN (
  SELECT 'Dr. Meera Krishnan' AS doctor_name, CAST('09:00:00' AS TIME) AS start_time,
         CAST('12:00:00' AS TIME) AS end_time, 15 AS slot_minutes, 12 AS max_patients
  UNION ALL SELECT 'Dr. Arjun Menon',  '10:00:00', '13:00:00', 20,  9
  UNION ALL SELECT 'Dr. Kavya Reddy',  '09:30:00', '12:30:00', 15, 12
  UNION ALL SELECT 'Dr. Sanjay Patil', '14:00:00', '17:00:00', 20,  9
  UNION ALL SELECT 'Dr. Ananya Bose',  '09:00:00', '11:00:00', 10, 12
) AS plan ON plan.doctor_name = d.name
CROSS JOIN (
  SELECT 0 AS day_offset
  UNION ALL SELECT 1
  UNION ALL SELECT 2
) AS offsets
-- `WHERE TRUE` removes the parser ambiguity between JOIN ... ON and
-- ON DUPLICATE KEY UPDATE for INSERT ... SELECT.
WHERE TRUE
ON DUPLICATE KEY UPDATE
  end_time     = VALUES(end_time),
  slot_minutes = VALUES(slot_minutes),
  max_patients = VALUES(max_patients);

-- ---------------------------------------------------------------------------
-- Demo appointments for today (one per patient, on three different doctors so
-- each doctor's queue starts with token 1).
-- ---------------------------------------------------------------------------
INSERT IGNORE INTO appointments (patient_id, doctor_id, schedule_id, slot_time, status)
SELECT
  p.id,
  d.id,
  s.id,
  TIMESTAMP(s.date, plan.slot_time),
  'booked'
FROM (
  SELECT 'aarav@example.com' AS email, 'Dr. Meera Krishnan' AS doctor_name,
         CAST('09:00:00' AS TIME) AS slot_time
  UNION ALL SELECT 'diya@example.com',  'Dr. Arjun Menon', '10:00:00'
  UNION ALL SELECT 'rohan@example.com', 'Dr. Kavya Reddy', '09:30:00'
) AS plan
JOIN users p ON p.email = plan.email
JOIN doctors d ON d.name = plan.doctor_name
JOIN schedules s ON s.doctor_id = d.id AND s.date = CURDATE();

-- ---------------------------------------------------------------------------
-- Queue entries for those appointments: token 1 in each doctor's daily queue.
-- ---------------------------------------------------------------------------
INSERT IGNORE INTO queue_entries
  (appointment_id, doctor_id, queue_date, token_no, is_emergency, status, joined_at)
SELECT a.id, a.doctor_id, DATE(a.slot_time), 1, 0, 'waiting', a.slot_time
FROM appointments a
JOIN users p ON p.id = a.patient_id
WHERE DATE(a.slot_time) = CURDATE()
  AND p.email IN ('aarav@example.com', 'diya@example.com', 'rohan@example.com');

-- ---------------------------------------------------------------------------
-- Example notification. `dedupe_key` keeps the row unique across re-seeds.
-- ---------------------------------------------------------------------------
INSERT IGNORE INTO notifications (user_id, message, type, dedupe_key)
SELECT
  u.id,
  'Your appointment for today is confirmed. Please reach the OPD 10 minutes early.',
  'appointment',
  'seed-appointment-confirmation'
FROM users u
WHERE u.email = 'aarav@example.com';
