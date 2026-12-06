CREATE TABLE IF NOT EXISTS organizations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  description TEXT NULL,
  address_line_1 VARCHAR(200) NULL,
  address_line_2 VARCHAR(200) NULL,
  location VARCHAR(120) NULL,
  country VARCHAR(100) NULL,
  state VARCHAR(100) NULL,
  district VARCHAR(100) NULL,
  pincode VARCHAR(20) NULL,
  mobile_no VARCHAR(30) NULL,
  email VARCHAR(190) NULL,
  contact_person VARCHAR(150) NULL,
  contact_no VARCHAR(30) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS institutions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  organization_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(30) NOT NULL,
  name VARCHAR(150) NOT NULL,
  address_line_1 VARCHAR(200) NULL,
  address_line_2 VARCHAR(200) NULL,
  location VARCHAR(120) NULL,
  country VARCHAR(100) NULL,
  state VARCHAR(100) NULL,
  district VARCHAR(100) NULL,
  pincode VARCHAR(20) NULL,
  mobile_no VARCHAR(30) NULL,
  email VARCHAR(190) NULL,
  contact_person VARCHAR(150) NULL,
  contact_no VARCHAR(30) NULL,
  license_valid_from DATE NULL,
  license_valid_to DATE NULL,
  logo_path VARCHAR(255) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_institution_code (organization_id, code),
  UNIQUE KEY uq_institution_tenant (organization_id, id),
  CONSTRAINT fk_institutions_organization FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE IF NOT EXISTS modules (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(50) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS institution_modules (
  institution_id BIGINT UNSIGNED NOT NULL,
  module_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (institution_id, module_id),
  CONSTRAINT fk_institution_modules_institution FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,
  CONSTRAINT fk_institution_modules_module FOREIGN KEY (module_id) REFERENCES modules(id)
);

CREATE TABLE IF NOT EXISTS pages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(60) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  parent_id BIGINT UNSIGNED NULL,
  sort_order INT NOT NULL DEFAULT 0,
  route VARCHAR(190) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  CONSTRAINT fk_pages_parent FOREIGN KEY (parent_id) REFERENCES pages(id)
);

CREATE TABLE IF NOT EXISTS module_pages (
  module_id BIGINT UNSIGNED NOT NULL,
  page_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (module_id, page_id),
  CONSTRAINT fk_module_pages_module FOREIGN KEY (module_id) REFERENCES modules(id) ON DELETE CASCADE,
  CONSTRAINT fk_module_pages_page FOREIGN KEY (page_id) REFERENCES pages(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS school_classes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  organization_id BIGINT UNSIGNED NOT NULL,
  institution_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(100) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_school_classes_code (institution_id, code),
  UNIQUE KEY uq_school_classes_tenant (organization_id, institution_id, id),
  CONSTRAINT fk_school_classes_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_school_classes_institution FOREIGN KEY (organization_id, institution_id) REFERENCES institutions(organization_id, id)
);

CREATE TABLE IF NOT EXISTS school_sections (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  organization_id BIGINT UNSIGNED NOT NULL,
  institution_id BIGINT UNSIGNED NOT NULL,
  class_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(100) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_school_sections_code (institution_id, class_id, code),
  UNIQUE KEY uq_school_sections_tenant (organization_id, institution_id, id),
  UNIQUE KEY uq_school_sections_class_tenant (organization_id, institution_id, class_id, id),
  CONSTRAINT fk_school_sections_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_school_sections_institution FOREIGN KEY (organization_id, institution_id) REFERENCES institutions(organization_id, id),
  CONSTRAINT fk_school_sections_class FOREIGN KEY (organization_id, institution_id, class_id) REFERENCES school_classes(organization_id, institution_id, id)
);

CREATE TABLE IF NOT EXISTS academic_years (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  organization_id BIGINT UNSIGNED NOT NULL,
  institution_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(100) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_academic_years_code (institution_id, code),
  UNIQUE KEY uq_academic_years_tenant (organization_id, institution_id, id),
  CONSTRAINT fk_academic_years_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_academic_years_institution FOREIGN KEY (organization_id, institution_id) REFERENCES institutions(organization_id, id)
);

CREATE TABLE IF NOT EXISTS school_subjects (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  organization_id BIGINT UNSIGNED NOT NULL,
  institution_id BIGINT UNSIGNED NOT NULL,
  class_id BIGINT UNSIGNED NOT NULL,
  section_id BIGINT UNSIGNED NOT NULL,
  academic_year_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(100) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_school_subjects_code (institution_id, code),
  UNIQUE KEY uq_school_subjects_tenant (organization_id, institution_id, id),
  CONSTRAINT fk_school_subjects_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_school_subjects_institution FOREIGN KEY (organization_id, institution_id) REFERENCES institutions(organization_id, id),
  CONSTRAINT fk_school_subjects_class FOREIGN KEY (organization_id, institution_id, class_id) REFERENCES school_classes(organization_id, institution_id, id),
  CONSTRAINT fk_school_subjects_section FOREIGN KEY (organization_id, institution_id, class_id, section_id) REFERENCES school_sections(organization_id, institution_id, class_id, id),
  CONSTRAINT fk_school_subjects_academic_year FOREIGN KEY (organization_id, institution_id, academic_year_id) REFERENCES academic_years(organization_id, institution_id, id)
);

CREATE TABLE IF NOT EXISTS school_holidays (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  organization_id BIGINT UNSIGNED NOT NULL,
  institution_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(150) NOT NULL,
  holiday_date DATE NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_school_holidays_code (institution_id, code),
  UNIQUE KEY uq_school_holidays_tenant (organization_id, institution_id, id),
  CONSTRAINT fk_school_holidays_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_school_holidays_institution FOREIGN KEY (organization_id, institution_id) REFERENCES institutions(organization_id, id)
);

CREATE TABLE IF NOT EXISTS meta_data (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  organization_id BIGINT UNSIGNED NOT NULL,
  institution_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(50) NOT NULL,
  name VARCHAR(100) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_meta_data_code (institution_id, code),
  UNIQUE KEY uq_meta_data_tenant (organization_id, institution_id, id),
  CONSTRAINT fk_meta_data_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_meta_data_institution FOREIGN KEY (organization_id, institution_id) REFERENCES institutions(organization_id, id)
);

CREATE TABLE IF NOT EXISTS meta_data_values (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  organization_id BIGINT UNSIGNED NOT NULL,
  institution_id BIGINT UNSIGNED NOT NULL,
  meta_data_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(50) NOT NULL,
  value_name VARCHAR(100) NOT NULL,
  sequence_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_meta_data_values_code (institution_id, meta_data_id, code),
  UNIQUE KEY uq_meta_data_values_tenant (organization_id, institution_id, id),
  CONSTRAINT fk_meta_data_values_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_meta_data_values_institution FOREIGN KEY (organization_id, institution_id) REFERENCES institutions(organization_id, id),
  CONSTRAINT fk_meta_data_values_meta_data FOREIGN KEY (organization_id, institution_id, meta_data_id) REFERENCES meta_data(organization_id, institution_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS roles (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  organization_id BIGINT UNSIGNED NOT NULL,
  institution_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(100) NOT NULL,
  description TEXT NULL,
  is_system TINYINT(1) NOT NULL DEFAULT 0,
  is_parent TINYINT(1) NOT NULL DEFAULT 0,
  landing_page_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_role_name_institution (institution_id, name),
  UNIQUE KEY uq_role_tenant (organization_id, institution_id, id),
  CONSTRAINT fk_roles_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_roles_institution FOREIGN KEY (organization_id, institution_id) REFERENCES institutions(organization_id, id),
  CONSTRAINT fk_roles_landing_page FOREIGN KEY (landing_page_id) REFERENCES pages(id)
);

CREATE TABLE IF NOT EXISTS role_pages (
  role_id BIGINT UNSIGNED NOT NULL,
  page_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (role_id, page_id),
  CONSTRAINT fk_role_pages_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
  CONSTRAINT fk_role_pages_page FOREIGN KEY (page_id) REFERENCES pages(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(80) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  user_type ENUM('master', 'institution', 'student', 'staff', 'parent') NOT NULL,
  organization_id BIGINT UNSIGNED NULL,
  institution_id BIGINT UNSIGNED NULL,
  role_id BIGINT UNSIGNED NULL,
  display_name VARCHAR(150) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_users_tenant (organization_id, institution_id, id),
  CONSTRAINT fk_users_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_users_institution FOREIGN KEY (organization_id, institution_id) REFERENCES institutions(organization_id, id),
  CONSTRAINT fk_users_role FOREIGN KEY (organization_id, institution_id, role_id) REFERENCES roles(organization_id, institution_id, id)
);

CREATE TABLE IF NOT EXISTS students (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  organization_id BIGINT UNSIGNED NOT NULL,
  institution_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NULL UNIQUE,
  parent_portal_user_id BIGINT UNSIGNED NULL,
  student_code VARCHAR(40) NULL,
  admission_no VARCHAR(40) NOT NULL,
  roll_no VARCHAR(40) NULL,
  title_value_id BIGINT UNSIGNED NULL,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NULL,
  gender_value_id BIGINT UNSIGNED NULL,
  date_of_birth DATE NULL,
  mobile_no VARCHAR(30) NULL,
  email VARCHAR(190) NULL,
  admission_category_value_id BIGINT UNSIGNED NULL,
  nationality VARCHAR(100) NULL,
  aadhaar_ciphertext TEXT NULL,
  religion_value_id BIGINT UNSIGNED NULL,
  community_value_id BIGINT UNSIGNED NULL,
  caste VARCHAR(100) NULL,
  student_type_value_id BIGINT UNSIGNED NULL,
  address TEXT NULL,
  country VARCHAR(100) NULL,
  state VARCHAR(100) NULL,
  district VARCHAR(100) NULL,
  city VARCHAR(100) NULL,
  blood_group_value_id BIGINT UNSIGNED NULL,
  father_name VARCHAR(150) NULL,
  father_mobile_no VARCHAR(30) NULL,
  father_email VARCHAR(190) NULL,
  father_education VARCHAR(150) NULL,
  father_profession VARCHAR(150) NULL,
  father_blood_group_value_id BIGINT UNSIGNED NULL,
  mother_name VARCHAR(150) NULL,
  mother_mobile_no VARCHAR(30) NULL,
  mother_email VARCHAR(190) NULL,
  mother_education VARCHAR(150) NULL,
  mother_profession VARCHAR(150) NULL,
  mother_blood_group_value_id BIGINT UNSIGNED NULL,
  guardian_name VARCHAR(150) NULL,
  guardian_mobile_no VARCHAR(30) NULL,
  guardian_email VARCHAR(190) NULL,
  admission_year VARCHAR(30) NULL,
  admitted_class_id BIGINT UNSIGNED NULL,
  academic_year_id BIGINT UNSIGNED NULL,
  class_id BIGINT UNSIGNED NULL,
  section_id BIGINT UNSIGNED NULL,
  date_of_enrol DATE NULL,
  admission_status_value_id BIGINT UNSIGNED NULL,
  fee_category_value_id BIGINT UNSIGNED NULL,
  emis_no VARCHAR(50) NULL,
  is_parent_portal TINYINT(1) NOT NULL DEFAULT 0,
  is_student_portal TINYINT(1) NOT NULL DEFAULT 0,
  image_path VARCHAR(255) NULL,
  is_hostel TINYINT(1) NOT NULL DEFAULT 0,
  is_transport TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_student_admission (institution_id, admission_no),
  UNIQUE KEY uq_student_code (institution_id, student_code),
  UNIQUE KEY uq_students_tenant (organization_id, institution_id, id),
  KEY ix_students_parent_portal (organization_id, institution_id, parent_portal_user_id),
  KEY ix_students_class_section (organization_id, institution_id, class_id, section_id),
  CONSTRAINT fk_students_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_students_institution FOREIGN KEY (organization_id, institution_id) REFERENCES institutions(organization_id, id),
  CONSTRAINT fk_students_user FOREIGN KEY (organization_id, institution_id, user_id) REFERENCES users(organization_id, institution_id, id),
  CONSTRAINT fk_students_parent_portal_user FOREIGN KEY (organization_id, institution_id, parent_portal_user_id) REFERENCES users(organization_id, institution_id, id)
);

CREATE TABLE IF NOT EXISTS staff (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  organization_id BIGINT UNSIGNED NOT NULL,
  institution_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NULL UNIQUE,
  employee_no VARCHAR(40) NOT NULL,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NULL,
  title_value_id BIGINT UNSIGNED NULL,
  gender_value_id BIGINT UNSIGNED NULL,
  date_of_birth DATE NULL,
  religion_value_id BIGINT UNSIGNED NULL,
  category_value_id BIGINT UNSIGNED NULL,
  marital_status_value_id BIGINT UNSIGNED NULL,
  mobile_no VARCHAR(30) NULL,
  email VARCHAR(190) NULL,
  blood_group_value_id BIGINT UNSIGNED NULL,
  employee_category_value_id BIGINT UNSIGNED NULL,
  joining_date DATE NULL,
  department_value_id BIGINT UNSIGNED NULL,
  designation_value_id BIGINT UNSIGNED NULL,
  employment_status_value_id BIGINT UNSIGNED NULL,
  mode_of_employment_value_id BIGINT UNSIGNED NULL,
  reporting_to_id BIGINT UNSIGNED NULL,
  aadhaar_ciphertext TEXT NULL,
  pan_code_ciphertext TEXT NULL,
  bank_name_ciphertext TEXT NULL,
  bank_account_ciphertext TEXT NULL,
  ifsc_code_ciphertext TEXT NULL,
  relieving_date DATE NULL,
  termination_reason TEXT NULL,
  is_reporting_person TINYINT(1) NOT NULL DEFAULT 0,
  is_login_access TINYINT(1) NOT NULL DEFAULT 0,
  image_path VARCHAR(255) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_staff_employee (institution_id, employee_no),
  UNIQUE KEY uq_staff_tenant (organization_id, institution_id, id),
  KEY ix_staff_reporting_to (organization_id, institution_id, reporting_to_id),
  CONSTRAINT fk_staff_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_staff_institution FOREIGN KEY (organization_id, institution_id) REFERENCES institutions(organization_id, id),
  CONSTRAINT fk_staff_user FOREIGN KEY (organization_id, institution_id, user_id) REFERENCES users(organization_id, institution_id, id)
);

CREATE TABLE IF NOT EXISTS staff_experiences (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  organization_id BIGINT UNSIGNED NOT NULL,
  institution_id BIGINT UNSIGNED NOT NULL,
  staff_id BIGINT UNSIGNED NOT NULL,
  from_date DATE NOT NULL,
  to_date DATE NULL,
  worked_institution VARCHAR(150) NOT NULL,
  total_experience_year DECIMAL(5,2) NOT NULL,
  designation VARCHAR(100) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_staff_experiences_staff (organization_id, institution_id, staff_id),
  CONSTRAINT fk_staff_experiences_staff FOREIGN KEY (organization_id, institution_id, staff_id)
    REFERENCES staff(organization_id, institution_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS staff_education (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  organization_id BIGINT UNSIGNED NOT NULL,
  institution_id BIGINT UNSIGNED NOT NULL,
  staff_id BIGINT UNSIGNED NOT NULL,
  course_degree VARCHAR(150) NOT NULL,
  year_of_completion SMALLINT UNSIGNED NOT NULL,
  percentage DECIMAL(5,2) NULL,
  studied_institution VARCHAR(150) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_staff_education_staff (organization_id, institution_id, staff_id),
  CONSTRAINT fk_staff_education_staff FOREIGN KEY (organization_id, institution_id, staff_id)
    REFERENCES staff(organization_id, institution_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS parents (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  organization_id BIGINT UNSIGNED NOT NULL,
  institution_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NULL UNIQUE,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NULL,
  mobile_no VARCHAR(30) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_parents_tenant (organization_id, institution_id, id),
  CONSTRAINT fk_parents_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_parents_institution FOREIGN KEY (organization_id, institution_id) REFERENCES institutions(organization_id, id),
  CONSTRAINT fk_parents_user FOREIGN KEY (organization_id, institution_id, user_id) REFERENCES users(organization_id, institution_id, id)
);

CREATE TABLE IF NOT EXISTS student_parents (
  organization_id BIGINT UNSIGNED NOT NULL,
  institution_id BIGINT UNSIGNED NOT NULL,
  student_id BIGINT UNSIGNED NOT NULL,
  parent_id BIGINT UNSIGNED NOT NULL,
  relationship VARCHAR(40) NULL,
  PRIMARY KEY (student_id, parent_id),
  CONSTRAINT fk_student_parents_student FOREIGN KEY (organization_id, institution_id, student_id) REFERENCES students(organization_id, institution_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_student_parents_parent FOREIGN KEY (organization_id, institution_id, parent_id) REFERENCES parents(organization_id, institution_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS app_sessions (
  session_id VARCHAR(128) NOT NULL PRIMARY KEY,
  expires_at BIGINT UNSIGNED NOT NULL,
  session_data MEDIUMTEXT NOT NULL,
  KEY ix_app_sessions_expiry (expires_at)
);
