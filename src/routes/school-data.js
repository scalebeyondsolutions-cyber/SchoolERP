const express = require('express');
const pool = require('../db');
const { requireTenant, requirePage } = require('../middleware/auth');
const staffRoutes = require('./staff');
const studentRoutes = require('./students');

const router = express.Router();
const PAGE_SIZE = 25;

router.use(requireTenant);
router.use('/teachers', staffRoutes);
router.use('/students', studentRoutes);

function searchValue(req) {
  return String(req.query.search || '').trim().slice(0, 100);
}

function requestedPage(req) {
  const parsed = Number(req.query.page);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 1;
}

async function renderPagedList(req, res, options) {
  const search = searchValue(req);
  const filters = search ? ` AND (${options.searchColumns.map((column) => `${column} LIKE ?`).join(' OR ')})` : '';
  const tenantParams = [req.tenant.organizationId, req.tenant.institutionId];
  const searchParams = search ? options.searchColumns.map(() => `%${search}%`) : [];
  const [countRows] = await pool.execute(
    `SELECT COUNT(*) AS total FROM ${options.countFrom || options.from}
     WHERE ${options.organizationColumn || 'organization_id'} = ?
       AND ${options.institutionColumn || 'institution_id'} = ?${filters}`,
    [...tenantParams, ...searchParams]
  );
  const totalRecords = Number(countRows[0].total);
  const totalPages = Math.max(1, Math.ceil(totalRecords / PAGE_SIZE));
  const currentPage = Math.min(requestedPage(req), totalPages);
  const [rows] = await pool.execute(
    `SELECT ${options.select}
     FROM ${options.from}${options.joins || ''}
     WHERE ${options.organizationColumn || 'organization_id'} = ?
       AND ${options.institutionColumn || 'institution_id'} = ?${filters}
     ${options.groupBy || ''}
     ORDER BY ${options.orderBy}
     LIMIT ? OFFSET ?`,
    [...tenantParams, ...searchParams, PAGE_SIZE, (currentPage - 1) * PAGE_SIZE]
  );
  res.render(options.view, {
    ...options.locals,
    title: options.title,
    rows,
    search,
    currentPage,
    totalPages,
    totalRecords,
    basePath: options.basePath,
    pageSize: PAGE_SIZE
  });
}

function text(body, field) {
  return String(body[field] || '').trim();
}

function active(body) {
  return body.is_active === 'on' ? 1 : 0;
}

function redirectError(req, res, message, pathToReturn) {
  req.flash('error', message);
  return res.redirect(pathToReturn);
}

function validDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return date.getUTCFullYear() === Number(match[1]) &&
    date.getUTCMonth() + 1 === Number(match[2]) &&
    date.getUTCDate() === Number(match[3]);
}

async function tenantRecordExists(table, id, tenant, extraSql = '', extraParams = []) {
  const [rows] = await pool.execute(
    `SELECT id FROM ${table}
     WHERE id = ? AND organization_id = ? AND institution_id = ? ${extraSql} LIMIT 1`,
    [id, tenant.organizationId, tenant.institutionId, ...extraParams]
  );
  return rows.length > 0;
}

router.get('/classes', requirePage('classes'), async (req, res, next) => {
  try {
    await renderPagedList(req, res, {
      title: 'Classes',
      view: 'school-data/classes',
      basePath: '/admin/pages/classes',
      from: 'school_classes c',
      select: 'c.id, c.code, c.name, c.is_active',
      organizationColumn: 'c.organization_id',
      institutionColumn: 'c.institution_id',
      searchColumns: ['c.code', 'c.name'],
      orderBy: 'c.name, c.code'
    });
  } catch (error) { next(error); }
});

router.post('/classes', requirePage('classes'), async (req, res, next) => {
  const code = text(req.body, 'code');
  const name = text(req.body, 'name');
  if (!code || code.length > 40 || !name || name.length > 100) {
    return redirectError(req, res, 'Enter a class code and name.', '/admin/pages/classes');
  }
  try {
    await pool.execute(
      `INSERT INTO school_classes (organization_id, institution_id, code, name, is_active)
       VALUES (?, ?, ?, ?, ?)`,
      [req.tenant.organizationId, req.tenant.institutionId, code, name, active(req.body)]
    );
    req.flash('success', 'Class added.');
    res.redirect('/admin/pages/classes');
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return redirectError(req, res, 'That class code is already in use.', '/admin/pages/classes');
    next(error);
  }
});

router.post('/classes/:id', requirePage('classes'), async (req, res, next) => {
  const code = text(req.body, 'code');
  const name = text(req.body, 'name');
  if (!code || code.length > 40 || !name || name.length > 100) {
    return redirectError(req, res, 'Enter a class code and name.', '/admin/pages/classes');
  }
  try {
    if (!await tenantRecordExists('school_classes', req.params.id, req.tenant)) {
      return res.status(404).render('error', { title: 'Class not found', message: 'The requested class could not be found.' });
    }
    await pool.execute(
      `UPDATE school_classes SET code = ?, name = ?, is_active = ?
       WHERE id = ? AND organization_id = ? AND institution_id = ?`,
      [code, name, active(req.body), req.params.id, req.tenant.organizationId, req.tenant.institutionId]
    );
    req.flash('success', 'Class updated.');
    res.redirect('/admin/pages/classes');
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return redirectError(req, res, 'That class code is already in use.', '/admin/pages/classes');
    next(error);
  }
});

router.get('/sections', requirePage('sections'), async (req, res, next) => {
  try {
    const [classes] = await pool.execute(
      `SELECT id, code, name, is_active FROM school_classes
       WHERE organization_id = ? AND institution_id = ? ORDER BY name`,
      [req.tenant.organizationId, req.tenant.institutionId]
    );
    await renderPagedList(req, res, {
      title: 'Sections',
      view: 'school-data/sections',
      basePath: '/admin/pages/sections',
      from: 'school_sections s',
      countFrom: `school_sections s JOIN school_classes c
        ON c.id = s.class_id AND c.organization_id = s.organization_id AND c.institution_id = s.institution_id`,
      joins: ` JOIN school_classes c
        ON c.id = s.class_id AND c.organization_id = s.organization_id AND c.institution_id = s.institution_id`,
      select: 's.id, s.code, s.name, s.class_id, s.is_active, c.name AS class_name',
      organizationColumn: 's.organization_id',
      institutionColumn: 's.institution_id',
      searchColumns: ['s.code', 's.name', 'c.name'],
      orderBy: 'c.name, s.name, s.code',
      locals: { classes }
    });
  } catch (error) { next(error); }
});

router.post('/sections', requirePage('sections'), async (req, res, next) => {
  const code = text(req.body, 'code');
  const name = text(req.body, 'name');
  const classId = Number(req.body.class_id);
  const returnPath = '/admin/pages/sections';
  if (!code || code.length > 40 || !name || name.length > 100 || !Number.isSafeInteger(classId) || classId < 1) {
    return redirectError(req, res, 'Enter a section code, name, and class.', returnPath);
  }
  try {
    if (!await tenantRecordExists('school_classes', classId, req.tenant)) {
      return redirectError(req, res, 'Choose a class from this institution.', returnPath);
    }
    await pool.execute(
      `INSERT INTO school_sections (organization_id, institution_id, class_id, code, name, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [req.tenant.organizationId, req.tenant.institutionId, classId, code, name, active(req.body)]
    );
    req.flash('success', 'Section added.');
    res.redirect(returnPath);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return redirectError(req, res, 'That section code already exists for the selected class.', returnPath);
    next(error);
  }
});

router.post('/sections/:id', requirePage('sections'), async (req, res, next) => {
  const code = text(req.body, 'code');
  const name = text(req.body, 'name');
  const classId = Number(req.body.class_id);
  const returnPath = '/admin/pages/sections';
  if (!code || code.length > 40 || !name || name.length > 100 || !Number.isSafeInteger(classId) || classId < 1) {
    return redirectError(req, res, 'Enter a section code, name, and class.', returnPath);
  }
  try {
    if (!await tenantRecordExists('school_sections', req.params.id, req.tenant)) {
      return res.status(404).render('error', { title: 'Section not found', message: 'The requested section could not be found.' });
    }
    if (!await tenantRecordExists('school_classes', classId, req.tenant)) {
      return redirectError(req, res, 'Choose a class from this institution.', returnPath);
    }
    await pool.execute(
      `UPDATE school_sections SET class_id = ?, code = ?, name = ?, is_active = ?
       WHERE id = ? AND organization_id = ? AND institution_id = ?`,
      [classId, code, name, active(req.body), req.params.id, req.tenant.organizationId, req.tenant.institutionId]
    );
    req.flash('success', 'Section updated.');
    res.redirect(returnPath);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return redirectError(req, res, 'That section code already exists for the selected class.', returnPath);
    next(error);
  }
});

router.get('/academic_year', requirePage('academic_year'), async (req, res, next) => {
  try {
    await renderPagedList(req, res, {
      title: 'Academic Years',
      view: 'school-data/academic-years',
      basePath: '/admin/pages/academic_year',
      from: 'academic_years a',
      select: 'a.id, a.code, a.name, a.is_active',
      organizationColumn: 'a.organization_id',
      institutionColumn: 'a.institution_id',
      searchColumns: ['a.code', 'a.name'],
      orderBy: 'a.name, a.code'
    });
  } catch (error) { next(error); }
});

router.post('/academic_year', requirePage('academic_year'), async (req, res, next) => {
  const code = text(req.body, 'code');
  const name = text(req.body, 'name');
  const returnPath = '/admin/pages/academic_year';
  if (!code || code.length > 40 || !name || name.length > 100) {
    return redirectError(req, res, 'Enter an academic year code and name.', returnPath);
  }
  try {
    await pool.execute(
      `INSERT INTO academic_years (organization_id, institution_id, code, name, is_active)
       VALUES (?, ?, ?, ?, ?)`,
      [req.tenant.organizationId, req.tenant.institutionId, code, name, active(req.body)]
    );
    req.flash('success', 'Academic year added.');
    res.redirect(returnPath);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return redirectError(req, res, 'That academic year code is already in use.', returnPath);
    next(error);
  }
});

router.post('/academic_year/:id', requirePage('academic_year'), async (req, res, next) => {
  const code = text(req.body, 'code');
  const name = text(req.body, 'name');
  const returnPath = '/admin/pages/academic_year';
  if (!code || code.length > 40 || !name || name.length > 100) {
    return redirectError(req, res, 'Enter an academic year code and name.', returnPath);
  }
  try {
    if (!await tenantRecordExists('academic_years', req.params.id, req.tenant)) {
      return res.status(404).render('error', { title: 'Academic year not found', message: 'The requested academic year could not be found.' });
    }
    await pool.execute(
      `UPDATE academic_years SET code = ?, name = ?, is_active = ?
       WHERE id = ? AND organization_id = ? AND institution_id = ?`,
      [code, name, active(req.body), req.params.id, req.tenant.organizationId, req.tenant.institutionId]
    );
    req.flash('success', 'Academic year updated.');
    res.redirect(returnPath);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return redirectError(req, res, 'That academic year code is already in use.', returnPath);
    next(error);
  }
});

router.get('/holidays', requirePage('holidays'), async (req, res, next) => {
  try {
    await renderPagedList(req, res, {
      title: 'Holidays',
      view: 'school-data/holidays',
      basePath: '/admin/pages/holidays',
      from: 'school_holidays h',
      select: "h.id, h.code, h.name, DATE_FORMAT(h.holiday_date, '%Y-%m-%d') AS holiday_date, h.is_active",
      organizationColumn: 'h.organization_id',
      institutionColumn: 'h.institution_id',
      searchColumns: ['h.code', 'h.name'],
      orderBy: 'h.holiday_date, h.name'
    });
  } catch (error) { next(error); }
});

router.post('/holidays', requirePage('holidays'), async (req, res, next) => {
  const code = text(req.body, 'code');
  const name = text(req.body, 'name');
  const holidayDate = text(req.body, 'holiday_date');
  const returnPath = '/admin/pages/holidays';
  if (!code || code.length > 40 || !name || name.length > 150 || !validDate(holidayDate)) {
    return redirectError(req, res, 'Enter a holiday code, name, and valid date.', returnPath);
  }
  try {
    await pool.execute(
      `INSERT INTO school_holidays
        (organization_id, institution_id, code, name, holiday_date, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [req.tenant.organizationId, req.tenant.institutionId, code, name, holidayDate, active(req.body)]
    );
    req.flash('success', 'Holiday added.');
    res.redirect(returnPath);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return redirectError(req, res, 'That holiday code is already in use.', returnPath);
    next(error);
  }
});

router.post('/holidays/:id', requirePage('holidays'), async (req, res, next) => {
  const code = text(req.body, 'code');
  const name = text(req.body, 'name');
  const holidayDate = text(req.body, 'holiday_date');
  const returnPath = '/admin/pages/holidays';
  if (!code || code.length > 40 || !name || name.length > 150 || !validDate(holidayDate)) {
    return redirectError(req, res, 'Enter a holiday code, name, and valid date.', returnPath);
  }
  try {
    if (!await tenantRecordExists('school_holidays', req.params.id, req.tenant)) {
      return res.status(404).render('error', { title: 'Holiday not found', message: 'The requested holiday could not be found.' });
    }
    await pool.execute(
      `UPDATE school_holidays SET code = ?, name = ?, holiday_date = ?, is_active = ?
       WHERE id = ? AND organization_id = ? AND institution_id = ?`,
      [code, name, holidayDate, active(req.body), req.params.id, req.tenant.organizationId, req.tenant.institutionId]
    );
    req.flash('success', 'Holiday updated.');
    res.redirect(returnPath);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return redirectError(req, res, 'That holiday code is already in use.', returnPath);
    next(error);
  }
});

router.get('/subjects', requirePage('subjects'), async (req, res, next) => {
  try {
    const [classes] = await pool.execute(
      `SELECT id, name FROM school_classes
       WHERE organization_id = ? AND institution_id = ? ORDER BY name`,
      [req.tenant.organizationId, req.tenant.institutionId]
    );
    const [sections] = await pool.execute(
      `SELECT id, class_id, name FROM school_sections
       WHERE organization_id = ? AND institution_id = ? ORDER BY name`,
      [req.tenant.organizationId, req.tenant.institutionId]
    );
    const [academicYears] = await pool.execute(
      `SELECT id, name FROM academic_years
       WHERE organization_id = ? AND institution_id = ? ORDER BY name`,
      [req.tenant.organizationId, req.tenant.institutionId]
    );
    await renderPagedList(req, res, {
      title: 'Subjects',
      view: 'school-data/subjects',
      basePath: '/admin/pages/subjects',
      from: 'school_subjects s',
      countFrom: `school_subjects s
        JOIN school_classes c
          ON c.id = s.class_id AND c.organization_id = s.organization_id AND c.institution_id = s.institution_id
        JOIN school_sections sec
          ON sec.id = s.section_id AND sec.organization_id = s.organization_id AND sec.institution_id = s.institution_id
        JOIN academic_years y
          ON y.id = s.academic_year_id AND y.organization_id = s.organization_id AND y.institution_id = s.institution_id`,
      joins: ` JOIN school_classes c
          ON c.id = s.class_id AND c.organization_id = s.organization_id AND c.institution_id = s.institution_id
        JOIN school_sections sec
          ON sec.id = s.section_id AND sec.organization_id = s.organization_id AND sec.institution_id = s.institution_id
        JOIN academic_years y
          ON y.id = s.academic_year_id AND y.organization_id = s.organization_id AND y.institution_id = s.institution_id`,
      select: 's.id, s.code, s.name, s.class_id, s.section_id, s.academic_year_id, s.is_active, c.name AS class_name, sec.name AS section_name, y.name AS academic_year_name',
      organizationColumn: 's.organization_id',
      institutionColumn: 's.institution_id',
      searchColumns: ['s.code', 's.name', 'y.name'],
      orderBy: 'y.name, c.name, sec.name, s.name',
      locals: { classes, sections, academicYears }
    });
  } catch (error) { next(error); }
});

async function validSubjectRelations(req, classId, sectionId, academicYearId) {
  const [sections] = await pool.execute(
    `SELECT id FROM school_sections
     WHERE id = ? AND class_id = ? AND organization_id = ? AND institution_id = ?`,
    [sectionId, classId, req.tenant.organizationId, req.tenant.institutionId]
  );
  const [classes] = await pool.execute(
    `SELECT id FROM school_classes
     WHERE id = ? AND organization_id = ? AND institution_id = ?`,
    [classId, req.tenant.organizationId, req.tenant.institutionId]
  );
  const [years] = await pool.execute(
    `SELECT id FROM academic_years
     WHERE id = ? AND organization_id = ? AND institution_id = ?`,
    [academicYearId, req.tenant.organizationId, req.tenant.institutionId]
  );
  return classes.length && sections.length && years.length;
}

router.post('/subjects', requirePage('subjects'), async (req, res, next) => {
  const code = text(req.body, 'code');
  const name = text(req.body, 'name');
  const classId = Number(req.body.class_id);
  const sectionId = Number(req.body.section_id);
  const academicYearId = Number(req.body.academic_year_id);
  const returnPath = '/admin/pages/subjects';
  if (!code || code.length > 40 || !name || name.length > 100 ||
      ![classId, sectionId, academicYearId].every((id) => Number.isSafeInteger(id) && id > 0)) {
    return redirectError(req, res, 'Enter a subject code and name, class, section, and academic year.', returnPath);
  }
  try {
    if (!await validSubjectRelations(req, classId, sectionId, academicYearId)) {
      return redirectError(req, res, 'Choose a section belonging to the selected class and a valid academic year.', returnPath);
    }
    await pool.execute(
      `INSERT INTO school_subjects
        (organization_id, institution_id, class_id, section_id, academic_year_id, code, name, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.tenant.organizationId, req.tenant.institutionId, classId, sectionId, academicYearId, code, name, active(req.body)]
    );
    req.flash('success', 'Subject added.');
    res.redirect(returnPath);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return redirectError(req, res, 'That subject code is already in use.', returnPath);
    next(error);
  }
});

router.post('/subjects/:id', requirePage('subjects'), async (req, res, next) => {
  const code = text(req.body, 'code');
  const name = text(req.body, 'name');
  const classId = Number(req.body.class_id);
  const sectionId = Number(req.body.section_id);
  const academicYearId = Number(req.body.academic_year_id);
  const returnPath = '/admin/pages/subjects';
  if (!code || code.length > 40 || !name || name.length > 100 ||
      ![classId, sectionId, academicYearId].every((id) => Number.isSafeInteger(id) && id > 0)) {
    return redirectError(req, res, 'Enter a subject code and name, class, section, and academic year.', returnPath);
  }
  try {
    if (!await tenantRecordExists('school_subjects', req.params.id, req.tenant)) {
      return res.status(404).render('error', { title: 'Subject not found', message: 'The requested subject could not be found.' });
    }
    if (!await validSubjectRelations(req, classId, sectionId, academicYearId)) {
      return redirectError(req, res, 'Choose a section belonging to the selected class and a valid academic year.', returnPath);
    }
    await pool.execute(
      `UPDATE school_subjects
       SET class_id = ?, section_id = ?, academic_year_id = ?, code = ?, name = ?, is_active = ?
       WHERE id = ? AND organization_id = ? AND institution_id = ?`,
      [classId, sectionId, academicYearId, code, name, active(req.body), req.params.id, req.tenant.organizationId, req.tenant.institutionId]
    );
    req.flash('success', 'Subject updated.');
    res.redirect(returnPath);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return redirectError(req, res, 'That subject code is already in use.', returnPath);
    next(error);
  }
});

router.get('/meta_data', requirePage('meta_data'), async (req, res, next) => {
  try {
    await renderPagedList(req, res, {
      title: 'Meta Data',
      view: 'school-data/meta-data',
      basePath: '/admin/pages/meta_data',
      countFrom: 'meta_data m',
      from: 'meta_data m',
      joins: ` LEFT JOIN meta_data_values mv
        ON mv.meta_data_id = m.id AND mv.organization_id = m.organization_id AND mv.institution_id = m.institution_id`,
      select: 'm.id, m.code, m.name, m.is_active, COUNT(mv.id) AS value_count',
      organizationColumn: 'm.organization_id',
      institutionColumn: 'm.institution_id',
      searchColumns: ['m.code', 'm.name'],
      groupBy: 'GROUP BY m.id',
      orderBy: 'm.name'
    });
  } catch (error) { next(error); }
});

router.post('/meta_data', requirePage('meta_data'), async (req, res, next) => {
  const code = text(req.body, 'code');
  const name = text(req.body, 'name');
  const returnPath = '/admin/pages/meta_data';
  if (!code || code.length > 50 || !name || name.length > 100) {
    return redirectError(req, res, 'Enter a meta data code and name.', returnPath);
  }
  try {
    await pool.execute(
      `INSERT INTO meta_data (organization_id, institution_id, code, name, is_active)
       VALUES (?, ?, ?, ?, ?)`,
      [req.tenant.organizationId, req.tenant.institutionId, code, name, active(req.body)]
    );
    req.flash('success', 'Meta data added.');
    res.redirect(returnPath);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return redirectError(req, res, 'That meta data code is already in use.', returnPath);
    next(error);
  }
});

router.post('/meta_data/:id', requirePage('meta_data'), async (req, res, next) => {
  const code = text(req.body, 'code');
  const name = text(req.body, 'name');
  const returnPath = '/admin/pages/meta_data';
  if (!code || code.length > 50 || !name || name.length > 100) {
    return redirectError(req, res, 'Enter a meta data code and name.', returnPath);
  }
  try {
    if (!await tenantRecordExists('meta_data', req.params.id, req.tenant)) {
      return res.status(404).render('error', { title: 'Meta data not found', message: 'The requested meta data could not be found.' });
    }
    await pool.execute(
      `UPDATE meta_data SET code = ?, name = ?, is_active = ?
       WHERE id = ? AND organization_id = ? AND institution_id = ?`,
      [code, name, active(req.body), req.params.id, req.tenant.organizationId, req.tenant.institutionId]
    );
    req.flash('success', 'Meta data updated.');
    res.redirect(returnPath);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return redirectError(req, res, 'That meta data code is already in use.', returnPath);
    next(error);
  }
});

router.get('/meta_data/:id/values', requirePage('meta_data'), async (req, res, next) => {
  try {
    const [metadata] = await pool.execute(
      `SELECT id, name FROM meta_data
       WHERE id = ? AND organization_id = ? AND institution_id = ?`,
      [req.params.id, req.tenant.organizationId, req.tenant.institutionId]
    );
    if (!metadata.length) return res.status(404).json({ error: 'Meta data not found.' });
    const [values] = await pool.execute(
      `SELECT id, code, value_name, sequence_order, is_active
       FROM meta_data_values
       WHERE meta_data_id = ? AND organization_id = ? AND institution_id = ?
       ORDER BY sequence_order, value_name`,
      [req.params.id, req.tenant.organizationId, req.tenant.institutionId]
    );
    res.json({ metadata: metadata[0], values });
  } catch (error) { next(error); }
});

router.post('/meta_data/:id/values', requirePage('meta_data'), async (req, res, next) => {
  const code = text(req.body, 'code');
  const valueName = text(req.body, 'value_name');
  const sequenceOrder = Number(req.body.sequence_order);
  const valueId = String(req.body.value_id || '').trim();
  const returnPath = `/admin/pages/meta_data?values=${encodeURIComponent(req.params.id)}`;
  if (!code || code.length > 50 || !valueName || valueName.length > 100 ||
      !Number.isSafeInteger(sequenceOrder) || sequenceOrder < 0) {
    return redirectError(req, res, 'Enter a value code, name, and non-negative sequence order.', returnPath);
  }
  try {
    if (!await tenantRecordExists('meta_data', req.params.id, req.tenant)) {
      return res.status(404).render('error', { title: 'Meta data not found', message: 'The requested meta data could not be found.' });
    }
    if (valueId) {
      const [existing] = await pool.execute(
        `SELECT id FROM meta_data_values
         WHERE id = ? AND meta_data_id = ? AND organization_id = ? AND institution_id = ?`,
        [valueId, req.params.id, req.tenant.organizationId, req.tenant.institutionId]
      );
      if (!existing.length) return res.status(404).render('error', { title: 'Value not found', message: 'The requested meta data value could not be found.' });
      await pool.execute(
        `UPDATE meta_data_values SET code = ?, value_name = ?, sequence_order = ?, is_active = ?
         WHERE id = ? AND meta_data_id = ? AND organization_id = ? AND institution_id = ?`,
        [code, valueName, sequenceOrder, active(req.body), valueId, req.params.id, req.tenant.organizationId, req.tenant.institutionId]
      );
      req.flash('success', 'Meta data value updated.');
    } else {
      await pool.execute(
        `INSERT INTO meta_data_values
          (organization_id, institution_id, meta_data_id, code, value_name, sequence_order, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [req.tenant.organizationId, req.tenant.institutionId, req.params.id, code, valueName, sequenceOrder, active(req.body)]
      );
      req.flash('success', 'Meta data value added.');
    }
    res.redirect(returnPath);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return redirectError(req, res, 'That value code is already in use for this meta data.', returnPath);
    next(error);
  }
});

module.exports = router;
