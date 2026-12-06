const path = require('path');
const express = require('express');
const session = require('express-session');
const flash = require('connect-flash');
const helmet = require('helmet');
const morgan = require('morgan');
const pool = require('./db');
const storagePaths = require('./storage-paths');
const MySQLStore = require('./session-store');
const { attachUser, requireAuth, requireMaster, requireTenant } = require('./middleware/auth');
const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const parentRoutes = require('./routes/parent');
const { findLinkedStudent } = require('./services/parent-students');

const app = express();
if (process.env.VERCEL) app.set('trust proxy', 1);
const sessionStore = new MySQLStore(pool);

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(helmet({ contentSecurityPolicy: false }));
app.use(morgan('dev'));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/uploads', express.static(storagePaths.uploads));
app.use(session({
  name: 'schoolerp.sid',
  secret: process.env.SESSION_SECRET || 'development-only-change-me',
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 8 * 60 * 60 * 1000
  }
}));
app.use(flash());
app.use(attachUser);
app.use((req, res, next) => {
  res.locals.success = req.flash('success');
  res.locals.error = req.flash('error');
  next();
});
app.use(async (req, res, next) => {
  const user = req.session.user;
  res.locals.menuItems = [];
  res.locals.selectedStudent = null;
  if (!user) return next();
  try {
    let rows;
    if (user.userType === 'master') {
      [rows] = await pool.query(
        `SELECT id, code, name, parent_id, route FROM pages
         WHERE is_active = 1 AND code IN ('setup', 'organizations', 'institutions', 'modules')
         ORDER BY sort_order, name`
      );
    } else if (user.roleId) {
      [rows] = await pool.execute(
        `SELECT p.id, p.code, p.name, p.parent_id, p.route
         FROM role_pages rp
         JOIN pages p ON p.id = rp.page_id AND p.is_active = 1
         JOIN pages parent ON parent.id = p.parent_id
         JOIN roles r ON r.id = rp.role_id AND r.institution_id = ? AND r.organization_id = ?
         WHERE rp.role_id = ?
           AND (r.is_parent = 0 OR parent.code = 'student_portal')
           AND (
             parent.code = 'system_settings'
             OR EXISTS (
               SELECT 1 FROM module_pages mp
               JOIN modules m ON m.id = mp.module_id AND m.is_active = 1
               JOIN institution_modules im ON im.module_id = m.id AND im.institution_id = ?
               WHERE mp.page_id = p.id
             )
           )
         ORDER BY p.sort_order, p.name`,
        [user.institutionId, user.organizationId, user.roleId, user.institutionId]
      );
      const permittedParentIds = rows.map((row) => row.parent_id).filter(Boolean);
      if (permittedParentIds.length) {
        const placeholders = permittedParentIds.map(() => '?').join(',');
        const [parents] = await pool.execute(
          `SELECT id, code, name, parent_id, route FROM pages
           WHERE id IN (${placeholders}) AND is_active = 1 ORDER BY sort_order, name`,
          permittedParentIds
        );
        rows = [...parents, ...rows];
      }
    } else {
      rows = [];
    }
    res.locals.menuItems = rows;
    if (user.userType === 'parent' && user.activeStudentId) {
      const selectedStudent = await findLinkedStudent(pool, user, user.activeStudentId);
      if (selectedStudent) res.locals.selectedStudent = selectedStudent;
      else delete user.activeStudentId;
    }
    next();
  } catch (error) {
    next(error);
  }
});

app.get('/', (req, res) => res.redirect(
  req.session.user
    ? req.session.user.userType === 'parent' ? '/parent/students' : '/dashboard'
    : '/login'
));
app.use(authRoutes);
app.get('/dashboard', requireAuth, async (req, res, next) => {
  try {
    if (req.session.user.userType === 'parent' && !res.locals.selectedStudent) {
      return res.redirect('/parent/students');
    }
    let counts = {};
    if (req.session.user.userType === 'master') {
      const [[organizations]] = await pool.query('SELECT COUNT(*) AS count FROM organizations');
      const [[institutions]] = await pool.query('SELECT COUNT(*) AS count FROM institutions');
      counts = { organizations: organizations.count, institutions: institutions.count };
    } else {
      const [[roles]] = await pool.execute(
        'SELECT COUNT(*) AS count FROM roles WHERE institution_id = ?',
        [req.session.user.institutionId]
      );
      counts = { roles: roles.count };
    }
    res.render('dashboard', { title: 'Dashboard', counts });
  } catch (error) {
    next(error);
  }
});
app.use('/parent', requireAuth, requireTenant, parentRoutes);
app.use('/admin', requireAuth, adminRoutes);
app.use('/tenant', requireAuth, requireTenant, (req, res) => res.redirect('/admin/roles'));
app.get('/logout', (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie('schoolerp.sid');
    res.redirect('/login');
  });
});
app.use((req, res) => res.status(404).render('error', { title: 'Not found', message: 'Page not found.' }));
app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  res.status(500).render('error', {
    title: 'Something went wrong',
    message: 'The request could not be completed. Please try again.'
  });
});

module.exports = app;
