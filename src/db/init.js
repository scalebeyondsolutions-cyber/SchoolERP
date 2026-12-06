require('dotenv').config();

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const pool = require('../db');
const { DEFAULT_META_DATA } = require('./catalog');

const modules = [
  ['roles', 'Roles'], ['master_data', 'Master Data'], ['admin_settings', 'Admin Settings'],
  ['students', 'Students'], ['staff', 'Teachers'], ['parents', 'Parents'],
  ['timetable', 'Time Table'], ['attendance', 'Attendance'], ['academic', 'Academic'],
  ['fees', 'Fees'], ['examinations', 'Examinations']
];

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

async function initialize() {
  const schema = fs.readFileSync(path.join(__dirname, 'schema.postgres.sql'), 'utf8');
  await pool.rawQuery(schema);

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [institutions] = await connection.query('SELECT organization_id, id FROM institutions');
    for (const institution of institutions) {
      for (const [code, name] of DEFAULT_META_DATA) {
        await connection.execute(
          `INSERT INTO meta_data (organization_id, institution_id, code, name, is_active)
           VALUES ($1, $2, $3, $4, 1)
           ON CONFLICT (institution_id, code) DO NOTHING`,
          [institution.organization_id, institution.id, code, name]
        );
      }
    }

    const [existing] = await connection.execute('SELECT id FROM users WHERE username = $1', ['masteradmin']);
    if (!existing.length) {
      const password = process.env.MASTER_ADMIN_PASSWORD;
      if (!password) throw new Error('Set MASTER_ADMIN_PASSWORD before initializing the database.');
      const hash = await bcrypt.hash(password, 12);
      await connection.execute(
        `INSERT INTO users (username, password_hash, user_type, display_name, is_active)
         VALUES ($1, $2, 'master', 'Master Administrator', 1)`,
        ['masteradmin', hash]
      );
    }

    for (const [code, name] of modules) {
      await connection.execute(
        `INSERT INTO modules (code, name, is_active) VALUES ($1, $2, 1)
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, is_active = 1`,
        [code, name]
      );
    }

    const pageIds = {};
    for (const [code, name, parentCode, sortOrder, route] of pageRows) {
      const parentId = parentCode ? pageIds[parentCode] : null;
      const [result] = await connection.execute(
        `INSERT INTO pages (code, name, parent_id, sort_order, route, is_active)
         VALUES ($1, $2, $3, $4, $5, 1)
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, parent_id = EXCLUDED.parent_id,
                                          sort_order = EXCLUDED.sort_order, route = EXCLUDED.route,
                                          is_active = 1
         RETURNING id`,
        [code, name, parentId, sortOrder, route]
      );
      pageIds[code] = result.insertId;
    }

    for (const [moduleCode, pageCodes] of Object.entries(modulePages)) {
      const [modulesFound] = await connection.execute('SELECT id FROM modules WHERE code = $1', [moduleCode]);
      if (!modulesFound.length) throw new Error(`Missing seeded module: ${moduleCode}`);
      for (const pageCode of pageCodes) {
        await connection.execute(
          `INSERT INTO module_pages (module_id, page_id) VALUES ($1, $2)
           ON CONFLICT DO NOTHING`,
          [modulesFound[0].id, pageIds[pageCode]]
        );
      }
    }

    await connection.execute(
      `INSERT INTO role_pages (role_id, page_id)
       SELECT r.id, p.id
       FROM roles r JOIN pages p ON p.code IN ('roles', 'users')
       WHERE r.is_system = 1
       ON CONFLICT DO NOTHING`
    );

    await connection.commit();
    console.log('PostgreSQL database initialized. Master login: masteradmin.');
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

initialize()
  .catch((error) => {
    console.error('Database initialization failed:', error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
