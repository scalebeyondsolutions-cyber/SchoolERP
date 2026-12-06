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
const BASE_PATH = '/admin/pages/teachers';
const uploadDirectory = storagePaths.staffImages;
const metadataFields = [
  ['title_value_id', 'title'],
  ['gender_value_id', 'gender'],
  ['religion_value_id', 'religion'],
  ['category_value_id', 'category'],
  ['marital_status_value_id', 'marital_status'],
  ['blood_group_value_id', 'blood_group'],
  ['employee_category_value_id', 'employee_category'],
  ['department_value_id', 'department'],
  ['designation_value_id', 'designation'],
  ['employment_status_value_id', 'employment_status'],
  ['mode_of_employment_value_id', 'mode_of_employment']
];
const metadataCodes = metadataFields.map(([, code]) => code);
const sensitiveFields = [
  ['aadhaar', 'aadhaar_ciphertext'],
  ['pan_code', 'pan_code_ciphertext'],
  ['bank_name', 'bank_name_ciphertext'],
  ['bank_account', 'bank_account_ciphertext'],
  ['ifsc_code', 'ifsc_code_ciphertext']
];
const profileColumns = [
  'employee_no', 'first_name', 'last_name', 'title_value_id', 'gender_value_id',
  'date_of_birth', 'religion_value_id', 'category_value_id', 'marital_status_value_id',
  'mobile_no', 'email', 'blood_group_value_id', 'employee_category_value_id', 'joining_date',
  'department_value_id', 'designation_value_id', 'employment_status_value_id',
  'mode_of_employment_value_id', 'reporting_to_id', 'aadhaar_ciphertext', 'pan_code_ciphertext',
  'bank_name_ciphertext', 'bank_account_ciphertext', 'ifsc_code_ciphertext', 'relieving_date',
  'termination_reason', 'is_reporting_person', 'is_login_access', 'image_path', 'is_active'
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
      return callback(new Error('Staff image must be a PNG, JPEG, or WebP image.'));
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

function requestedPage(req) {
  const parsed = Number(req.query.page);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 1;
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

function validationError(message) {
  const error = new Error(message);
  error.isValidationError = true;
  return error;
}

function redirectError(req, res, message, target) {
  req.flash('error', message);
  return res.redirect(target);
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
    if (error.code !== 'ENOENT') console.error('Unable to remove uploaded staff image:', error.message);
  }
}

async function removeOldStaffImage(imagePath) {
  if (!imagePath || path.basename(imagePath) !== imagePath) return;
  const filename = imagePath;
  await removeUploadedFile({ path: path.join(uploadDirectory, filename) });
}

async function loadMetadataOptions(tenant) {
  const placeholders = metadataCodes.map(() => '?').join(', ');
  const [rows] = await pool.execute(
    `SELECT m.code, v.id, v.code AS value_code, v.value_name, v.is_active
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

async function validateMetadataSelections(tenant, body, currentStaff) {
  const selectedIds = [];
  const values = {};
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

  if (!selectedIds.length) return { values, labels: {} };
  const placeholders = [...new Set(selectedIds)].map(() => '?').join(', ');
  const [rows] = await pool.execute(
    `SELECT v.id, v.value_name, v.is_active, m.code
     FROM meta_data_values v
     JOIN meta_data m
       ON m.id = v.meta_data_id AND m.organization_id = v.organization_id
       AND m.institution_id = v.institution_id
     WHERE v.organization_id = ? AND v.institution_id = ? AND v.id IN (${placeholders})`,
    [tenant.organizationId, tenant.institutionId, ...new Set(selectedIds)]
  );
  const rowById = new Map(rows.map((row) => [Number(row.id), row]));
  const labels = {};
  for (const [field, expectedCode] of metadataFields) {
    const id = values[field];
    if (!id) continue;
    const row = rowById.get(id);
    if (!row || row.code !== expectedCode) throw validationError('Select valid meta data values.');
    if (!row.is_active && (!currentStaff || Number(currentStaff[field]) !== id)) {
      throw validationError('Inactive meta data values cannot be assigned to a staff member.');
    }
    labels[field] = row.value_name;
  }
  return { values, labels };
}

function profileFromRequest(body) {
  const employeeNo = limitedText(body, 'employee_no', 40, 'Employee number');
  const firstName = limitedText(body, 'first_name', 100, 'First name');
  const lastName = limitedText(body, 'last_name', 100, 'Last name');
  const mobileNo = limitedText(body, 'mobile_no', 30, 'Mobile number');
  const email = limitedText(body, 'email', 190, 'Email');
  const terminationReason = limitedText(body, 'termination_reason', 2000, 'Termination reason');
  if (!employeeNo || !firstName) throw validationError('Staff number and first name are required.');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw validationError('Enter a valid email address.');

  return {
    employee_no: employeeNo,
    first_name: firstName,
    last_name: lastName || null,
    date_of_birth: optionalDate(body, 'date_of_birth', 'Date of birth'),
    mobile_no: mobileNo || null,
    email: email || null,
    joining_date: optionalDate(body, 'joining_date', 'Joining date'),
    relieving_date: optionalDate(body, 'relieving_date', 'Relieving date'),
    reporting_to_id: null,
    termination_reason: terminationReason || null,
    is_reporting_person: body.is_reporting_person === 'on' ? 1 : 0,
    is_login_access: body.is_login_access === 'on' ? 1 : 0,
    is_active: body.is_active === 'on' ? 1 : 0
  };
}

async function validatedReportingTo(tenant, value, currentStaff) {
  const raw = text({ reporting_to_id: value }, 'reporting_to_id');
  if (!raw) return null;
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id < 1 || (currentStaff && id === Number(currentStaff.id))) {
    throw validationError('Select a valid reporting person.');
  }
  const isCurrentSelection = currentStaff && id === Number(currentStaff.reporting_to_id);
  const [rows] = await pool.execute(
    `SELECT id FROM staff
     WHERE id = ? AND organization_id = ? AND institution_id = ?
       ${isCurrentSelection ? '' : 'AND is_reporting_person = 1 AND is_active = 1'}`,
    [id, tenant.organizationId, tenant.institutionId]
  );
  if (!rows.length) throw validationError('Select an active reporting person from this institution.');
  return id;
}

async function validateRole(tenant, roleId) {
  const id = Number(roleId);
  if (!Number.isSafeInteger(id) || id < 1) throw validationError('Select a role for staff login access.');
  const [rows] = await pool.execute(
    'SELECT id, is_parent FROM roles WHERE id = ? AND organization_id = ? AND institution_id = ?',
    [id, tenant.organizationId, tenant.institutionId]
  );
  if (!rows.length) throw validationError('Select a valid role for staff login access.');
  if (rows[0].is_parent) throw validationError('Staff login access cannot use a role marked Is Parent.');
  return id;
}

function loginDetails(body, isNew, hasAccount) {
  const enabled = body.is_login_access === 'on';
  const username = limitedText(body, 'login_id', 80, 'Login ID');
  const password = String(body.password || '');
  if (!enabled) return { enabled: false, username: null, password: null, roleId: null };
  if (!username) throw validationError('Login ID is required when login access is enabled.');
  if ((isNew || !hasAccount) && password.length < 8) {
    throw validationError('A password of at least 8 characters is required for a new staff login.');
  }
  if (password && password.length < 8) throw validationError('Password must be at least 8 characters.');
  return { enabled: true, username, password: password || null, roleId: body.role_id };
}

function encryptedProfileFields(body) {
  const maximumLengths = { aadhaar: 40, pan_code: 40, bank_name: 150, bank_account: 60, ifsc_code: 30 };
  return Object.fromEntries(sensitiveFields.map(([input, column]) => [
    column,
    encryptField(limitedText(body, input, maximumLengths[input], input.replace(/_/g, ' ')))
  ]));
}

function displayName(profile, labels) {
  return [labels.title_value_id, profile.first_name, profile.last_name].filter(Boolean).join(' ').slice(0, 150);
}

function staffFormPath(staffId) {
  return staffId ? `${BASE_PATH}/${staffId}/edit` : `${BASE_PATH}/new`;
}

async function loadStaffFormData(tenant, staff) {
  const [roles] = await pool.execute(
    'SELECT id, name, is_parent FROM roles WHERE organization_id = ? AND institution_id = ? ORDER BY name',
    [tenant.organizationId, tenant.institutionId]
  );
  const reportsToParams = [tenant.organizationId, tenant.institutionId];
  let reportingFilter = 'is_reporting_person = 1 AND is_active = 1';
  let excludeSelf = '';
  if (staff && staff.reporting_to_id) {
    reportingFilter = `((${reportingFilter}) OR id = ?)`;
    reportsToParams.push(staff.reporting_to_id);
  }
  if (staff) {
    excludeSelf = ' AND id <> ?';
    reportsToParams.push(staff.id);
  }
  const [reportingPeople] = await pool.execute(
    `SELECT id, employee_no, first_name, last_name FROM staff
     WHERE organization_id = ? AND institution_id = ? AND ${reportingFilter}${excludeSelf}
     ORDER BY first_name, last_name`,
    reportsToParams
  );
  const metadataOptions = await loadMetadataOptions(tenant);
  return { roles, reportingPeople, metadataOptions };
}

function formatDate(value) {
  if (!value) return '';
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}

async function findStaff(tenant, staffId) {
  const [rows] = await pool.execute(
    `SELECT s.*, u.username AS login_id, u.role_id
     FROM staff s
     LEFT JOIN users u
       ON u.id = s.user_id AND u.organization_id = s.organization_id
       AND u.institution_id = s.institution_id
     WHERE s.id = ? AND s.organization_id = ? AND s.institution_id = ?
     LIMIT 1`,
    [staffId, tenant.organizationId, tenant.institutionId]
  );
  return rows[0] || null;
}

function staffProfileValues(profile, metadata, encrypted, imagePath) {
  return {
    ...profile,
    ...metadata.values,
    ...encrypted,
    image_path: imagePath
  };
}

async function insertStaff(connection, tenant, userId, values) {
  const columns = ['organization_id', 'institution_id', 'user_id', ...profileColumns];
  const parameters = [
    tenant.organizationId, tenant.institutionId, userId,
    ...profileColumns.map((column) => values[column])
  ];
  const placeholders = columns.map(() => '?').join(', ');
  const [result] = await connection.execute(
    `INSERT INTO staff (${columns.join(', ')}) VALUES (${placeholders})`,
    parameters
  );
  return result.insertId;
}

async function updateStaff(connection, tenant, staffId, userId, values) {
  const assignments = profileColumns.map((column) => `${column} = ?`).join(', ');
  await connection.execute(
    `UPDATE staff SET user_id = ?, ${assignments}
     WHERE id = ? AND organization_id = ? AND institution_id = ?`,
    [
      userId, ...profileColumns.map((column) => values[column]),
      staffId, tenant.organizationId, tenant.institutionId
    ]
  );
}

router.get('/', requirePage('teachers'), async (req, res, next) => {
  try {
    const search = text(req.query, 'search').slice(0, 100);
    const metadataOptions = await loadMetadataOptions(req.tenant);
    const departmentOptions = metadataOptions.department.filter((item) => item.is_active);
    const designationOptions = metadataOptions.designation.filter((item) => item.is_active);
    const rawDepartment = Number(req.query.department);
    const rawDesignation = Number(req.query.designation);
    const departmentId = departmentOptions.some((item) => Number(item.id) === rawDepartment) ? rawDepartment : null;
    const designationId = designationOptions.some((item) => Number(item.id) === rawDesignation) ? rawDesignation : null;
    const conditions = ['s.organization_id = ?', 's.institution_id = ?'];
    const parameters = [req.tenant.organizationId, req.tenant.institutionId];
    if (search) {
      conditions.push(`(
        CONCAT_WS(' ', t.value_name, s.first_name, s.last_name) LIKE ?
        OR s.employee_no LIKE ? OR s.mobile_no LIKE ?
      )`);
      parameters.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (departmentId) {
      conditions.push('s.department_value_id = ?');
      parameters.push(departmentId);
    }
    if (designationId) {
      conditions.push('s.designation_value_id = ?');
      parameters.push(designationId);
    }
    const joins = `
      LEFT JOIN meta_data_values t
        ON t.id = s.title_value_id AND t.organization_id = s.organization_id AND t.institution_id = s.institution_id
      LEFT JOIN meta_data_values d
        ON d.id = s.designation_value_id AND d.organization_id = s.organization_id AND d.institution_id = s.institution_id
      LEFT JOIN meta_data_values dep
        ON dep.id = s.department_value_id AND dep.organization_id = s.organization_id AND dep.institution_id = s.institution_id`;
    const where = conditions.join(' AND ');
    const [[countRow]] = await pool.execute(
      `SELECT COUNT(*) AS total FROM staff s ${joins} WHERE ${where}`,
      parameters
    );
    const totalRecords = Number(countRow.total);
    const totalPages = Math.max(1, Math.ceil(totalRecords / PAGE_SIZE));
    const currentPage = Math.min(requestedPage(req), totalPages);
    const [rows] = await pool.execute(
      `SELECT s.id, s.employee_no, s.first_name, s.last_name, s.image_path, s.is_active,
              s.mobile_no, t.value_name AS title, d.value_name AS designation, dep.value_name AS department
       FROM staff s ${joins}
       WHERE ${where}
       ORDER BY s.first_name, s.last_name, s.employee_no
       LIMIT ? OFFSET ?`,
      [...parameters, PAGE_SIZE, (currentPage - 1) * PAGE_SIZE]
    );
    res.render('staff/index', {
      title: 'Teachers',
      rows,
      search,
      departmentOptions,
      designationOptions,
      departmentId,
      designationId,
      currentPage,
      totalPages,
      totalRecords,
      pageSize: PAGE_SIZE,
      basePath: BASE_PATH
    });
  } catch (error) { next(error); }
});

router.get('/new', requirePage('teachers'), async (req, res, next) => {
  try {
    const formData = await loadStaffFormData(req.tenant, null);
    res.render('staff/form', {
      title: 'Add Staff',
      staff: null,
      experiences: [],
      education: [],
      ...formData,
      basePath: BASE_PATH
    });
  } catch (error) { next(error); }
});

router.get('/:id/image', requirePage('teachers'), async (req, res, next) => {
  try {
    const staff = await findStaff(req.tenant, req.params.id);
    if (!staff || !staff.image_path || path.basename(staff.image_path) !== staff.image_path) {
      return res.status(404).render('error', { title: 'Image not found', message: 'The requested staff image could not be found.' });
    }
    res.set('Cache-Control', 'private, no-store');
    res.sendFile(path.join(uploadDirectory, path.basename(staff.image_path)), (error) => {
      if (error && !res.headersSent) next(error);
    });
  } catch (error) { next(error); }
});

router.post('/', requirePage('teachers'), uploadImage, async (req, res, next) => {
  let connection;
  let transactionStarted = false;
  try {
    const profile = profileFromRequest(req.body);
    const metadata = await validateMetadataSelections(req.tenant, req.body, null);
    profile.reporting_to_id = await validatedReportingTo(req.tenant, req.body.reporting_to_id);
    const login = loginDetails(req.body, true, false);
    if (login.enabled) login.roleId = await validateRole(req.tenant, login.roleId);
    const encrypted = encryptedProfileFields(req.body);
    const values = staffProfileValues(profile, metadata, encrypted, req.file ? req.file.filename : null);
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;
    let userId = null;
    if (login.enabled) {
      const passwordHash = await bcrypt.hash(login.password, 12);
      const [userResult] = await connection.execute(
        `INSERT INTO users
          (username, password_hash, user_type, organization_id, institution_id, role_id, display_name, is_active)
         VALUES (?, ?, 'staff', ?, ?, ?, ?, ?)`,
        [
          login.username, passwordHash, req.tenant.organizationId, req.tenant.institutionId,
          login.roleId, displayName(profile, metadata.labels), profile.is_active
        ]
      );
      userId = userResult.insertId;
    }
    const staffId = await insertStaff(connection, req.tenant, userId, values);
    await connection.commit();
    transactionStarted = false;
    req.flash('success', 'Staff member added.');
    res.redirect(`${BASE_PATH}/${staffId}/edit`);
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    await removeUploadedFile(req.file);
    if (error.isValidationError) return redirectError(req, res, error.message, `${BASE_PATH}/new`);
    if (error.code === 'PERSONAL_DATA_ENCRYPTION_KEY_INVALID') {
      return redirectError(req, res, 'Configure PERSONAL_DATA_ENCRYPTION_KEY before saving Aadhaar, PAN, or bank details.', `${BASE_PATH}/new`);
    }
    if (error.code === 'ER_DUP_ENTRY') {
      return redirectError(req, res, 'Staff number or login ID is already in use.', `${BASE_PATH}/new`);
    }
    next(error);
  } finally {
    if (connection) connection.release();
  }
});

router.get('/:id/edit', requirePage('teachers'), async (req, res, next) => {
  try {
    const staff = await findStaff(req.tenant, req.params.id);
    if (!staff) return res.status(404).render('error', { title: 'Staff not found', message: 'The requested staff member could not be found.' });
    for (const field of ['date_of_birth', 'joining_date', 'relieving_date']) staff[field] = formatDate(staff[field]);
    for (const [input, column] of sensitiveFields) staff[input] = decryptField(staff[column]);
    const [experiences] = await pool.execute(
      `SELECT id, DATE_FORMAT(from_date, '%Y-%m-%d') AS from_date,
              DATE_FORMAT(to_date, '%Y-%m-%d') AS to_date,
              worked_institution, total_experience_year, designation
       FROM staff_experiences
       WHERE staff_id = ? AND organization_id = ? AND institution_id = ?
       ORDER BY from_date DESC, id DESC`,
      [staff.id, req.tenant.organizationId, req.tenant.institutionId]
    );
    const [education] = await pool.execute(
      `SELECT id, course_degree, year_of_completion, percentage, studied_institution
       FROM staff_education
       WHERE staff_id = ? AND organization_id = ? AND institution_id = ?
       ORDER BY year_of_completion DESC, id DESC`,
      [staff.id, req.tenant.organizationId, req.tenant.institutionId]
    );
    const formData = await loadStaffFormData(req.tenant, staff);
    res.render('staff/form', {
      title: 'Edit Staff',
      staff,
      experiences,
      education,
      ...formData,
      basePath: BASE_PATH
    });
  } catch (error) { next(error); }
});

router.post('/:id', requirePage('teachers'), uploadImage, async (req, res, next) => {
  let connection;
  let transactionStarted = false;
  try {
    const currentStaff = await findStaff(req.tenant, req.params.id);
    if (!currentStaff) {
      await removeUploadedFile(req.file);
      return res.status(404).render('error', { title: 'Staff not found', message: 'The requested staff member could not be found.' });
    }
    const profile = profileFromRequest(req.body);
    const metadata = await validateMetadataSelections(req.tenant, req.body, currentStaff);
    profile.reporting_to_id = await validatedReportingTo(req.tenant, req.body.reporting_to_id, currentStaff);
    const login = loginDetails(req.body, false, Boolean(currentStaff.user_id));
    if (login.enabled) login.roleId = await validateRole(req.tenant, login.roleId);
    const encrypted = encryptedProfileFields(req.body);
    const imagePath = req.file ? req.file.filename : currentStaff.image_path;
    const values = staffProfileValues(profile, metadata, encrypted, imagePath);
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;
    let userId = currentStaff.user_id;
    if (login.enabled) {
      const name = displayName(profile, metadata.labels);
      if (userId) {
        const userAssignments = ['username = ?', 'role_id = ?', 'display_name = ?', 'is_active = ?'];
        const userParameters = [login.username, login.roleId, name, profile.is_active];
        if (login.password) {
          userAssignments.push('password_hash = ?');
          userParameters.push(await bcrypt.hash(login.password, 12));
        }
        await connection.execute(
          `UPDATE users SET ${userAssignments.join(', ')}
           WHERE id = ? AND organization_id = ? AND institution_id = ?`,
          [...userParameters, userId, req.tenant.organizationId, req.tenant.institutionId]
        );
      } else {
        const passwordHash = await bcrypt.hash(login.password, 12);
        const [userResult] = await connection.execute(
          `INSERT INTO users
            (username, password_hash, user_type, organization_id, institution_id, role_id, display_name, is_active)
           VALUES (?, ?, 'staff', ?, ?, ?, ?, ?)`,
          [
            login.username, passwordHash, req.tenant.organizationId, req.tenant.institutionId,
            login.roleId, name, profile.is_active
          ]
        );
        userId = userResult.insertId;
      }
    } else if (userId) {
      await connection.execute(
        `UPDATE users SET display_name = ?, is_active = 0
         WHERE id = ? AND organization_id = ? AND institution_id = ?`,
        [displayName(profile, metadata.labels), userId, req.tenant.organizationId, req.tenant.institutionId]
      );
    }
    await updateStaff(connection, req.tenant, req.params.id, userId, values);
    await connection.commit();
    transactionStarted = false;
    if (req.file && currentStaff.image_path !== imagePath) await removeOldStaffImage(currentStaff.image_path);
    req.flash('success', 'Staff details updated.');
    res.redirect(`${BASE_PATH}/${req.params.id}/edit`);
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    await removeUploadedFile(req.file);
    if (error.isValidationError) return redirectError(req, res, error.message, staffFormPath(req.params.id));
    if (error.code === 'PERSONAL_DATA_ENCRYPTION_KEY_INVALID') {
      return redirectError(req, res, 'Configure PERSONAL_DATA_ENCRYPTION_KEY before saving Aadhaar, PAN, or bank details.', staffFormPath(req.params.id));
    }
    if (error.code === 'ER_DUP_ENTRY') {
      return redirectError(req, res, 'Staff number or login ID is already in use.', staffFormPath(req.params.id));
    }
    next(error);
  } finally {
    if (connection) connection.release();
  }
});

function experienceFromRequest(body) {
  const fromDate = optionalDate(body, 'from_date', 'From date');
  const toDate = optionalDate(body, 'to_date', 'To date');
  const workedInstitution = limitedText(body, 'worked_institution', 150, 'Worked institution');
  const designation = limitedText(body, 'designation', 100, 'Designation');
  const yearsText = text(body, 'total_experience_year');
  const years = Number(yearsText);
  if (!fromDate || !workedInstitution || !designation || !/^\d{1,3}(\.\d{1,2})?$/.test(yearsText) || years > 999.99) {
    throw validationError('Enter a valid experience period, institution, experience in years, and designation.');
  }
  if (toDate && toDate < fromDate) throw validationError('To date cannot be before from date.');
  return { fromDate, toDate, workedInstitution, totalYears: years, designation };
}

function educationFromRequest(body) {
  const courseDegree = limitedText(body, 'course_degree', 150, 'Course or degree');
  const yearText = text(body, 'year_of_completion');
  const year = Number(yearText);
  const percentageText = text(body, 'percentage');
  const percentage = percentageText ? Number(percentageText) : null;
  const studiedInstitution = limitedText(body, 'studied_institution', 150, 'Studied institution');
  if (!courseDegree || !/^\d{4}$/.test(yearText) || year < 1900 || year > new Date().getFullYear() + 10 || !studiedInstitution) {
    throw validationError('Enter a valid course or degree, completion year, and institution.');
  }
  if (percentageText && (!/^\d{1,3}(\.\d{1,2})?$/.test(percentageText) || percentage < 0 || percentage > 100)) {
    throw validationError('Percentage must be between 0 and 100.');
  }
  return { courseDegree, year, percentage, studiedInstitution };
}

async function staffExists(tenant, staffId) {
  const [rows] = await pool.execute(
    'SELECT id FROM staff WHERE id = ? AND organization_id = ? AND institution_id = ?',
    [staffId, tenant.organizationId, tenant.institutionId]
  );
  return rows.length > 0;
}

router.post('/:id/experiences', requirePage('teachers'), async (req, res, next) => {
  const returnPath = `${BASE_PATH}/${req.params.id}/edit#experience`;
  try {
    if (!await staffExists(req.tenant, req.params.id)) {
      return res.status(404).render('error', { title: 'Staff not found', message: 'The requested staff member could not be found.' });
    }
    const experience = experienceFromRequest(req.body);
    await pool.execute(
      `INSERT INTO staff_experiences
        (organization_id, institution_id, staff_id, from_date, to_date, worked_institution, total_experience_year, designation)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.tenant.organizationId, req.tenant.institutionId, req.params.id,
        experience.fromDate, experience.toDate, experience.workedInstitution,
        experience.totalYears, experience.designation
      ]
    );
    req.flash('success', 'Experience added.');
    res.redirect(returnPath);
  } catch (error) {
    if (error.isValidationError) return redirectError(req, res, error.message, returnPath);
    next(error);
  }
});

router.post('/:id/experiences/:experienceId', requirePage('teachers'), async (req, res, next) => {
  const returnPath = `${BASE_PATH}/${req.params.id}/edit#experience`;
  try {
    const experience = experienceFromRequest(req.body);
    const [result] = await pool.execute(
      `UPDATE staff_experiences
       SET from_date = ?, to_date = ?, worked_institution = ?, total_experience_year = ?, designation = ?
       WHERE id = ? AND staff_id = ? AND organization_id = ? AND institution_id = ?`,
      [
        experience.fromDate, experience.toDate, experience.workedInstitution,
        experience.totalYears, experience.designation, req.params.experienceId,
        req.params.id, req.tenant.organizationId, req.tenant.institutionId
      ]
    );
    if (!result.affectedRows) return res.status(404).render('error', { title: 'Experience not found', message: 'The requested experience record could not be found.' });
    req.flash('success', 'Experience updated.');
    res.redirect(returnPath);
  } catch (error) {
    if (error.isValidationError) return redirectError(req, res, error.message, returnPath);
    next(error);
  }
});

router.post('/:id/education', requirePage('teachers'), async (req, res, next) => {
  const returnPath = `${BASE_PATH}/${req.params.id}/edit#education`;
  try {
    if (!await staffExists(req.tenant, req.params.id)) {
      return res.status(404).render('error', { title: 'Staff not found', message: 'The requested staff member could not be found.' });
    }
    const education = educationFromRequest(req.body);
    await pool.execute(
      `INSERT INTO staff_education
        (organization_id, institution_id, staff_id, course_degree, year_of_completion, percentage, studied_institution)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        req.tenant.organizationId, req.tenant.institutionId, req.params.id,
        education.courseDegree, education.year, education.percentage, education.studiedInstitution
      ]
    );
    req.flash('success', 'Education added.');
    res.redirect(returnPath);
  } catch (error) {
    if (error.isValidationError) return redirectError(req, res, error.message, returnPath);
    next(error);
  }
});

router.post('/:id/education/:educationId', requirePage('teachers'), async (req, res, next) => {
  const returnPath = `${BASE_PATH}/${req.params.id}/edit#education`;
  try {
    const education = educationFromRequest(req.body);
    const [result] = await pool.execute(
      `UPDATE staff_education
       SET course_degree = ?, year_of_completion = ?, percentage = ?, studied_institution = ?
       WHERE id = ? AND staff_id = ? AND organization_id = ? AND institution_id = ?`,
      [
        education.courseDegree, education.year, education.percentage,
        education.studiedInstitution, req.params.educationId, req.params.id,
        req.tenant.organizationId, req.tenant.institutionId
      ]
    );
    if (!result.affectedRows) return res.status(404).render('error', { title: 'Education not found', message: 'The requested education record could not be found.' });
    req.flash('success', 'Education updated.');
    res.redirect(returnPath);
  } catch (error) {
    if (error.isValidationError) return redirectError(req, res, error.message, returnPath);
    next(error);
  }
});

module.exports = router;
