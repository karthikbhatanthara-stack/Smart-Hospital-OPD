-- ===========================================================================
-- Smart Hospital OPD & Queue Management System — database schema
-- MySQL 8.0+ / MariaDB 10.6+
--
-- Apply with:
--   mysql -u root -p < backend/schema.sql
--   (or) cd backend && npm run db:setup
--
-- The script is non-destructive: every object is created only if missing, so
-- it can be re-applied safely. To start from a clean database use:
--   DROP DATABASE smart_hospital_opd;
-- ===========================================================================

CREATE DATABASE IF NOT EXISTS smart_hospital_opd
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE smart_hospital_opd;

-- ---------------------------------------------------------------------------
-- users: patients and hospital staff. Passwords are always bcrypt hashes.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name          VARCHAR(120) NOT NULL,
  email         VARCHAR(190) NOT NULL,
  phone         VARCHAR(20)  NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role          ENUM('patient', 'admin') NOT NULL DEFAULT 'patient',
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  KEY idx_users_role (role)
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------------
-- doctors: the OPD doctors patients can book.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS doctors (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name       VARCHAR(120) NOT NULL,
  department VARCHAR(120) NOT NULL,
  is_active  TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  -- A doctor name may repeat across departments, but not within one department.
  UNIQUE KEY uq_doctors_name_department (name, department),
  KEY idx_doctors_department (department),
  KEY idx_doctors_active (is_active),
  CONSTRAINT chk_doctors_active CHECK (is_active IN (0, 1))
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------------
-- schedules: admin-defined OPD sessions; slots are generated from these rows.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS schedules (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  doctor_id    INT UNSIGNED NOT NULL,
  date         DATE NOT NULL,
  start_time   TIME NOT NULL,
  end_time     TIME NOT NULL,
  slot_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 15,
  max_patients SMALLINT UNSIGNED NOT NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  -- One session may not start twice for the same doctor on the same date.
  UNIQUE KEY uq_schedules_doctor_date_start (doctor_id, date, start_time),
  KEY idx_schedules_date (date),
  KEY idx_schedules_doctor_date (doctor_id, date),
  CONSTRAINT fk_schedules_doctor
    FOREIGN KEY (doctor_id) REFERENCES doctors (id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT chk_schedules_time_range CHECK (end_time > start_time),
  CONSTRAINT chk_schedules_slot_minutes CHECK (slot_minutes BETWEEN 5 AND 240),
  CONSTRAINT chk_schedules_max_patients CHECK (max_patients BETWEEN 1 AND 500)
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------------
-- appointments: one row per booked slot.
--
-- Duplicate prevention: `slot_active` is a stored generated column that is 1
-- for every appointment that still occupies its slot and NULL once cancelled.
-- The unique key therefore allows exactly one live appointment per doctor and
-- slot_time, while a cancelled slot becomes bookable again (NULLs do not
-- collide in a MySQL unique index).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS appointments (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  patient_id   INT UNSIGNED NOT NULL,
  doctor_id    INT UNSIGNED NOT NULL,
  schedule_id  INT UNSIGNED NOT NULL,
  slot_time    DATETIME NOT NULL,
  status       ENUM('booked', 'completed', 'cancelled', 'no_show') NOT NULL DEFAULT 'booked',
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  slot_active  TINYINT GENERATED ALWAYS AS (
                 CASE WHEN status = 'cancelled' THEN NULL ELSE 1 END
               ) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_appointments_doctor_slot (doctor_id, slot_time, slot_active),
  KEY idx_appointments_patient (patient_id, slot_time),
  KEY idx_appointments_schedule (schedule_id),
  KEY idx_appointments_status (status),
  CONSTRAINT fk_appointments_patient
    FOREIGN KEY (patient_id) REFERENCES users (id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_appointments_doctor
    FOREIGN KEY (doctor_id) REFERENCES doctors (id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_appointments_schedule
    FOREIGN KEY (schedule_id) REFERENCES schedules (id)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------------
-- queue_entries: one row per appointment, one queue per doctor per day.
-- Tokens are unique inside a doctor's daily queue.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS queue_entries (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  appointment_id INT UNSIGNED NOT NULL,
  doctor_id     INT UNSIGNED NOT NULL,
  queue_date    DATE NOT NULL,
  token_no      INT UNSIGNED NOT NULL,
  is_emergency  TINYINT(1) NOT NULL DEFAULT 0,
  emergency_at  DATETIME NULL,
  status        ENUM('waiting', 'in_consultation', 'completed', 'cancelled', 'no_show')
                  NOT NULL DEFAULT 'waiting',
  joined_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  called_at     DATETIME NULL,
  completed_at  DATETIME NULL,
  PRIMARY KEY (id),
  -- One queue entry per appointment, and one token per doctor per day.
  UNIQUE KEY uq_queue_appointment (appointment_id),
  UNIQUE KEY uq_queue_doctor_date_token (doctor_id, queue_date, token_no),
  -- Position calculations always filter by doctor, date and active status.
  KEY idx_queue_active (doctor_id, queue_date, status),
  KEY idx_queue_date (queue_date),
  CONSTRAINT fk_queue_appointment
    FOREIGN KEY (appointment_id) REFERENCES appointments (id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_queue_doctor
    FOREIGN KEY (doctor_id) REFERENCES doctors (id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT chk_queue_emergency CHECK (is_emergency IN (0, 1)),
  -- An entry marked emergency must record when that happened (queue order #2).
  CONSTRAINT chk_queue_emergency_time CHECK (is_emergency = 0 OR emergency_at IS NOT NULL),
  CONSTRAINT chk_queue_called_after_join CHECK (called_at IS NULL OR called_at >= joined_at)
) ENGINE = InnoDB;

-- ---------------------------------------------------------------------------
-- notifications: in-app messages for approaching turns and appointment news.
-- `dedupe_key` makes repeated notifications for the same event impossible.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  message    VARCHAR(255) NOT NULL,
  type       ENUM('info', 'appointment', 'queue', 'emergency', 'system') NOT NULL DEFAULT 'info',
  is_read    TINYINT(1) NOT NULL DEFAULT 0,
  dedupe_key VARCHAR(120) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_notifications_user_dedupe (user_id, dedupe_key),
  KEY idx_notifications_user_read (user_id, is_read, created_at),
  CONSTRAINT fk_notifications_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT chk_notifications_is_read CHECK (is_read IN (0, 1))
) ENGINE = InnoDB;
