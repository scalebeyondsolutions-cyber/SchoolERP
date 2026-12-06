const pool = require('../db');

function attachUser(req, res, next) {
  res.locals.currentUser = req.session.user || null;
  next();
}

function requireAuth(req, res, next) {
  if (!req.session.user) return res.redirect('/login');
  next();
}

function requireMaster(req, res, next) {
  if (req.session.user?.userType !== 'master') {
    req.flash('error', 'This area is only available to the master administrator.');
    return res.redirect('/dashboard');
  }
  next();
}

async function requireTenant(req, res, next) {
  const user = req.session.user;
  if (!user || user.userType === 'master' || !user.organizationId || !user.institutionId) {
    req.flash('error', 'An active institution account is required.');
    return res.redirect('/login');
  }
  try {
    const [rows] = await pool.execute(
      `SELECT i.id
       FROM institutions i
       JOIN organizations o ON o.id = i.organization_id
       WHERE i.id = ? AND i.organization_id = ? AND i.is_active = 1 AND o.is_active = 1`,
      [user.institutionId, user.organizationId]
    );
    if (!rows.length) {
      req.session.destroy(() => {});
      return res.redirect('/login');
    }
    req.tenant = { organizationId: user.organizationId, institutionId: user.institutionId };
    next();
  } catch (error) {
    next(error);
  }
}

function requirePage(pageCode) {
  return checkPageAccess(() => pageCode);
}

function requirePageFromParam(paramName) {
  return checkPageAccess((req) => req.params[paramName]);
}

function checkPageAccess(resolvePageCode) {
  return async (req, res, next) => {
    try {
      const user = req.session.user;
      const pageCode = resolvePageCode(req);
      if (!user || user.userType === 'master' || !user.roleId) {
        return res.status(403).render('error', { title: 'Access denied', message: 'You do not have access to this page.' });
      }
      const [rows] = await pool.execute(
        `SELECT rp.page_id
         FROM role_pages rp
         JOIN pages p ON p.id = rp.page_id AND p.code = ? AND p.is_active = 1
         JOIN pages parent ON parent.id = p.parent_id
         JOIN roles r ON r.id = rp.role_id AND r.institution_id = ? AND r.organization_id = ?
         WHERE rp.role_id = ?
           AND (? = 0 OR r.is_parent = 1)
           AND (r.is_parent = 0 OR parent.code = 'student_portal')
           AND (
             parent.code = 'system_settings'
             OR EXISTS (
               SELECT 1 FROM module_pages mp
               JOIN modules m ON m.id = mp.module_id AND m.is_active = 1
               JOIN institution_modules im ON im.module_id = m.id AND im.institution_id = ?
               WHERE mp.page_id = p.id
             )
           )`,
        [
          pageCode, user.institutionId, user.organizationId, user.roleId,
          user.userType === 'parent' ? 1 : 0, user.institutionId
        ]
      );
      if (!rows.length) {
        return res.status(403).render('error', { title: 'Access denied', message: 'Your role does not allow access to this page.' });
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

module.exports = { attachUser, requireAuth, requireMaster, requireTenant, requirePage, requirePageFromParam };
