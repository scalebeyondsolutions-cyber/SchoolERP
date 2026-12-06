async function getRoleLandingPath(pool, user) {
  if (!user || user.userType === 'master' || !user.roleId) return '/dashboard';
  const [pages] = await pool.execute(
    `SELECT p.route
     FROM roles r
     JOIN role_pages rp ON rp.role_id = r.id
     JOIN pages p ON p.id = rp.page_id AND p.id = r.landing_page_id
     JOIN pages parent ON parent.id = p.parent_id
     WHERE r.id = ? AND r.organization_id = ? AND r.institution_id = ?
       AND p.is_active = 1 AND p.route IS NOT NULL
       AND (? = 0 OR r.is_parent = 1)
       AND (r.is_parent = 0 OR parent.code = 'student_portal')
       AND (
         parent.code = 'system_settings'
         OR EXISTS (
           SELECT 1
           FROM module_pages mp
           JOIN modules m ON m.id = mp.module_id AND m.is_active = 1
           JOIN institution_modules im ON im.module_id = m.id AND im.institution_id = ?
           WHERE mp.page_id = p.id
         )
       )
     LIMIT 1`,
    [user.roleId, user.organizationId, user.institutionId, user.userType === 'parent' ? 1 : 0, user.institutionId]
  );
  return pages[0] ? pages[0].route : '/dashboard';
}

module.exports = { getRoleLandingPath };
