require('dotenv').config();

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');
const { DEFAULT_META_DATA } = require('./catalog');

async function initialize() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true
  });
  try {
    const database = process.env.DB_NAME || 'school_erp';
    await connection.query(`CREATE DATABASE IF NOT EXISTS \`${database.replace(/`/g, '')}\``);
    await connection.changeUser({ database });
    const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    await connection.query(schema);
    const [[roleDescriptionColumn]] = await connection.execute(
      `SELECT COUNT(*) AS count
       FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'roles' AND COLUMN_NAME = 'description'`
    );
    if (!roleDescriptionColumn.count) {
      await connection.query('ALTER TABLE roles ADD COLUMN description TEXT NULL AFTER name');
    }
    for (const [column, definition] of [
      ['is_parent', 'TINYINT(1) NOT NULL DEFAULT 0'],
      ['landing_page_id', 'BIGINT UNSIGNED NULL']
    ]) {
      const [[existingColumn]] = await connection.execute(
        `SELECT COUNT(*) AS count
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'roles' AND COLUMN_NAME = ?`,
        [column]
      );
      if (!existingColumn.count) await connection.query(`ALTER TABLE roles ADD COLUMN \`${column}\` ${definition}`);
    }
    const [[landingPageForeignKey]] = await connection.execute(
      `SELECT COUNT(*) AS count FROM information_schema.TABLE_CONSTRAINTS
       WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'roles'
         AND CONSTRAINT_NAME = 'fk_roles_landing_page' AND CONSTRAINT_TYPE = 'FOREIGN KEY'`
    );
    if (!landingPageForeignKey.count) {
      await connection.query(
        'ALTER TABLE roles ADD CONSTRAINT fk_roles_landing_page FOREIGN KEY (landing_page_id) REFERENCES pages(id)'
      );
    }
    const staffColumns = [
      ['title_value_id', 'BIGINT UNSIGNED NULL'],
      ['gender_value_id', 'BIGINT UNSIGNED NULL'],
      ['date_of_birth', 'DATE NULL'],
      ['religion_value_id', 'BIGINT UNSIGNED NULL'],
      ['category_value_id', 'BIGINT UNSIGNED NULL'],
      ['marital_status_value_id', 'BIGINT UNSIGNED NULL'],
      ['mobile_no', 'VARCHAR(30) NULL'],
      ['email', 'VARCHAR(190) NULL'],
      ['blood_group_value_id', 'BIGINT UNSIGNED NULL'],
      ['employee_category_value_id', 'BIGINT UNSIGNED NULL'],
      ['joining_date', 'DATE NULL'],
      ['department_value_id', 'BIGINT UNSIGNED NULL'],
      ['designation_value_id', 'BIGINT UNSIGNED NULL'],
      ['employment_status_value_id', 'BIGINT UNSIGNED NULL'],
      ['mode_of_employment_value_id', 'BIGINT UNSIGNED NULL'],
      ['reporting_to_id', 'BIGINT UNSIGNED NULL'],
      ['aadhaar_ciphertext', 'TEXT NULL'],
      ['pan_code_ciphertext', 'TEXT NULL'],
      ['bank_name_ciphertext', 'TEXT NULL'],
      ['bank_account_ciphertext', 'TEXT NULL'],
      ['ifsc_code_ciphertext', 'TEXT NULL'],
      ['relieving_date', 'DATE NULL'],
      ['termination_reason', 'TEXT NULL'],
      ['is_reporting_person', 'TINYINT(1) NOT NULL DEFAULT 0'],
      ['is_login_access', 'TINYINT(1) NOT NULL DEFAULT 0'],
      ['image_path', 'VARCHAR(255) NULL']
    ];
    for (const [column, definition] of staffColumns) {
      const [[existingColumn]] = await connection.execute(
        `SELECT COUNT(*) AS count
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'staff' AND COLUMN_NAME = ?`,
        [column]
      );
      if (!existingColumn.count) {
        await connection.query(`ALTER TABLE staff ADD COLUMN \`${column}\` ${definition}`);
      }
    }
    await connection.query('UPDATE staff SET is_login_access = 1 WHERE user_id IS NOT NULL AND is_login_access = 0');
    const studentColumns = [
      ['parent_portal_user_id', 'BIGINT UNSIGNED NULL'],
      ['student_code', 'VARCHAR(40) NULL'],
      ['roll_no', 'VARCHAR(40) NULL'],
      ['title_value_id', 'BIGINT UNSIGNED NULL'],
      ['gender_value_id', 'BIGINT UNSIGNED NULL'],
      ['mobile_no', 'VARCHAR(30) NULL'],
      ['email', 'VARCHAR(190) NULL'],
      ['admission_category_value_id', 'BIGINT UNSIGNED NULL'],
      ['nationality', 'VARCHAR(100) NULL'],
      ['aadhaar_ciphertext', 'TEXT NULL'],
      ['religion_value_id', 'BIGINT UNSIGNED NULL'],
      ['community_value_id', 'BIGINT UNSIGNED NULL'],
      ['caste', 'VARCHAR(100) NULL'],
      ['student_type_value_id', 'BIGINT UNSIGNED NULL'],
      ['address', 'TEXT NULL'],
      ['country', 'VARCHAR(100) NULL'],
      ['state', 'VARCHAR(100) NULL'],
      ['district', 'VARCHAR(100) NULL'],
      ['city', 'VARCHAR(100) NULL'],
      ['blood_group_value_id', 'BIGINT UNSIGNED NULL'],
      ['father_name', 'VARCHAR(150) NULL'],
      ['father_mobile_no', 'VARCHAR(30) NULL'],
      ['father_email', 'VARCHAR(190) NULL'],
      ['father_education', 'VARCHAR(150) NULL'],
      ['father_profession', 'VARCHAR(150) NULL'],
      ['father_blood_group_value_id', 'BIGINT UNSIGNED NULL'],
      ['mother_name', 'VARCHAR(150) NULL'],
      ['mother_mobile_no', 'VARCHAR(30) NULL'],
      ['mother_email', 'VARCHAR(190) NULL'],
      ['mother_education', 'VARCHAR(150) NULL'],
      ['mother_profession', 'VARCHAR(150) NULL'],
      ['mother_blood_group_value_id', 'BIGINT UNSIGNED NULL'],
      ['guardian_name', 'VARCHAR(150) NULL'],
      ['guardian_mobile_no', 'VARCHAR(30) NULL'],
      ['guardian_email', 'VARCHAR(190) NULL'],
      ['admission_year', 'VARCHAR(30) NULL'],
      ['admitted_class_id', 'BIGINT UNSIGNED NULL'],
      ['academic_year_id', 'BIGINT UNSIGNED NULL'],
      ['class_id', 'BIGINT UNSIGNED NULL'],
      ['section_id', 'BIGINT UNSIGNED NULL'],
      ['date_of_enrol', 'DATE NULL'],
      ['admission_status_value_id', 'BIGINT UNSIGNED NULL'],
      ['fee_category_value_id', 'BIGINT UNSIGNED NULL'],
      ['emis_no', 'VARCHAR(50) NULL'],
      ['is_parent_portal', 'TINYINT(1) NOT NULL DEFAULT 0'],
      ['is_student_portal', 'TINYINT(1) NOT NULL DEFAULT 0'],
      ['image_path', 'VARCHAR(255) NULL'],
      ['is_hostel', 'TINYINT(1) NOT NULL DEFAULT 0'],
      ['is_transport', 'TINYINT(1) NOT NULL DEFAULT 0']
    ];
    for (const [column, definition] of studentColumns) {
      const [[existingColumn]] = await connection.execute(
        `SELECT COUNT(*) AS count
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'students' AND COLUMN_NAME = ?`,
        [column]
      );
      if (!existingColumn.count) {
        await connection.query(`ALTER TABLE students ADD COLUMN \`${column}\` ${definition}`);
      }
    }
    await connection.query(
      'UPDATE students SET student_code = admission_no WHERE student_code IS NULL OR student_code = \'\''
    );
    const [[studentCodeIndex]] = await connection.execute(
      `SELECT COUNT(*) AS count FROM information_schema.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'students' AND INDEX_NAME = 'uq_student_code'`
    );
    if (!studentCodeIndex.count) {
      await connection.query('ALTER TABLE students ADD UNIQUE KEY uq_student_code (institution_id, student_code)');
    }
    for (const [indexName, definition] of [
      ['ix_students_parent_portal', 'KEY ix_students_parent_portal (organization_id, institution_id, parent_portal_user_id)'],
      ['ix_students_class_section', 'KEY ix_students_class_section (organization_id, institution_id, class_id, section_id)']
    ]) {
      const [[existingIndex]] = await connection.execute(
        `SELECT COUNT(*) AS count FROM information_schema.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'students' AND INDEX_NAME = ?`,
        [indexName]
      );
      if (!existingIndex.count) await connection.query(`ALTER TABLE students ADD ${definition}`);
    }
    const [[parentPortalForeignKey]] = await connection.execute(
      `SELECT COUNT(*) AS count FROM information_schema.TABLE_CONSTRAINTS
       WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'students'
         AND CONSTRAINT_NAME = 'fk_students_parent_portal_user' AND CONSTRAINT_TYPE = 'FOREIGN KEY'`
    );
    if (!parentPortalForeignKey.count) {
      await connection.query(
        `ALTER TABLE students ADD CONSTRAINT fk_students_parent_portal_user
         FOREIGN KEY (organization_id, institution_id, parent_portal_user_id)
         REFERENCES users(organization_id, institution_id, id)`
      );
    }
    const [institutions] = await connection.query('SELECT organization_id, id FROM institutions');
    for (const institution of institutions) {
      for (const [code, name] of DEFAULT_META_DATA) {
        await connection.execute(
          `INSERT IGNORE INTO meta_data (organization_id, institution_id, code, name, is_active)
           VALUES (?, ?, ?, ?, 1)`,
          [institution.organization_id, institution.id, code, name]
        );
      }
    }
    const [existing] = await connection.execute('SELECT id FROM users WHERE username = ?', ['masteradmin']);
    if (!existing.length) {
      const password = process.env.MASTER_ADMIN_PASSWORD;
      if (!password) throw new Error('Set MASTER_ADMIN_PASSWORD in .env before initializing the database.');
      const hash = await bcrypt.hash(password, 12);
      await connection.execute(
        `INSERT INTO users (username, password_hash, user_type, display_name, is_active)
         VALUES (?, ?, 'master', 'Master Administrator', 1)`,
        ['masteradmin', hash]
      );
    }
    const modules = [
      ['roles', 'Roles'], ['master_data', 'Master Data'], ['admin_settings', 'Admin Settings'],
      ['students', 'Students'], ['staff', 'Teachers'], ['parents', 'Parents'],
      ['timetable', 'Time Table'], ['attendance', 'Attendance'], ['academic', 'Academic'],
      ['fees', 'Fees'], ['examinations', 'Examinations']
    ];
    for (const [code, name] of modules) {
      await connection.execute(
        `INSERT INTO modules (code, name, is_active) VALUES (?, ?, 1)
         ON DUPLICATE KEY UPDATE name = VALUES(name), is_active = 1`,
        [code, name]
      );
    }
    const pageRows = [
      ['setup', 'Setup', null, 1, null],
      ['organizations', 'Organizations', 'setup', 1, '/admin/organizations'],
      ['institutions', 'Institutions', 'setup', 2, '/admin/institutions'],
      ['modules', 'Modules', 'setup', 3, '/admin/modules'],
      ['system_settings', 'System Settings', null, 10, null],
      ['roles', 'Roles', 'system_settings', 1, '/admin/roles'],
      ['users', 'Users', 'system_settings', 2, '/admin/users'],
      ['master_data', 'Master Data', null, 20, null],
      ['meta_data', 'Meta Data', 'master_data', 1, '/admin/pages/meta_data'],
      ['templates', 'Templates', 'master_data', 2, '/admin/pages/templates'],
      ['admin_settings', 'Admin Settings', null, 30, null],
      ['classes', 'Class', 'admin_settings', 1, '/admin/pages/classes'],
      ['sections', 'Section', 'admin_settings', 2, '/admin/pages/sections'],
      ['subjects', 'Subjects', 'admin_settings', 3, '/admin/pages/subjects'],
      ['academic_year', 'Academic Year', 'admin_settings', 4, '/admin/pages/academic_year'],
      ['staff_subject_allocation', 'Staff Subject Allocation', 'admin_settings', 5, '/admin/pages/staff_subject_allocation'],
      ['class_teacher_allocation', 'Class Teacher Allocation', 'admin_settings', 6, '/admin/pages/class_teacher_allocation'],
      ['holidays', 'Holidays', 'admin_settings', 7, '/admin/pages/holidays'],
      ['teachers_module', 'Teachers', null, 40, null],
      ['teachers', 'Teachers', 'teachers_module', 1, '/admin/pages/teachers'],
      ['teacher_attendance', 'Attendance', 'teachers_module', 2, '/admin/pages/teacher_attendance'],
      ['students_module', 'Students', null, 50, null],
      ['students', 'Students', 'students_module', 1, '/admin/pages/students'],
      ['student_report', 'Report', 'students_module', 2, '/admin/pages/student_report'],
      ['admission_form', 'Admission Form', 'students_module', 3, '/admin/pages/admission_form'],
      ['timetable_module', 'Time Table', null, 60, null],
      ['timings', 'Timings', 'timetable_module', 1, '/admin/pages/timings'],
      ['timetable', 'Timetable', 'timetable_module', 2, '/admin/pages/timetable'],
      ['view_timetable', 'View Timetable', 'timetable_module', 3, '/admin/pages/view_timetable'],
      ['attendance_module', 'Attendance', null, 70, null],
      ['student_attendance', 'Student Attendance', 'attendance_module', 1, '/admin/pages/student_attendance'],
      ['student_view_attendance', 'Student View Attendance', 'attendance_module', 2, '/admin/pages/student_view_attendance'],
      ['staff_attendance', 'Staff Attendance', 'attendance_module', 3, '/admin/pages/staff_attendance'],
      ['staff_view_attendance', 'Staff View Attendance', 'attendance_module', 4, '/admin/pages/staff_view_attendance'],
      ['academic', 'Academic', null, 80, null],
      ['announcements', 'Announcements', 'academic', 1, '/admin/pages/announcements'],
      ['messages', 'Messages', 'academic', 2, '/admin/pages/messages'],
      ['assignments', 'Assignments', 'academic', 3, '/admin/pages/assignments'],
      ['activities', 'Activities', 'academic', 4, '/admin/pages/activities'],
      ['homework', 'Home Work', 'academic', 5, '/admin/pages/homework'],
      ['student_portal', 'Student Portal', null, 90, null],
      ['student_my_attendance', 'My Attendance', 'student_portal', 1, '/admin/pages/student_my_attendance'],
      ['student_my_homework', 'My Homework', 'student_portal', 2, '/admin/pages/student_my_homework'],
      ['student_my_assignment', 'My Assignment', 'student_portal', 3, '/admin/pages/student_my_assignment'],
      ['student_my_activities', 'My Activities', 'student_portal', 4, '/admin/pages/student_my_activities'],
      ['student_my_marksheet', 'My Marksheet', 'student_portal', 5, '/admin/pages/student_my_marksheet'],
      ['student_my_timetable', 'My TimeTable', 'student_portal', 6, '/admin/pages/student_my_timetable'],
      ['student_exam_timetable', 'My Exam TimeTable', 'student_portal', 7, '/admin/pages/student_exam_timetable'],
      ['teacher_portal', 'Teacher Portal', null, 100, null],
      ['teacher_my_attendance', 'My Attendance', 'teacher_portal', 1, '/admin/pages/teacher_my_attendance'],
      ['teacher_assign_homework', 'Assign Homework', 'teacher_portal', 2, '/admin/pages/teacher_assign_homework'],
      ['teacher_assign_assignment', 'Assign Assignment', 'teacher_portal', 3, '/admin/pages/teacher_assign_assignment'],
      ['teacher_assign_activities', 'Assign Activities', 'teacher_portal', 4, '/admin/pages/teacher_assign_activities'],
      ['teacher_exam_marksheet', 'Exam Marksheet', 'teacher_portal', 5, '/admin/pages/teacher_exam_marksheet'],
      ['teacher_student_search', 'Student Search', 'teacher_portal', 6, '/admin/pages/teacher_student_search'],
      ['teacher_my_timetable', 'My TimeTable', 'teacher_portal', 7, '/admin/pages/teacher_my_timetable'],
      ['teacher_exam_timetable', 'Exam TimeTable', 'teacher_portal', 8, '/admin/pages/teacher_exam_timetable'],
      ['teacher_timetable', 'Time Table', 'teacher_portal', 9, '/admin/pages/teacher_timetable']
    ];
    const pageIds = {};
    for (const [code, name, parentCode, sortOrder, route] of pageRows) {
      const parentId = parentCode ? pageIds[parentCode] : null;
      const [result] = await connection.execute(
        `INSERT INTO pages (code, name, parent_id, sort_order, route, is_active)
         VALUES (?, ?, ?, ?, ?, 1)
         ON DUPLICATE KEY UPDATE name = VALUES(name), parent_id = VALUES(parent_id),
                                 sort_order = VALUES(sort_order), route = VALUES(route), is_active = 1`,
        [code, name, parentId, sortOrder, route]
      );
      if (result.insertId) pageIds[code] = result.insertId;
      else {
        const [rows] = await connection.execute('SELECT id FROM pages WHERE code = ?', [code]);
        pageIds[code] = rows[0].id;
      }
    }
    const modulePages = {
      master_data: ['meta_data', 'templates'],
      admin_settings: ['classes', 'sections', 'subjects', 'academic_year', 'holidays'],
      staff: ['staff_subject_allocation', 'class_teacher_allocation', 'teachers',
        'teacher_my_attendance', 'teacher_assign_homework', 'teacher_assign_assignment',
        'teacher_assign_activities', 'teacher_exam_marksheet', 'teacher_student_search',
        'teacher_my_timetable', 'teacher_exam_timetable', 'teacher_timetable'],
      students: ['students', 'student_report', 'admission_form',
        'student_my_attendance', 'student_my_homework', 'student_my_assignment',
        'student_my_activities', 'student_my_marksheet', 'student_my_timetable',
        'student_exam_timetable'],
      timetable: ['timings', 'timetable', 'view_timetable'],
      attendance: ['teacher_attendance', 'student_attendance', 'student_view_attendance', 'staff_attendance', 'staff_view_attendance'],
      academic: ['announcements', 'messages', 'assignments', 'activities', 'homework']
    };
    for (const [moduleCode, pageCodes] of Object.entries(modulePages)) {
      const [[module]] = await connection.execute('SELECT id FROM modules WHERE code = ?', [moduleCode]);
      for (const pageCode of pageCodes) {
        await connection.execute(
          'INSERT IGNORE INTO module_pages (module_id, page_id) VALUES (?, ?)',
          [module.id, pageIds[pageCode]]
        );
      }
    }
    await connection.execute(
      `INSERT IGNORE INTO role_pages (role_id, page_id)
       SELECT r.id, p.id
       FROM roles r JOIN pages p ON p.code IN ('roles', 'users')
       WHERE r.is_system = 1`
    );
    console.log('Database initialized. Master login: masteradmin / (MASTER_ADMIN_PASSWORD)');
  } finally {
    await connection.end();
  }
}

initialize().catch((error) => {
  console.error('Database initialization failed:', error.message);
  process.exitCode = 1;
});
