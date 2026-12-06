const express = require('express');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const storagePaths = require('../storage-paths');
const pool = require('../db');
const { requirePage } = require('../middleware/auth');
const { encryptField, decryptField } = require('../security/field-encryption');

const router = express.Router();
const PAGE_SIZE = 25;
const BASE_PATH = '/admin/pages/students';
const uploadDirectory = storagePaths.studentImages;
const metadataFields = [
  ['title_value_id', 'title'],
  ['gender_value_id', 'gender'],
  ['admission_category_value_id', 'admission_category'],
  ['religion_value_id', 'religion'],
  ['community_value_id', 'community'],
  ['student_type_value_id', 'student_type'],
  ['blood_group_value_id', 'blood_group'],
  ['father_blood_group_value_id', 'blood_group'],
  ['mother_blood_group_value_id', 'blood_group'],
  ['admission_status_value_id', 'admission_status'],
  ['fee_category_value_id', 'fee_category']
];
const metadataCodes = [...new Set(metadataFields.map(([, code]) => code))];
const studentColumns = [
  'student_code', 'admission_no', 'roll_no', 'title_value_id', 'first_name', 'last_name',
  'gender_value_id', 'date_of_birth', 'mobile_no', 'email', 'admission_category_value_id',
  'nationality', 'aadhaar_ciphertext', 'religion_value_id', 'community_value_id', 'caste',
  'student_type_value_id', 'address', 'country', 'state', 'district', 'city',
  'blood_group_value_id', 'father_name', 'father_mobile_no', 'father_email',
  'father_education', 'father_profession', 'father_blood_group_value_id', 'mother_name',
  'mother_mobile_no', 'mother_email', 'mother_education', 'mother_profession',
  'mother_blood_group_value_id', 'guardian_name', 'guardian_mobile_no', 'guardian_email',
  'admission_year', 'admitted_class_id', 'academic_year_id', 'class_id', 'section_id',
  'date_of_enrol', 'admission_status_value_id', 'fee_category_value_id', 'emis_no',
  'is_parent_portal', 'is_student_portal', 'parent_portal_user_id', 'image_path',
  'is_hostel', 'is_transport', 'is_active'
];

fs.mkdirSync(uploadDirectory, { recursive: true });

const imageUpload = multer({
  storage: multer.diskStorage({
    destination: uploadDirectory,
    filename: (req, file, callback) => {
      const extensionByMime = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };
      callback(null, `${Date.now()}-${require('crypto').randomBytes(8).toString('hex')}${extensionByMime[file.mimetype]}`);
    }
  }),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype)) {
      return callback(new Error('Student image must be a PNG, JPEG, or WebP image.'));
    }
    callback(null, true);
  }
}).single('image');

function text(body, field) {
  return String(body[field] || '').trim();
}

function limitedText(body, field, maxLength, label) {
  const value = text(body, field);
  if (value.length > maxLength) throw validationError(`${label} must be ${maxLength} characters or fewer.`);
  return value;
}

function validationError(message) {
  const error = new Error(message);
  error.isValidationError = true;
  return error;
}

function redirectError(req, res, message, target) {
  req.flash('error', message);
  return res.redirect(target);
}

function validDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return date.getUTCFullYear() === Number(match[1]) &&
    date.getUTCMonth() + 1 === Number(match[2]) &&
    date.getUTCDate() === Number(match[3]);
}

function optionalDate(body, field, label) {
  const value = text(body, field);
  if (value && !validDate(value)) throw validationError(`${label} must be a valid date.`);
  return value || null;
}

function optionalId(body, field, label) {
  const raw = text(body, field);
  if (!raw) return null;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) throw validationError(`Select a valid ${label}.`);
  return value;
}

function validEmail(value, label) {
  if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    throw validationError(`Enter a valid ${label}.`);
  }
}

function uploadImage(req, res, next) {
  imageUpload(req, res, (error) => {
    if (error) {
      const target = req.params.id ? `${BASE_PATH}/${req.params.id}/edit` : `${BASE_PATH}/new`;
      return redirectError(req, res, error.message, target);
    }
    next();
  });
}

async function removeUploadedFile(file) {
  if (!file) return;
  try {
    await fs.promises.unlink(file.path);
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Unable to remove uploaded student image:', error.message);
  }
}

async function removeOldImage(imagePath) {
  if (!imagePath || path.basename(imagePath) !== imagePath) return;
  await removeUploadedFile({ path: path.join(uploadDirectory, imagePath) });
}

async function loadMetadataOptions(tenant) {
  const placeholders = metadataCodes.map(() => '?').join(', ');
  const [rows] = await pool.execute(
    `SELECT m.code, v.id, v.value_name, v.is_active, v.sequence_order
     FROM meta_data m
     LEFT JOIN meta_data_values v
       ON v.meta_data_id = m.id AND v.organization_id = m.organization_id
       AND v.institution_id = m.institution_id
     WHERE m.organization_id = ? AND m.institution_id = ? AND m.code IN (${placeholders})
     ORDER BY m.code, v.sequence_order, v.value_name`,
    [tenant.organizationId, tenant.institutionId, ...metadataCodes]
  );
  const options = Object.fromEntries(metadataCodes.map((code) => [code, []]));
  for (const row of rows) {
    if (row.id !== null) options[row.code].push(row);
  }
  return options;
}

async function validateMetadataSelections(tenant, body, currentStudent) {
  const values = {};
  const selectedIds = [];
  for (const [field] of metadataFields) {
    const raw = text(body, field);
    if (!raw) {
      values[field] = null;
      continue;
    }
    const id = Number(raw);
    if (!Number.isSafeInteger(id) || id < 1) throw validationError('Select valid meta data values.');
    values[field] = id;
    selectedIds.push(id);
  }
  if (!selectedIds.length) return values;
  const uniqueIds = [...new Set(selectedIds)];
  const placeholders = uniqueIds.map(() => '?').join(', ');
  const [rows] = await pool.execute(
    `SELECT v.id, v.is_active, m.code
     FROM meta_data_values v
     JOIN meta_data m
       ON m.id = v.meta_data_id AND m.organization_id = v.organization_id
       AND m.institution_id = v.institution_id
     WHERE v.organization_id = ? AND v.institution_id = ? AND v.id IN (${placeholders})`,
    [tenant.organizationId, tenant.institutionId, ...uniqueIds]
  );
  const rowsById = new Map(rows.map((row) => [Number(row.id), row]));
  for (const [field, expectedCode] of metadataFields) {
    const id = values[field];
    if (!id) continue;
    const row = rowsById.get(id);
    if (!row || row.code !== expectedCode) throw validationError('Select valid meta data values.');
    if (!row.is_active && (!currentStudent || Number(currentStudent[field]) !== id)) {
      throw validationError('Inactive meta data values cannot be assigned to a student.');
    }
  }
  return values;
}

function studentProfileFromRequest(body) {
  const studentCode = limitedText(body, 'student_code', 40, 'Student ID');
  const registrationNo = limitedText(body, 'admission_no', 40, 'Registration number');
  const firstName = limitedText(body, 'first_name', 100, 'First name');
  if (!studentCode || !registrationNo || !firstName) {
    throw validationError('Student ID, first name, and registration number are required.');
  }

  const profile = {
    student_code: studentCode,
    admission_no: registrationNo,
    roll_no: limitedText(body, 'roll_no', 40, 'Roll number') || null,
    first_name: firstName,
    last_name: limitedText(body, 'last_name', 100, 'Last name') || null,
    date_of_birth: optionalDate(body, 'date_of_birth', 'Date of birth'),
    mobile_no: limitedText(body, 'mobile_no', 30, 'Mobile number') || null,
    email: limitedText(body, 'email', 190, 'Email') || null,
    nationality: limitedText(body, 'nationality', 100, 'Nationality') || null,
    aadhaar_ciphertext: encryptField(limitedText(body, 'aadhaar', 40, 'Aadhaar number')),
    caste: limitedText(body, 'caste', 100, 'Caste') || null,
    address: limitedText(body, 'address', 5000, 'Address') || null,
    country: limitedText(body, 'country', 100, 'Country') || null,
    state: limitedText(body, 'state', 100, 'State') || null,
    district: limitedText(body, 'district', 100, 'District') || null,
    city: limitedText(body, 'city', 100, 'City') || null,
    father_name: limitedText(body, 'father_name', 150, 'Father name') || null,
    father_mobile_no: limitedText(body, 'father_mobile_no', 30, 'Father mobile number') || null,
    father_email: limitedText(body, 'father_email', 190, 'Father email') || null,
    father_education: limitedText(body, 'father_education', 150, 'Father education') || null,
    father_profession: limitedText(body, 'father_profession', 150, 'Father profession') || null,
    mother_name: limitedText(body, 'mother_name', 150, 'Mother name') || null,
    mother_mobile_no: limitedText(body, 'mother_mobile_no', 30, 'Mother mobile number') || null,
    mother_email: limitedText(body, 'mother_email', 190, 'Mother email') || null,
    mother_education: limitedText(body, 'mother_education', 150, 'Mother education') || null,
    mother_profession: limitedText(body, 'mother_profession', 150, 'Mother profession') || null,
    guardian_name: limitedText(body, 'guardian_name', 150, 'Guardian name') || null,
    guardian_mobile_no: limitedText(body, 'guardian_mobile_no', 30, 'Guardian mobile number') || null,
    guardian_email: limitedText(body, 'guardian_email', 190, 'Guardian email') || null,
    admission_year: limitedText(body, 'admission_year', 30, 'Admission year') || null,
    date_of_enrol: optionalDate(body, 'date_of_enrol', 'Date of enrolment'),
    emis_no: limitedText(body, 'emis_no', 50, 'EMIS number') || null,
    is_parent_portal: body.is_parent_portal === 'on' ? 1 : 0,
    is_student_portal: body.is_student_portal === 'on' ? 1 : 0,
    is_hostel: body.is_hostel === 'on' ? 1 : 0,
    is_transport: body.is_transport === 'on' ? 1 : 0,
    is_active: body.is_active === 'on' ? 1 : 0
  };
  for (const [field, label] of [
    ['email', 'email'], ['father_email', 'father email'],
    ['mother_email', 'mother email'], ['guardian_email', 'guardian email']
  ]) validEmail(profile[field], label);
  return profile;
}

async function validateAcademicReferences(tenant, body) {
  const references = {
    admitted_class_id: optionalId(body, 'admitted_class_id', 'admitted class'),
    academic_year_id: optionalId(body, 'academic_year_id', 'academic year'),
    class_id: optionalId(body, 'class_id', 'class'),
    section_id: optionalId(body, 'section_id', 'section')
  };
  const checks = [
    ['school_classes', references.admitted_class_id, 'admitted class'],
    ['academic_years', references.academic_year_id, 'academic year'],
    ['school_classes', references.class_id, 'class']
  ];
  for (const [table, id, label] of checks) {
    if (!id) continue;
    const [rows] = await pool.execute(
      `SELECT id FROM ${table} WHERE id = ? AND organization_id = ? AND institution_id = ?`,
      [id, tenant.organizationId, tenant.institutionId]
    );
    if (!rows.length) throw validationError(`Select a valid ${label} from this institution.`);
  }
  if (references.section_id) {
    if (!references.class_id) throw validationError('Select a class before selecting a section.');
    const [sections] = await pool.execute(
      `SELECT class_id FROM school_sections
       WHERE id = ? AND organization_id = ? AND institution_id = ?`,
      [references.section_id, tenant.organizationId, tenant.institutionId]
    );
    if (!sections.length || Number(sections[0].class_id) !== references.class_id) {
      throw validationError('Select a section that belongs to the selected class.');
    }
  }
  return references;
}

function parentContact(profile) {
  if (profile.guardian_name) {
    return {
      name: profile.guardian_name,
      mobile: profile.guardian_mobile_no,
      email: profile.guardian_email,
      relationship: 'Guardian'
    };
  }
  if (profile.father_name) {
    return {
      name: profile.father_name,
      mobile: profile.father_mobile_no,
      email: profile.father_email,
      relationship: 'Father'
    };
  }
  if (profile.mother_name) {
    return {
      name: profile.mother_name,
      mobile: profile.mother_mobile_no,
      email: profile.mother_email,
      relationship: 'Mother'
    };
  }
  return null;
}

function loginData(body, profile, currentStudent) {
  const studentPortal = profile.is_student_portal === 1;
  const studentPassword = String(body.student_password || '');
  if (studentPortal && (!currentStudent || !currentStudent.user_id) && studentPassword.length < 8) {
    throw validationError('Student Portal requires a password of at least 8 characters.');
  }
  if (studentPortal && studentPassword && studentPassword.length < 8) {
    throw validationError('Student Portal password must be at least 8 characters.');
  }
  return {
    studentPortal,
    studentPassword: studentPassword || null,
    studentRoleId: body.student_role_id
  };
}

async function validateRole(tenant, value, label, parentRole = false) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw validationError(`Select a role for ${label}.`);
  const [rows] = await pool.execute(
    'SELECT id, is_parent FROM roles WHERE id = ? AND organization_id = ? AND institution_id = ?',
    [id, tenant.organizationId, tenant.institutionId]
  );
  if (!rows.length) throw validationError(`Select a valid ${label} role.`);
  if (parentRole && !rows[0].is_parent) {
    throw validationError('Parent Portal requires a role marked Is Parent.');
  }
  if (!parentRole && rows[0].is_parent) {
    throw validationError(`${label} cannot use a role marked Is Parent.`);
  }
  return id;
}

async function validateExistingParent(tenant, body, currentStudent) {
  const existingId = optionalId(body, 'existing_parent_user_id', 'existing parent account');
  if (!existingId) throw validationError('Search for and select an existing parent account.');
  const [rows] = await pool.execute(
    `SELECT u.id, u.username, u.display_name, u.role_id, u.is_active, r.is_parent
     FROM users u
     JOIN roles r
       ON r.id = u.role_id AND r.organization_id = u.organization_id AND r.institution_id = u.institution_id
     WHERE u.id = ? AND u.organization_id = ? AND u.institution_id = ? AND u.user_type = 'parent'`,
    [existingId, tenant.organizationId, tenant.institutionId]
  );
  if (!rows.length || !rows[0].is_parent) {
    throw validationError('Select an existing parent account with a role marked Is Parent.');
  }
  const user = rows[0];
  if (!user.is_active && (!currentStudent || Number(currentStudent.parent_portal_user_id) !== existingId)) {
    throw validationError('The selected parent account is inactive.');
  }
  return user;
}

function displayStudentName(profile, metadataOptions) {
  const title = metadataOptions.title.find((option) => Number(option.id) === Number(profile.title_value_id));
  return [title && title.value_name, profile.first_name, profile.last_name].filter(Boolean).join(' ').slice(0, 150);
}

function splitName(value) {
  const parts = String(value || '').trim().split(/\s+/).filter(Boolean);
  const firstName = (parts.shift() || 'Parent').slice(0, 100);
  return { firstName, lastName: parts.join(' ').slice(0, 100) || null };
}

async function loadStudentFormData(tenant, student) {
  const [roles] = await pool.execute(
    'SELECT id, name, is_parent FROM roles WHERE organization_id = ? AND institution_id = ? ORDER BY name',
    [tenant.organizationId, tenant.institutionId]
  );
  const [classes] = await pool.execute(
    'SELECT id, code, name, is_active FROM school_classes WHERE organization_id = ? AND institution_id = ? ORDER BY name',
    [tenant.organizationId, tenant.institutionId]
  );
  const [sections] = await pool.execute(
    `SELECT s.id, s.class_id, s.code, s.name, s.is_active, c.name AS class_name
     FROM school_sections s
     JOIN school_classes c
       ON c.id = s.class_id AND c.organization_id = s.organization_id AND c.institution_id = s.institution_id
     WHERE s.organization_id = ? AND s.institution_id = ?
     ORDER BY c.name, s.name`,
    [tenant.organizationId, tenant.institutionId]
  );
  const [academicYears] = await pool.execute(
    'SELECT id, code, name, is_active FROM academic_years WHERE organization_id = ? AND institution_id = ? ORDER BY name DESC',
    [tenant.organizationId, tenant.institutionId]
  );
  let linkedParentUser = null;
  if (student && student.parent_portal_user_id) {
    const [parentUsers] = await pool.execute(
      `SELECT id, username, display_name, role_id, is_active
       FROM users WHERE id = ? AND organization_id = ? AND institution_id = ? AND user_type = 'parent'`,
      [student.parent_portal_user_id, tenant.organizationId, tenant.institutionId]
    );
    linkedParentUser = parentUsers[0] || null;
  }
  return {
    roles,
    classes,
    sections,
    academicYears,
    metadataOptions: await loadMetadataOptions(tenant),
    linkedParentUser
  };
}

function formatDate(value) {
  if (!value) return '';
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}

async function findStudent(tenant, studentId) {
  const [rows] = await pool.execute(
    `SELECT s.*, su.username AS student_login_id, su.role_id AS student_role_id,
            pu.username AS parent_login_id, pu.display_name AS parent_login_name,
            pu.role_id AS parent_role_id
     FROM students s
     LEFT JOIN users su
       ON su.id = s.user_id AND su.organization_id = s.organization_id AND su.institution_id = s.institution_id
     LEFT JOIN users pu
       ON pu.id = s.parent_portal_user_id AND pu.organization_id = s.organization_id AND pu.institution_id = s.institution_id
     WHERE s.id = ? AND s.organization_id = ? AND s.institution_id = ?
     LIMIT 1`,
    [studentId, tenant.organizationId, tenant.institutionId]
  );
  return rows[0] || null;
}

function studentValues(profile, metadata, references, imagePath) {
  return { ...profile, ...metadata, ...references, image_path: imagePath };
}

async function insertStudent(connection, tenant, userId, values) {
  const columns = ['organization_id', 'institution_id', 'user_id', ...studentColumns];
  const parameters = [
    tenant.organizationId, tenant.institutionId, userId,
    ...studentColumns.map((column) => values[column])
  ];
  const [result] = await connection.execute(
    `INSERT INTO students (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    parameters
  );
  return result.insertId;
}

async function updateStudent(connection, tenant, studentId, userId, values) {
  const assignments = studentColumns.map((column) => `${column} = ?`).join(', ');
  await connection.execute(
    `UPDATE students SET user_id = ?, ${assignments}
     WHERE id = ? AND organization_id = ? AND institution_id = ?`,
    [
      userId, ...studentColumns.map((column) => values[column]),
      studentId, tenant.organizationId, tenant.institutionId
    ]
  );
}

async function upsertStudentPortalUser(connection, tenant, profile, metadataOptions, login, currentStudent) {
  let userId = currentStudent ? currentStudent.user_id : null;
  if (!login.studentPortal) {
    if (userId) {
      await connection.execute(
        `UPDATE users SET is_active = 0
         WHERE id = ? AND organization_id = ? AND institution_id = ?`,
        [userId, tenant.organizationId, tenant.institutionId]
      );
    }
    return userId;
  }

  const roleId = await validateRole(tenant, login.studentRoleId, 'Student Portal');
  const displayName = displayStudentName(profile, metadataOptions);
  if (userId) {
    const fields = ['username = ?', 'user_type = \'student\'', 'role_id = ?', 'display_name = ?', 'is_active = ?'];
    const parameters = [profile.student_code, roleId, displayName, profile.is_active];
    if (login.studentPassword) {
      fields.push('password_hash = ?');
      parameters.push(await bcrypt.hash(login.studentPassword, 12));
    }
    await connection.execute(
      `UPDATE users SET ${fields.join(', ')}
       WHERE id = ? AND organization_id = ? AND institution_id = ?`,
      [...parameters, userId, tenant.organizationId, tenant.institutionId]
    );
  } else {
    const passwordHash = await bcrypt.hash(login.studentPassword, 12);
    const [result] = await connection.execute(
      `INSERT INTO users
        (username, password_hash, user_type, organization_id, institution_id, role_id, display_name, is_active)
       VALUES (?, ?, 'student', ?, ?, ?, ?, ?)`,
      [
        profile.student_code, passwordHash, tenant.organizationId, tenant.institutionId,
        roleId, displayName, profile.is_active
      ]
    );
    userId = result.insertId;
  }
  return userId;
}

async function getOrCreateParentRecord(connection, tenant, parentUser, contact) {
  const [existing] = await connection.execute(
    'SELECT id FROM parents WHERE user_id = ? AND organization_id = ? AND institution_id = ?',
    [parentUser.id, tenant.organizationId, tenant.institutionId]
  );
  if (existing.length) return existing[0].id;
  const nameParts = splitName(contact ? contact.name : parentUser.display_name);
  const mobile = contact ? contact.mobile : null;
  const [result] = await connection.execute(
    `INSERT INTO parents
      (organization_id, institution_id, user_id, first_name, last_name, mobile_no, is_active)
     VALUES (?, ?, ?, ?, ?, ?, 1)`,
    [
      tenant.organizationId, tenant.institutionId, parentUser.id,
      nameParts.firstName, nameParts.lastName, mobile || null
    ]
  );
  return result.insertId;
}

async function upsertParentPortalUser(connection, tenant, profile, login, currentStudent) {
  if (!profile.is_parent_portal) return null;
  if (login.linkExisting) return login.existingParentUser.id;
  const contact = parentContact(profile);
  if (!contact) throw validationError('Enter a guardian, father, or mother name to create a Parent Portal account.');
  const roleId = await validateRole(tenant, login.parentRoleId, 'Parent Portal', true);
  const passwordHash = await bcrypt.hash(login.parentPassword, 12);
  const [result] = await connection.execute(
    `INSERT INTO users
      (username, password_hash, user_type, organization_id, institution_id, role_id, display_name, is_active)
     VALUES (?, ?, 'parent', ?, ?, ?, ?, 1)`,
    [
      login.parentId, passwordHash, tenant.organizationId, tenant.institutionId,
      roleId, contact.name.slice(0, 150)
    ]
  );
  return result.insertId;
}

async function syncStudentParentLink(connection, tenant, studentId, parentUser, profile) {
  await connection.execute(
    `DELETE FROM student_parents
     WHERE student_id = ? AND organization_id = ? AND institution_id = ? AND relationship = 'Parent Portal'`,
    [studentId, tenant.organizationId, tenant.institutionId]
  );
  if (!parentUser) return null;
  const contact = parentContact(profile);
  const parentId = await getOrCreateParentRecord(connection, tenant, parentUser, contact);
  await connection.execute(
    `INSERT INTO student_parents (organization_id, institution_id, student_id, parent_id, relationship)
     VALUES (?, ?, ?, ?, 'Parent Portal')
     ON DUPLICATE KEY UPDATE relationship = IF(relationship IS NULL OR relationship = 'Parent Portal', VALUES(relationship), relationship)`,
    [tenant.organizationId, tenant.institutionId, studentId, parentId]
  );
  return parentUser.id;
}

router.get('/parent-users', requirePage('students'), async (req, res, next) => {
  try {
    const search = text(req.query, 'search').slice(0, 100);
    if (search.length < 2) return res.json({ users: [] });
    const [users] = await pool.execute(
      `SELECT u.id, u.username, u.display_name, u.role_id, r.name AS role_name
       FROM users u
       LEFT JOIN roles r
         ON r.id = u.role_id AND r.organization_id = u.organization_id AND r.institution_id = u.institution_id
       WHERE u.organization_id = ? AND u.institution_id = ? AND u.user_type = 'parent' AND u.is_active = 1
         AND (u.username LIKE ? OR u.display_name LIKE ?)
       ORDER BY u.display_name, u.username
       LIMIT 10`,
      [
        req.tenant.organizationId, req.tenant.institutionId,
        `%${search}%`, `%${search}%`
      ]
    );
    res.json({ users });
  } catch (error) { next(error); }
});

router.get('/', requirePage('students'), async (req, res, next) => {
  try {
    const search = text(req.query, 'search').slice(0, 100);
    const [classes, sections] = await Promise.all([
      pool.execute(
        'SELECT id, name, is_active FROM school_classes WHERE organization_id = ? AND institution_id = ? ORDER BY name',
        [req.tenant.organizationId, req.tenant.institutionId]
      ),
      pool.execute(
        'SELECT id, class_id, name, is_active FROM school_sections WHERE organization_id = ? AND institution_id = ? ORDER BY name',
        [req.tenant.organizationId, req.tenant.institutionId]
      )
    ]);
    const classOptions = classes[0];
    const sectionOptions = sections[0];
    const rawClassId = Number(req.query.class_id);
    const rawSectionId = Number(req.query.section_id);
    const classId = classOptions.some((item) => Number(item.id) === rawClassId) ? rawClassId : null;
    const sectionId = sectionOptions.some((item) => Number(item.id) === rawSectionId) ? rawSectionId : null;
    const conditions = ['s.organization_id = ?', 's.institution_id = ?'];
    const parameters = [req.tenant.organizationId, req.tenant.institutionId];
    if (search) {
      conditions.push(`(
        CONCAT_WS(' ', title.value_name, s.first_name, s.last_name) LIKE ?
        OR s.mobile_no LIKE ? OR s.email LIKE ? OR s.admission_no LIKE ? OR s.student_code LIKE ?
      )`);
      parameters.push(...Array(5).fill(`%${search}%`));
    }
    if (classId) {
      conditions.push('s.class_id = ?');
      parameters.push(classId);
    }
    if (sectionId) {
      conditions.push('s.section_id = ?');
      parameters.push(sectionId);
    }
    const joins = `
      LEFT JOIN meta_data_values title
        ON title.id = s.title_value_id AND title.organization_id = s.organization_id AND title.institution_id = s.institution_id
      LEFT JOIN school_classes c
        ON c.id = s.class_id AND c.organization_id = s.organization_id AND c.institution_id = s.institution_id
      LEFT JOIN school_sections sec
        ON sec.id = s.section_id AND sec.organization_id = s.organization_id AND sec.institution_id = s.institution_id`;
    const where = conditions.join(' AND ');
    const [[countRow]] = await pool.execute(
      `SELECT COUNT(*) AS total FROM students s ${joins} WHERE ${where}`,
      parameters
    );
    const totalRecords = Number(countRow.total);
    const totalPages = Math.max(1, Math.ceil(totalRecords / PAGE_SIZE));
    const requestedPage = Number(req.query.page);
    const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
    const currentPage = Math.min(page, totalPages);
    const [rows] = await pool.execute(
      `SELECT s.id, s.student_code, s.first_name, s.last_name, s.admission_no, s.mobile_no,
              s.image_path, s.is_active, title.value_name AS title, c.name AS class_name,
              sec.name AS section_name
       FROM students s ${joins}
       WHERE ${where}
       ORDER BY s.first_name, s.last_name, s.student_code
       LIMIT ? OFFSET ?`,
      [...parameters, PAGE_SIZE, (currentPage - 1) * PAGE_SIZE]
    );
    res.render('students/index', {
      title: 'Students',
      rows,
      search,
      classOptions,
      sectionOptions,
      classId,
      sectionId,
      currentPage,
      totalPages,
      totalRecords,
      pageSize: PAGE_SIZE,
      basePath: BASE_PATH
    });
  } catch (error) { next(error); }
});

router.get('/new', requirePage('students'), async (req, res, next) => {
  try {
    const formData = await loadStudentFormData(req.tenant, null);
    res.render('students/form', {
      title: 'Add Student',
      student: null,
      ...formData,
      basePath: BASE_PATH
    });
  } catch (error) { next(error); }
});

router.get('/:id/image', requirePage('students'), async (req, res, next) => {
  try {
    const student = await findStudent(req.tenant, req.params.id);
    if (!student || !student.image_path || path.basename(student.image_path) !== student.image_path) {
      return res.status(404).render('error', { title: 'Image not found', message: 'The requested student image could not be found.' });
    }
    res.set('Cache-Control', 'private, no-store');
    res.sendFile(path.join(uploadDirectory, student.image_path), (error) => {
      if (error && !res.headersSent) next(error);
    });
  } catch (error) { next(error); }
});

router.post('/', requirePage('students'), uploadImage, async (req, res, next) => {
  let connection;
  let transactionStarted = false;
  try {
    const profile = studentProfileFromRequest(req.body);
    const metadata = await validateMetadataSelections(req.tenant, req.body, null);
    const references = await validateAcademicReferences(req.tenant, req.body);
    const login = loginData(req.body, profile, null);
    if (login.studentPortal) login.studentRoleId = await validateRole(req.tenant, login.studentRoleId, 'Student Portal');
    const existingParent = profile.is_parent_portal && req.body.link_existing_id === 'on'
      ? await validateExistingParent(req.tenant, req.body, null)
      : null;
    login.linkExisting = Boolean(existingParent);
    login.existingParentUser = existingParent;
    login.parentId = null;
    login.parentPassword = null;
    login.parentRoleId = null;
    if (profile.is_parent_portal && !login.linkExisting) {
      login.parentId = limitedText(req.body, 'parent_login_id', 80, 'Parent ID');
      login.parentPassword = String(req.body.parent_password || '');
      if (!login.parentId || login.parentPassword.length < 8) {
        throw validationError('Parent Portal requires a Parent ID and password of at least 8 characters.');
      }
      login.parentRoleId = await validateRole(req.tenant, req.body.parent_role_id, 'Parent Portal', true);
      if (!parentContact(profile)) throw validationError('Enter a guardian, father, or mother name to create a Parent Portal account.');
    }
    const values = studentValues(
      profile, metadata, references, req.file ? req.file.filename : null
    );
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;
    const metadataOptions = await loadMetadataOptions(req.tenant);
    const studentUserId = await upsertStudentPortalUser(connection, req.tenant, profile, metadataOptions, login, null);
    const parentUserId = await upsertParentPortalUser(connection, req.tenant, profile, login, null);
    values.parent_portal_user_id = parentUserId;
    const studentId = await insertStudent(connection, req.tenant, studentUserId, values);
    if (parentUserId) {
      await syncStudentParentLink(
        connection, req.tenant, studentId,
        { id: parentUserId, display_name: login.linkExisting ? login.existingParentUser.display_name : parentContact(profile).name },
        profile
      );
    }
    await connection.commit();
    transactionStarted = false;
    req.flash('success', 'Student added.');
    res.redirect(`${BASE_PATH}/${studentId}/edit`);
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    await removeUploadedFile(req.file);
    if (error.isValidationError) return redirectError(req, res, error.message, `${BASE_PATH}/new`);
    if (error.code === 'PERSONAL_DATA_ENCRYPTION_KEY_INVALID') {
      return redirectError(req, res, 'Configure PERSONAL_DATA_ENCRYPTION_KEY before saving the Aadhaar number.', `${BASE_PATH}/new`);
    }
    if (error.code === 'ER_DUP_ENTRY') {
      return redirectError(req, res, 'Student ID, registration number, or login ID is already in use.', `${BASE_PATH}/new`);
    }
    next(error);
  } finally {
    if (connection) connection.release();
  }
});

router.get('/:id/edit', requirePage('students'), async (req, res, next) => {
  try {
    const student = await findStudent(req.tenant, req.params.id);
    if (!student) return res.status(404).render('error', { title: 'Student not found', message: 'The requested student could not be found.' });
    for (const field of ['date_of_birth', 'date_of_enrol']) student[field] = formatDate(student[field]);
    student.aadhaar = decryptField(student.aadhaar_ciphertext);
    const formData = await loadStudentFormData(req.tenant, student);
    res.render('students/form', {
      title: 'Edit Student',
      student,
      ...formData,
      basePath: BASE_PATH
    });
  } catch (error) { next(error); }
});

router.post('/:id', requirePage('students'), uploadImage, async (req, res, next) => {
  let connection;
  let transactionStarted = false;
  try {
    const currentStudent = await findStudent(req.tenant, req.params.id);
    if (!currentStudent) {
      await removeUploadedFile(req.file);
      return res.status(404).render('error', { title: 'Student not found', message: 'The requested student could not be found.' });
    }
    const profile = studentProfileFromRequest(req.body);
    const metadata = await validateMetadataSelections(req.tenant, req.body, currentStudent);
    const references = await validateAcademicReferences(req.tenant, req.body);
    const login = loginData(req.body, profile, currentStudent);
    if (login.studentPortal) login.studentRoleId = await validateRole(req.tenant, login.studentRoleId, 'Student Portal');
    const existingParent = profile.is_parent_portal && req.body.link_existing_id === 'on'
      ? await validateExistingParent(req.tenant, req.body, currentStudent)
      : null;
    login.linkExisting = Boolean(existingParent);
    login.existingParentUser = existingParent;
    login.parentId = null;
    login.parentPassword = null;
    login.parentRoleId = null;
    if (profile.is_parent_portal && !login.linkExisting) {
      login.parentId = limitedText(req.body, 'parent_login_id', 80, 'Parent ID');
      login.parentPassword = String(req.body.parent_password || '');
      if (!login.parentId || login.parentPassword.length < 8) {
        throw validationError('Parent Portal requires a Parent ID and password of at least 8 characters.');
      }
      login.parentRoleId = await validateRole(req.tenant, req.body.parent_role_id, 'Parent Portal', true);
      if (!parentContact(profile)) throw validationError('Enter a guardian, father, or mother name to create a Parent Portal account.');
    }
    const values = studentValues(
      profile, metadata, references,
      req.file ? req.file.filename : currentStudent.image_path
    );
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;
    const metadataOptions = await loadMetadataOptions(req.tenant);
    const studentUserId = await upsertStudentPortalUser(connection, req.tenant, profile, metadataOptions, login, currentStudent);
    const parentUserId = await upsertParentPortalUser(connection, req.tenant, profile, login, currentStudent);
    values.parent_portal_user_id = parentUserId;
    await updateStudent(connection, req.tenant, req.params.id, studentUserId, values);
    if (parentUserId) {
      const parentDisplayName = login.linkExisting
        ? login.existingParentUser.display_name
        : parentContact(profile).name;
      await syncStudentParentLink(
        connection, req.tenant, req.params.id,
        { id: parentUserId, display_name: parentDisplayName },
        profile
      );
    } else {
      await connection.execute(
        `DELETE FROM student_parents
         WHERE student_id = ? AND organization_id = ? AND institution_id = ? AND relationship = 'Parent Portal'`,
        [req.params.id, req.tenant.organizationId, req.tenant.institutionId]
      );
    }
    await connection.commit();
    transactionStarted = false;
    if (req.file && currentStudent.image_path !== values.image_path) await removeOldImage(currentStudent.image_path);
    req.flash('success', 'Student details updated.');
    res.redirect(`${BASE_PATH}/${req.params.id}/edit`);
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    await removeUploadedFile(req.file);
    if (error.isValidationError) return redirectError(req, res, error.message, `${BASE_PATH}/${req.params.id}/edit`);
    if (error.code === 'PERSONAL_DATA_ENCRYPTION_KEY_INVALID') {
      return redirectError(req, res, 'Configure PERSONAL_DATA_ENCRYPTION_KEY before saving the Aadhaar number.', `${BASE_PATH}/${req.params.id}/edit`);
    }
    if (error.code === 'ER_DUP_ENTRY') {
      return redirectError(req, res, 'Student ID, registration number, or login ID is already in use.', `${BASE_PATH}/${req.params.id}/edit`);
    }
    next(error);
  } finally {
    if (connection) connection.release();
  }
});

module.exports = router;
