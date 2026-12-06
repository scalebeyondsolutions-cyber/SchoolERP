const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../db');
const { getRoleLandingPath } = require('../services/role-landing-page');

const router = express.Router();

router.get('/login', (req, res) => {
  if (req.session.user) {
    return res.redirect(req.session.user.userType === 'parent' ? '/parent/students' : '/dashboard');
  }
  res.render('login', { title: 'Sign in' });
});

router.post('/login', async (req, res, next) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  if (!username || !password) {
    req.flash('error', 'Enter your login ID and password.');
    return res.redirect('/login');
  }
  try {
    const [users] = await pool.execute(
      `SELECT u.id, u.username, u.password_hash, u.user_type, u.organization_id,
              u.institution_id, u.role_id, u.display_name, u.is_active,
              o.is_active AS organization_active, i.is_active AS institution_active,
              i.name AS institution_name, r.is_parent AS role_is_parent
       FROM users u
       LEFT JOIN organizations o ON o.id = u.organization_id
       LEFT JOIN institutions i ON i.id = u.institution_id
       LEFT JOIN roles r
         ON r.id = u.role_id AND r.organization_id = u.organization_id AND r.institution_id = u.institution_id
       WHERE u.username = ? LIMIT 1`,
      [username]
    );
    const user = users[0];
    if (!user || !user.is_active || !(await bcrypt.compare(password, user.password_hash))) {
      req.flash('error', 'Invalid login ID or password.');
      return res.redirect('/login');
    }
    if (user.user_type === 'institution' &&
        (!user.organization_id || !user.institution_id || !user.organization_active || !user.institution_active)) {
      req.flash('error', 'This institution account is inactive or is not configured correctly.');
      return res.redirect('/login');
    }
    if (user.user_type === 'parent' && !user.role_is_parent) {
      req.flash('error', 'This parent account must be assigned a role marked Is Parent.');
      return res.redirect('/login');
    }
    const sessionUser = {
      id: user.id,
      username: user.username,
      userType: user.user_type,
      organizationId: user.organization_id,
      institutionId: user.institution_id,
      roleId: user.role_id,
      roleIsParent: Boolean(user.role_is_parent),
      displayName: user.display_name,
      institutionName: user.institution_name || null
    };
    const destination = user.user_type === 'parent'
      ? '/parent/students'
      : await getRoleLandingPath(pool, sessionUser);
    req.session.regenerate((error) => {
      if (error) return next(error);
      req.session.user = sessionUser;
      req.session.cookie.maxAge = req.body.remember === '1'
        ? 30 * 24 * 60 * 60 * 1000
        : 8 * 60 * 60 * 1000;
      req.session.save((saveError) => {
        if (saveError) return next(saveError);
        res.redirect(destination);
      });
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
