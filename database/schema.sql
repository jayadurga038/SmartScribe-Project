-- SmartScribe Exam Assistance Platform — MySQL Database Schema
-- Run this file or run `npm run seed` to initialize a clean database and tables.

DROP DATABASE IF EXISTS smartscribe;
CREATE DATABASE smartscribe
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE smartscribe;

-- 1. Users table (Students, Volunteers, and Admin)
CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  public_id VARCHAR(20) NOT NULL UNIQUE,
  role ENUM('student', 'volunteer', 'admin') NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  phone VARCHAR(30) NOT NULL,
  city VARCHAR(80) NOT NULL,
  education_level ENUM('secondary', 'higher_secondary', 'undergraduate', 'postgraduate') NULL,
  password_hash VARCHAR(255) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. Volunteer profiles (1-to-1 with volunteer users)
CREATE TABLE IF NOT EXISTS volunteer_profiles (
  user_id INT PRIMARY KEY,
  qualification_level ENUM('higher_secondary', 'graduate', 'postgraduate') NOT NULL DEFAULT 'graduate',
  qualification_label VARCHAR(120) NULL,
  is_stem TINYINT(1) NOT NULL DEFAULT 0,
  languages JSON NOT NULL,
  assistance_types JSON NOT NULL,
  preferred_sessions JSON NULL,
  proof_filename VARCHAR(255) NULL,
  proof_original_name VARCHAR(255) NULL,
  proof_mime_type VARCHAR(100) NULL,
  proof_size_bytes INT NULL,
  verification_status ENUM('pending', 'verified', 'rejected') NOT NULL DEFAULT 'pending',
  verified_by INT NULL,
  verified_at DATETIME NULL,
  rejection_reason VARCHAR(255) NULL,
  avg_rating DECIMAL(3,2) NOT NULL DEFAULT 0.00,
  completed_count INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_vp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_vp_verifier FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL
);

-- 3. Volunteer availability (specific dates and exam sessions)
CREATE TABLE IF NOT EXISTS volunteer_availability (
  id INT AUTO_INCREMENT PRIMARY KEY,
  volunteer_id INT NOT NULL,
  available_date DATE NOT NULL,
  session_slot ENUM('morning', 'afternoon', 'evening') NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_vol_date_session (volunteer_id, available_date, session_slot),
  INDEX idx_avail_lookup (available_date, session_slot),
  CONSTRAINT fk_va_volunteer FOREIGN KEY (volunteer_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 4. Eligibility rules (Admin-configured MAXIMUM volunteer qualification per student level)
CREATE TABLE IF NOT EXISTS eligibility_rules (
  id INT AUTO_INCREMENT PRIMARY KEY,
  student_level ENUM('secondary', 'higher_secondary', 'undergraduate', 'postgraduate') NOT NULL UNIQUE,
  max_volunteer_qualification ENUM('higher_secondary', 'graduate', 'postgraduate') NOT NULL,
  require_verified_proof TINYINT(1) NOT NULL DEFAULT 1,
  require_exact_language TINYINT(1) NOT NULL DEFAULT 1,
  require_stem_for_science TINYINT(1) NOT NULL DEFAULT 0,
  updated_by INT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_er_admin FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);

-- 5. Exam assistance requests
CREATE TABLE IF NOT EXISTS exam_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_code VARCHAR(20) NOT NULL UNIQUE,
  student_id INT NOT NULL,
  exam_name VARCHAR(150) NOT NULL,
  subject VARCHAR(120) NOT NULL,
  is_stem_subject TINYINT(1) NOT NULL DEFAULT 0,
  exam_date DATE NOT NULL,
  session_slot ENUM('morning', 'afternoon', 'evening') NOT NULL,
  city VARCHAR(80) NOT NULL,
  exam_centre VARCHAR(180) NOT NULL,
  exam_language VARCHAR(50) NOT NULL,
  education_level ENUM('secondary', 'higher_secondary', 'undergraduate', 'postgraduate') NOT NULL,
  assistance_type ENUM('writing', 'reading', 'both') NOT NULL,
  status ENUM('Pending', 'Offered', 'Accepted', 'Completed', 'Cancelled', 'No Volunteer Found') NOT NULL DEFAULT 'Pending',
  primary_volunteer_id INT NULL,
  needs_admin_attention TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_req_student (student_id),
  INDEX idx_req_date_session (exam_date, session_slot),
  INDEX idx_req_status (status),
  CONSTRAINT fk_req_student FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_req_primary_vol FOREIGN KEY (primary_volunteer_id) REFERENCES users(id) ON DELETE SET NULL
);

-- 6. Request assignments (Primary offer/accepted + up to 3 ranked backups)
CREATE TABLE IF NOT EXISTS request_assignments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NOT NULL,
  volunteer_id INT NOT NULL,
  assignment_role ENUM('primary', 'backup') NOT NULL,
  rank_order INT NOT NULL DEFAULT 1,
  status ENUM('offered', 'accepted', 'rejected', 'withdrawn', 'expired', 'promoted') NOT NULL,
  note VARCHAR(255) NULL,
  responded_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_ra_request (request_id, assignment_role, rank_order),
  INDEX idx_ra_volunteer (volunteer_id, status),
  CONSTRAINT fk_ra_request FOREIGN KEY (request_id) REFERENCES exam_requests(id) ON DELETE CASCADE,
  CONSTRAINT fk_ra_volunteer FOREIGN KEY (volunteer_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 7. Request timeline events (for visual timeline on Request Details page)
CREATE TABLE IF NOT EXISTS request_timeline (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NOT NULL,
  event_title VARCHAR(120) NOT NULL,
  event_detail VARCHAR(255) NOT NULL,
  event_state ENUM('done', 'active', 'warning', 'error') NOT NULL DEFAULT 'done',
  created_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_rt_request (request_id),
  CONSTRAINT fk_rt_request FOREIGN KEY (request_id) REFERENCES exam_requests(id) ON DELETE CASCADE,
  CONSTRAINT fk_rt_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

-- 8. Student feedback after exam completion
CREATE TABLE IF NOT EXISTS feedback (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NOT NULL UNIQUE,
  student_id INT NOT NULL,
  volunteer_id INT NOT NULL,
  rating TINYINT NOT NULL,
  highlights JSON NULL,
  comments TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_fb_request FOREIGN KEY (request_id) REFERENCES exam_requests(id) ON DELETE CASCADE,
  CONSTRAINT fk_fb_student FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_fb_volunteer FOREIGN KEY (volunteer_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 9. Admin alerts (triggered when no volunteer or backup remains)
CREATE TABLE IF NOT EXISTS admin_alerts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NULL,
  alert_type ENUM('no_volunteer', 'backup_exhausted', 'volunteer_withdrew') NOT NULL,
  message VARCHAR(255) NOT NULL,
  is_resolved TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_aa_resolved (is_resolved),
  CONSTRAINT fk_aa_request FOREIGN KEY (request_id) REFERENCES exam_requests(id) ON DELETE CASCADE
);
