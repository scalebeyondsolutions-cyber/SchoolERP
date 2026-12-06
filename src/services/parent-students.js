function parentStudentQuery(whereClause) {
  return `
    SELECT DISTINCT s.id, s.student_code, s.first_name, s.last_name, s.image_path,
           title.value_name AS title, c.name AS class_name, section.name AS section_name
    FROM students s
    LEFT JOIN meta_data_values title
      ON title.id = s.title_value_id AND title.organization_id = s.organization_id
      AND title.institution_id = s.institution_id
    LEFT JOIN school_classes c
      ON c.id = s.class_id AND c.organization_id = s.organization_id
      AND c.institution_id = s.institution_id
    LEFT JOIN school_sections section
      ON section.id = s.section_id AND section.organization_id = s.organization_id
      AND section.institution_id = s.institution_id
    WHERE s.organization_id = ? AND s.institution_id = ?
      AND s.is_active = 1 AND s.is_parent_portal = 1
      AND EXISTS (
        SELECT 1
        FROM users account
        JOIN roles account_role
          ON account_role.id = account.role_id
          AND account_role.organization_id = account.organization_id
          AND account_role.institution_id = account.institution_id
        WHERE account.id = ? AND account.organization_id = s.organization_id
          AND account.institution_id = s.institution_id AND account.user_type = 'parent'
          AND account.is_active = 1 AND account_role.is_parent = 1
      )
      AND (
        s.parent_portal_user_id = ?
        OR EXISTS (
          SELECT 1
          FROM student_parents sp
          JOIN parents parent
            ON parent.id = sp.parent_id AND parent.organization_id = sp.organization_id
            AND parent.institution_id = sp.institution_id AND parent.is_active = 1
          WHERE sp.student_id = s.id AND sp.organization_id = s.organization_id
            AND sp.institution_id = s.institution_id AND parent.user_id = ?
        )
      )
      ${whereClause}
  `;
}

async function findLinkedStudent(pool, user, studentId) {
  if (!user || user.userType !== 'parent' || !user.organizationId || !user.institutionId) return null;
  const [students] = await pool.execute(
    `${parentStudentQuery('AND s.id = ?')} LIMIT 1`,
    [user.organizationId, user.institutionId, user.id, user.id, user.id, studentId]
  );
  return students[0] || null;
}

async function listLinkedStudents(pool, user) {
  if (!user || user.userType !== 'parent' || !user.organizationId || !user.institutionId) return [];
  const [students] = await pool.execute(
    `${parentStudentQuery('')} ORDER BY s.first_name, s.last_name, s.student_code`,
    [user.organizationId, user.institutionId, user.id, user.id, user.id]
  );
  return students;
}

module.exports = { findLinkedStudent, listLinkedStudents };
