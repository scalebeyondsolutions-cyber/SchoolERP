const express = require('express');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const storagePaths = require('../storage-paths');
const pool = require('../db');
const { DEFAULT_META_DATA } = require('../db/catalog');
const { requireMaster, requireTenant, requirePage, requirePageFromParam } = require('../middleware/auth');
const schoolDataRoutes = require('./school-data');

const router = express.Router();
const uploadDir = storagePaths.uploads;
fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, callback) => {
      const extension = path.extname(file.originalname).toLowerCase();
      callback(null, `${Date.now()}-${require('crypto').randomBytes(8).toString('hex')}${extension}`);
    }
  }),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype)) {
      return callback(new Error('Logo must be a PNG, JPEG, or WebP image.'));
    }
    callback(null, true);
  }
});

const organizationFields = [
  ['code', 'Code'], ['name', 'Name'], ['description', 'Description', 'textarea'],
  ['address_line_1', 'Address Line 1'], ['address_line_2', 'Address Line 2'],
  ['location', 'Location'], ['country', 'Country'], ['state', 'State'], ['district', 'District'],
  ['pincode', 'PinCode'], ['mobile_no', 'Mobile No'], ['email', 'Email Id', 'email'],
  ['contact_person', 'Contact Person'], ['contact_no', 'Contact No']
];
const institutionFields = [
  ['code', 'Code'], ['name', 'Name'], ['address_line_1', 'Address Line 1'],
  ['address_line_2', 'Address Line 2'], ['location', 'Location'], ['country', 'Country'],
  ['state', 'State'], ['district', 'District'], ['pincode', 'PinCode'],
  ['mobile_no', 'Mobile No'], ['email', 'Email Id', 'email'],
  ['contact_person', 'Contact Person'], ['contact_no', 'Contact No']
];

function formValues(body, fields) {
  const result = {};
  for (const [key] of fields) result[key] = String(body[key] || '').trim() || null;
  return result;
}

function redirectError(req, res, message, pathToReturn) {
  req.flash('error', message);
  return res.redirect(pathToReturn);
}

const availablePagesQuery = `
  SELECT p.id, p.name, p.code, p.parent_id, parent.code AS parent_code,
         parent.name AS module_name, parent.sort_order AS module_order
  FROM pages p
  JOIN pages parent ON parent.id = p.parent_id
  WHERE p.is_active = 1 AND p.route IS NOT NULL
    AND (? = 0 OR parent.code = 'student_portal')
    AND (
      parent.code = 'system_settings'
      OR EXISTS (
        SELECT 1
        FROM module_pages mp
        JOIN modules m ON m.id = mp.module_id AND m.is_active = 1
        JOIN institution_modules im ON im.module_id = m.id AND im.institution_id = ?
        WHERE mp.page_id = p.id
      )
    )`;

router.get('/organizations', requireMaster, async (req, res, next) => {
  try {
    const [organizations] = await pool.query('SELECT * FROM organizations ORDER BY name');
    res.render('organizations/index', { title: 'Organizations', organizations });
  } catch (error) { next(error); }
});

router.get('/organizations/new', requireMaster, (req, res) => {
  res.render('organizations/form', { title: 'Add organization', fields: organizationFields });
});

router.post('/organizations', requireMaster, async (req, res, next) => {
  const values = formValues(req.body, organizationFields);
  if (!values.code || !values.name) return redirectError(req, res, 'Code and name are required.', '/admin/organizations/new');
  try {
    const keys = Object.keys(values);
    await pool.execute(
      `INSERT INTO organizations (${keys.join(', ')}, is_active) VALUES (${keys.map(() => '?').join(', ')}, ?)`,
      [...Object.values(values), req.body.is_active === 'on' ? 1 : 0]
    );
    req.flash('success', 'Organization created.');
    res.redirect('/admin/organizations');
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return redirectError(req, res, 'That organization code is already in use.', '/admin/organizations/new');
    next(error);
  }
});

router.post('/organizations/:id/status', requireMaster, async (req, res, next) => {
  try {
    await pool.execute('UPDATE organizations SET is_active = NOT is_active WHERE id = ?', [req.params.id]);
    req.flash('success', 'Organization status updated.');
    res.redirect('/admin/organizations');
  } catch (error) { next(error); }
});

router.get('/institutions', requireMaster, async (req, res, next) => {
  try {
    const [institutions] = await pool.query(
      `SELECT i.*, o.name AS organization_name
       FROM institutions i JOIN organizations o ON o.id = i.organization_id
       ORDER BY o.name, i.name`
    );
    res.render('institutions/index', { title: 'Institutions', institutions });
  } catch (error) { next(error); }
});

router.get('/institutions/new', requireMaster, async (req, res, next) => {
  try {
    const [[organizations], [modules]] = await Promise.all([
      pool.query('SELECT id, name, code FROM organizations WHERE is_active = 1 ORDER BY name'),
      pool.query('SELECT id, name, code FROM modules WHERE is_active = 1 ORDER BY name')
    ]);
    res.render('institutions/form', {
      title: 'Add institution', organizations, modules, fields: institutionFields
    });
  } catch (error) { next(error); }
});

router.post('/institutions', requireMaster, (req, res, next) => {
  upload.single('logo')(req, res, (uploadError) => {
    if (uploadError) {
      req.flash('error', uploadError.message);
      return res.redirect('/admin/institutions/new');
    }
    (async () => {
    const values = formValues(req.body, institutionFields);
    const organizationId = Number(req.body.organization_id);
    const moduleIds = Array.isArray(req.body.modules) ? req.body.modules : req.body.modules ? [req.body.modules] : [];
    if (!organizationId || !values.code || !values.name) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return redirectError(req, res, 'Organization, code, and name are required.', '/admin/institutions/new');
    }
    let connection;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const [organizations] = await connection.execute(
        'SELECT id FROM organizations WHERE id = ? AND is_active = 1 FOR UPDATE', [organizationId]
      );
      if (!organizations.length) throw new Error('Choose an active organization.');
      const [modules] = await connection.execute(
        `SELECT id FROM modules WHERE is_active = 1 AND id IN (${moduleIds.map(() => '?').join(',') || 'NULL'})`,
        moduleIds.map(Number)
      );
      const allowedModuleIds = modules.map((module) => module.id);
      const keys = Object.keys(values);
      const [result] = await connection.execute(
        `INSERT INTO institutions
          (organization_id, ${keys.join(', ')}, license_valid_from, license_valid_to, logo_path, is_active)
         VALUES (?, ${keys.map(() => '?').join(', ')}, ?, ?, ?, ?)`,
        [organizationId, ...Object.values(values),
          req.body.license_valid_from || null, req.body.license_valid_to || null,
          req.file ? `/uploads/${req.file.filename}` : null,
          req.body.is_active === 'on' ? 1 : 0]
      );
      const institutionId = result.insertId;
      for (const [code, name] of DEFAULT_META_DATA) {
        await connection.execute(
          `INSERT INTO meta_data (organization_id, institution_id, code, name, is_active)
           VALUES (?, ?, ?, ?, 1)`,
          [organizationId, institutionId, code, name]
        );
      }
      for (const moduleId of allowedModuleIds) {
        await connection.execute(
          'INSERT INTO institution_modules (institution_id, module_id) VALUES (?, ?)',
          [institutionId, moduleId]
        );
      }

      const [roleResult] = await connection.execute(
        `INSERT INTO roles (organization_id, institution_id, name, is_system)
         VALUES (?, ?, 'School Administrator', 1)`,
        [organizationId, institutionId]
      );
      await connection.execute(
        `INSERT INTO role_pages (role_id, page_id)
         SELECT ?, p.id
         FROM pages p JOIN pages parent ON parent.id = p.parent_id
         WHERE p.is_active = 1 AND p.route IS NOT NULL
           AND (
             parent.code = 'system_settings'
             OR EXISTS (
               SELECT 1
               FROM module_pages mp
               JOIN modules m ON m.id = mp.module_id AND m.is_active = 1
               JOIN institution_modules im ON im.module_id = m.id AND im.institution_id = ?
               WHERE mp.page_id = p.id
             )
           )`,
        [roleResult.insertId, institutionId]
      );
      const username = `admin.${values.code}`;
      const passwordHash = await bcrypt.hash('admin@123', 12);
      await connection.execute(
        `INSERT INTO users
          (username, password_hash, user_type, organization_id, institution_id, role_id, display_name, is_active)
         VALUES (?, ?, 'institution', ?, ?, ?, ?, ?)`,
        [username, passwordHash, organizationId, institutionId, roleResult.insertId, `${values.name} School Admin`, 1]
      );
      await connection.commit();
      req.flash('success', `Institution created. Admin login: ${username} / admin@123`);
      res.redirect('/admin/institutions');
    } catch (error) {
      if (connection) await connection.rollback();
      if (req.file) fs.unlink(req.file.path, () => {});
      if (error.code === 'ER_DUP_ENTRY') return redirectError(req, res, 'That institution code or administrator login is already in use.', '/admin/institutions/new');
      if (error.message === 'Choose an active organization.') return redirectError(req, res, error.message, '/admin/institutions/new');
      next(error);
    } finally {
      if (connection) connection.release();
    }
    })().catch(next);
  });
});

router.post('/institutions/:id/status', requireMaster, async (req, res, next) => {
  try {
    await pool.execute('UPDATE institutions SET is_active = NOT is_active WHERE id = ?', [req.params.id]);
    req.flash('success', 'Institution status updated.');
    res.redirect('/admin/institutions');
  } catch (error) { next(error); }
});

router.get('/roles', requireTenant, requirePage('roles'), async (req, res, next) => {
  try {
    const [roles] = await pool.execute(
      `SELECT r.*, CONCAT(landing_parent.name, ' / ', landing.name) AS landing_page_name,
         (SELECT COUNT(DISTINCT p.id)
          FROM role_pages rp
          JOIN pages p ON p.id = rp.page_id
          JOIN pages parent ON parent.id = p.parent_id
          WHERE rp.role_id = r.id AND p.is_active = 1
            AND (
              parent.code = 'system_settings'
              OR EXISTS (
                SELECT 1 FROM module_pages mp
                JOIN modules m ON m.id = mp.module_id AND m.is_active = 1
                JOIN institution_modules im ON im.module_id = m.id AND im.institution_id = ?
                WHERE mp.page_id = p.id
              )
            )) AS page_count
       FROM roles r
       LEFT JOIN pages landing ON landing.id = r.landing_page_id
       LEFT JOIN pages landing_parent ON landing_parent.id = landing.parent_id
       WHERE r.organization_id = ? AND r.institution_id = ?
       ORDER BY r.name`,
      [req.tenant.institutionId, req.tenant.organizationId, req.tenant.institutionId]
    );
    res.render('roles/index', { title: 'Roles', roles });
  } catch (error) { next(error); }
});

router.get('/roles/new', requireTenant, requirePage('roles'), async (req, res, next) => {
  try {
    const [pages] = await pool.execute(
      `${availablePagesQuery} ORDER BY parent.sort_order, parent.name, p.sort_order, p.name`,
      [0, req.tenant.institutionId]
    );
    res.render('roles/form', { title: 'Add role', role: null, landingPages: pages, selectedPages: [] });
  } catch (error) { next(error); }
});

router.post('/roles', requireTenant, requirePage('roles'), async (req, res, next) => {
  const name = String(req.body.name || '').trim();
  const description = String(req.body.description || '').trim() || null;
  const isParent = req.body.is_parent === 'on' ? 1 : 0;
  const landingPageId = String(req.body.landing_page_id || '').trim()
    ? Number(req.body.landing_page_id)
    : null;
  if (!name) return redirectError(req, res, 'Role name is required.', '/admin/roles/new');
  if (landingPageId !== null) {
    if (!Number.isSafeInteger(landingPageId) || landingPageId < 1) {
      return redirectError(req, res, 'Choose a valid landing page.', '/admin/roles/new');
    }
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    if (landingPageId !== null) {
      const [availablePages] = await connection.execute(
        `${availablePagesQuery} ORDER BY parent.sort_order, parent.name, p.sort_order, p.name`,
        [isParent, req.tenant.institutionId]
      );
      if (!availablePages.some((page) => Number(page.id) === landingPageId)) {
        await connection.rollback();
        return redirectError(req, res, 'Choose a landing page available to this role.', '/admin/roles/new');
      }
    }
    const [result] = await connection.execute(
      `INSERT INTO roles (organization_id, institution_id, name, description, is_parent, landing_page_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [req.tenant.organizationId, req.tenant.institutionId, name, description, isParent, landingPageId]
    );
    await connection.commit();
    req.flash('success', 'Role created.');
    res.redirect(`/admin/roles/${result.insertId}/pages`);
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return redirectError(req, res, 'A role with that name already exists.', '/admin/roles/new');
    next(error);
  } finally { connection.release(); }
});

router.get('/roles/:id/edit', requireTenant, requirePage('roles'), async (req, res, next) => {
  try {
    const [[role]] = await pool.execute(
      `SELECT id, name, description, is_parent, landing_page_id FROM roles
       WHERE id = ? AND organization_id = ? AND institution_id = ?`,
      [req.params.id, req.tenant.organizationId, req.tenant.institutionId]
    );
    if (!role) return res.status(404).render('error', { title: 'Role not found', message: 'The requested role could not be found.' });
    const [[availablePages], [selectedRows]] = await Promise.all([
      pool.execute(
        `${availablePagesQuery} ORDER BY parent.sort_order, parent.name, p.sort_order, p.name`,
        [role.is_parent, req.tenant.institutionId]
      ),
      pool.execute('SELECT page_id FROM role_pages WHERE role_id = ?', [role.id])
    ]);
    const selectedPages = selectedRows.map((row) => String(row.page_id));
    const landingPages = availablePages.filter((page) => selectedPages.includes(String(page.id)));
    res.render('roles/form', { title: 'Edit role', role, landingPages, selectedPages });
  } catch (error) { next(error); }
});

router.post('/roles/:id', requireTenant, requirePage('roles'), async (req, res, next) => {
  const name = String(req.body.name || '').trim();
  const description = String(req.body.description || '').trim() || null;
  const isParent = req.body.is_parent === 'on' ? 1 : 0;
  const landingPageId = String(req.body.landing_page_id || '').trim()
    ? Number(req.body.landing_page_id)
    : null;
  if (!name) return redirectError(req, res, 'Role name is required.', `/admin/roles/${req.params.id}/edit`);
  if (landingPageId !== null &&
      (!Number.isSafeInteger(landingPageId) || landingPageId < 1)) {
    return redirectError(req, res, 'Choose a valid landing page.', `/admin/roles/${req.params.id}/edit`);
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [roles] = await connection.execute(
      `SELECT id FROM roles
       WHERE id = ? AND organization_id = ? AND institution_id = ? FOR UPDATE`,
      [req.params.id, req.tenant.organizationId, req.tenant.institutionId]
    );
    if (!roles.length) {
      await connection.rollback();
      return res.status(404).render('error', { title: 'Role not found', message: 'The requested role could not be found.' });
    }
    if (landingPageId !== null) {
      const [availablePages] = await connection.execute(
        `${availablePagesQuery}
         AND EXISTS (SELECT 1 FROM role_pages rp WHERE rp.role_id = ? AND rp.page_id = p.id)
         ORDER BY parent.sort_order, parent.name, p.sort_order, p.name`,
        [isParent, req.tenant.institutionId, roles[0].id]
      );
      if (!availablePages.some((page) => Number(page.id) === landingPageId)) {
        await connection.rollback();
        return redirectError(req, res, 'Choose a landing page assigned to this role.', `/admin/roles/${req.params.id}/edit`);
      }
    }
    await connection.execute(
      `UPDATE roles SET name = ?, description = ?, is_parent = ?, landing_page_id = ?
       WHERE id = ? AND organization_id = ? AND institution_id = ?`,
      [name, description, isParent, landingPageId, roles[0].id, req.tenant.organizationId, req.tenant.institutionId]
    );
    await connection.commit();
    req.flash('success', 'Role updated.');
    res.redirect('/admin/roles');
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return redirectError(req, res, 'A role with that name already exists.', `/admin/roles/${req.params.id}/edit`);
    next(error);
  } finally { connection.release(); }
});

router.get('/roles/:id/pages', requireTenant, requirePage('roles'), async (req, res, next) => {
  try {
    const [[role]] = await pool.execute(
      `SELECT id, name, is_parent, landing_page_id FROM roles
       WHERE id = ? AND organization_id = ? AND institution_id = ?`,
      [req.params.id, req.tenant.organizationId, req.tenant.institutionId]
    );
    if (!role) return res.status(404).render('error', { title: 'Role not found', message: 'The requested role could not be found.' });
    const [pages] = await pool.execute(
      `${availablePagesQuery} ORDER BY parent.sort_order, parent.name, p.sort_order, p.name`,
      [role.is_parent, req.tenant.institutionId]
    );
    const [selectedRows] = await pool.execute(
      'SELECT page_id FROM role_pages WHERE role_id = ?',
      [role.id]
    );
    const selectedPages = selectedRows.map((row) => String(row.page_id));
    if (role.landing_page_id && !selectedPages.includes(String(role.landing_page_id))) {
      selectedPages.push(String(role.landing_page_id));
    }
    res.render('roles/pages', {
      title: 'Manage pages', role, pages,
      selectedPages
    });
  } catch (error) { next(error); }
});

router.post('/roles/:id/pages', requireTenant, requirePage('roles'), async (req, res, next) => {
  const selectedPages = Array.isArray(req.body.pages) ? req.body.pages : req.body.pages ? [req.body.pages] : [];
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [roles] = await connection.execute(
      `SELECT id, is_parent, landing_page_id FROM roles
       WHERE id = ? AND organization_id = ? AND institution_id = ? FOR UPDATE`,
      [req.params.id, req.tenant.organizationId, req.tenant.institutionId]
    );
    if (!roles.length) {
      await connection.rollback();
      return res.status(404).render('error', { title: 'Role not found', message: 'The requested role could not be found.' });
    }
    await connection.execute('DELETE FROM role_pages WHERE role_id = ?', [roles[0].id]);
    const grantedPageIds = new Set();
    for (const pageId of new Set(selectedPages.map(String))) {
      const [insertResult] = await connection.execute(
        `INSERT INTO role_pages (role_id, page_id)
         SELECT ?, p.id FROM pages p
         JOIN pages parent ON parent.id = p.parent_id
         WHERE p.id = ? AND p.is_active = 1 AND p.route IS NOT NULL
           AND (
             parent.code = 'system_settings'
             OR EXISTS (
               SELECT 1 FROM module_pages mp
               JOIN modules m ON m.id = mp.module_id AND m.is_active = 1
               JOIN institution_modules im ON im.module_id = m.id AND im.institution_id = ?
               WHERE mp.page_id = p.id
             )
           )
           AND (? = 0 OR parent.code = 'student_portal')`,
        [roles[0].id, pageId, req.tenant.institutionId, roles[0].is_parent]
      );
      if (insertResult.affectedRows) grantedPageIds.add(String(pageId));
    }
    if (roles[0].landing_page_id && !grantedPageIds.has(String(roles[0].landing_page_id))) {
      await connection.execute(
        `UPDATE roles SET landing_page_id = NULL
         WHERE id = ? AND organization_id = ? AND institution_id = ?`,
        [roles[0].id, req.tenant.organizationId, req.tenant.institutionId]
      );
    }
    await connection.commit();
    req.flash('success', 'Role pages updated.');
    res.redirect('/admin/roles');
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

router.get('/users', requireTenant, requirePage('users'), async (req, res, next) => {
  try {
    const [users] = await pool.execute(
      `SELECT u.id, u.username, u.display_name, u.user_type, u.is_active, r.name AS role_name,
              (u.username = CONCAT('admin.', i.code)) AS is_main_admin
       FROM users u LEFT JOIN roles r
         ON r.id = u.role_id AND r.organization_id = u.organization_id AND r.institution_id = u.institution_id
       JOIN institutions i ON i.id = u.institution_id AND i.organization_id = u.organization_id
       WHERE u.organization_id = ? AND u.institution_id = ?
       ORDER BY (u.user_type = 'institution') DESC, u.display_name, u.username`,
      [req.tenant.organizationId, req.tenant.institutionId]
    );
    res.render('users/index', { title: 'Users', users });
  } catch (error) { next(error); }
});

router.get('/users/new', requireTenant, requirePage('users'), async (req, res, next) => {
  try {
    const [roles] = await pool.execute(
      'SELECT id, name, is_parent FROM roles WHERE organization_id = ? AND institution_id = ? ORDER BY name',
      [req.tenant.organizationId, req.tenant.institutionId]
    );
    res.render('users/form', { title: 'Add user', user: null, roles });
  } catch (error) { next(error); }
});

router.post('/users', requireTenant, requirePage('users'), async (req, res, next) => {
  const username = String(req.body.username || '').trim();
  const displayName = String(req.body.display_name || '').trim();
  const password = String(req.body.password || '');
  const userType = String(req.body.user_type || '');
  const roleId = Number(req.body.role_id);
  if (!username || username.length > 80 || !displayName || displayName.length > 150) {
    return redirectError(req, res, 'Enter a valid login ID and display name.', '/admin/users/new');
  }
  if (password.length < 8) return redirectError(req, res, 'Password must be at least 8 characters.', '/admin/users/new');
  if (!['institution', 'student', 'staff', 'parent'].includes(userType) || !Number.isSafeInteger(roleId) || roleId < 1) {
    return redirectError(req, res, 'Choose a valid account type and role.', '/admin/users/new');
  }
  try {
    const [roles] = await pool.execute(
      'SELECT id, is_parent FROM roles WHERE id = ? AND organization_id = ? AND institution_id = ?',
      [roleId, req.tenant.organizationId, req.tenant.institutionId]
    );
    if (!roles.length) return redirectError(req, res, 'Choose a role from this institution.', '/admin/users/new');
    if ((userType === 'parent') !== Boolean(roles[0].is_parent)) {
      return redirectError(req, res, 'Parent accounts must use a role marked Is Parent, and other accounts must not.', '/admin/users/new');
    }
    const passwordHash = await bcrypt.hash(password, 12);
    await pool.execute(
      `INSERT INTO users
        (username, password_hash, user_type, organization_id, institution_id, role_id, display_name, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      [username, passwordHash, userType, req.tenant.organizationId, req.tenant.institutionId, roleId, displayName]
    );
    req.flash('success', 'User created.');
    res.redirect('/admin/users');
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return redirectError(req, res, 'That login ID is already in use.', '/admin/users/new');
    next(error);
  }
});

router.get('/users/:id/edit', requireTenant, requirePage('users'), async (req, res, next) => {
  try {
    const [[user]] = await pool.execute(
      `SELECT id, username, display_name, user_type, role_id, is_active
       FROM users WHERE id = ? AND organization_id = ? AND institution_id = ?`,
      [req.params.id, req.tenant.organizationId, req.tenant.institutionId]
    );
    if (!user) return res.status(404).render('error', { title: 'User not found', message: 'The requested user could not be found.' });
    const [roles] = await pool.execute(
      'SELECT id, name, is_parent FROM roles WHERE organization_id = ? AND institution_id = ? ORDER BY name',
      [req.tenant.organizationId, req.tenant.institutionId]
    );
    res.render('users/form', { title: 'Edit user', user, roles });
  } catch (error) { next(error); }
});

router.post('/users/:id', requireTenant, requirePage('users'), async (req, res, next) => {
  const username = String(req.body.username || '').trim();
  const displayName = String(req.body.display_name || '').trim();
  const password = String(req.body.password || '');
  const userType = String(req.body.user_type || '');
  const roleId = Number(req.body.role_id);
  const isActive = req.body.is_active === 'on' ? 1 : 0;
  const returnPath = `/admin/users/${req.params.id}/edit`;
  if (!username || username.length > 80 || !displayName || displayName.length > 150) {
    return redirectError(req, res, 'Enter a valid login ID and display name.', returnPath);
  }
  if (password && password.length < 8) return redirectError(req, res, 'New password must be at least 8 characters.', returnPath);
  if (!['institution', 'student', 'staff', 'parent'].includes(userType) || !Number.isSafeInteger(roleId) || roleId < 1) {
    return redirectError(req, res, 'Choose a valid account type and role.', returnPath);
  }
  try {
    const [users] = await pool.execute(
      'SELECT id FROM users WHERE id = ? AND organization_id = ? AND institution_id = ?',
      [req.params.id, req.tenant.organizationId, req.tenant.institutionId]
    );
    if (!users.length) return res.status(404).render('error', { title: 'User not found', message: 'The requested user could not be found.' });
    const [roles] = await pool.execute(
      'SELECT id, is_parent FROM roles WHERE id = ? AND organization_id = ? AND institution_id = ?',
      [roleId, req.tenant.organizationId, req.tenant.institutionId]
    );
    if (!roles.length) return redirectError(req, res, 'Choose a role from this institution.', returnPath);
    if ((userType === 'parent') !== Boolean(roles[0].is_parent)) {
      return redirectError(req, res, 'Parent accounts must use a role marked Is Parent, and other accounts must not.', returnPath);
    }
    if (password) {
      const passwordHash = await bcrypt.hash(password, 12);
      await pool.execute(
        `UPDATE users SET username = ?, display_name = ?, user_type = ?, role_id = ?, is_active = ?, password_hash = ?
         WHERE id = ? AND organization_id = ? AND institution_id = ?`,
        [username, displayName, userType, roleId, isActive, passwordHash, req.params.id, req.tenant.organizationId, req.tenant.institutionId]
      );
    } else {
      await pool.execute(
        `UPDATE users SET username = ?, display_name = ?, user_type = ?, role_id = ?, is_active = ?
         WHERE id = ? AND organization_id = ? AND institution_id = ?`,
        [username, displayName, userType, roleId, isActive, req.params.id, req.tenant.organizationId, req.tenant.institutionId]
      );
    }
    req.flash('success', 'User updated.');
    res.redirect('/admin/users');
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return redirectError(req, res, 'That login ID is already in use.', returnPath);
    next(error);
  }
});

router.use('/pages', schoolDataRoutes);

router.get('/pages/:code', requireTenant, requirePageFromParam('code'), async (req, res, next) => {
  try {
    if (req.session.user.userType === 'parent' && !res.locals.selectedStudent) {
      return res.redirect('/parent/students');
    }
    const [pages] = await pool.execute(
      `SELECT p.name, p.code FROM pages p
       WHERE p.code = ? AND p.is_active = 1 LIMIT 1`,
      [req.params.code]
    );
    if (!pages.length) return res.status(404).render('error', { title: 'Page not found', message: 'The requested page could not be found.' });
    res.render('module-page', { title: pages[0].name, page: pages[0] });
  } catch (error) { next(error); }
});

router.get('/modules', requireMaster, async (req, res, next) => {
  try {
    const [modules] = await pool.query('SELECT * FROM modules ORDER BY name');
    res.render('modules/index', { title: 'Modules', modules });
  } catch (error) { next(error); }
});

module.exports = router;
