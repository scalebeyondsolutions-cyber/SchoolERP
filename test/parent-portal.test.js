const test = require('node:test');
const assert = require('node:assert/strict');
const { findLinkedStudent, listLinkedStudents } = require('../src/services/parent-students');
const { getRoleLandingPath } = require('../src/services/role-landing-page');

const parentUser = {
  id: 12,
  userType: 'parent',
  organizationId: 3,
  institutionId: 8,
  roleId: 5
};

test('parent student lookups bind the signed-in user and tenant', async () => {
  const calls = [];
  const student = { id: 21, student_code: 'ST-21', first_name: 'Sample' };
  const pool = {
    async execute(sql, parameters) {
      calls.push({ sql, parameters });
      return [[student]];
    }
  };

  const listed = await listLinkedStudents(pool, parentUser);
  const selected = await findLinkedStudent(pool, parentUser, '21');

  assert.deepEqual(listed, [student]);
  assert.equal(selected, student);
  assert.deepEqual(calls[0].parameters, [3, 8, 12, 12, 12]);
  assert.deepEqual(calls[1].parameters, [3, 8, 12, 12, 12, '21']);
  assert.match(calls[0].sql, /s\.organization_id = \? AND s\.institution_id = \?/);
  assert.match(calls[0].sql, /s\.is_active = 1 AND s\.is_parent_portal = 1/);
  assert.match(calls[0].sql, /account\.is_active = 1 AND account_role\.is_parent = 1/);
});

test('non-parent accounts cannot query linked parent students', async () => {
  let queried = false;
  const pool = { async execute() { queried = true; return [[]]; } };
  const students = await listLinkedStudents(pool, { ...parentUser, userType: 'staff' });
  assert.deepEqual(students, []);
  assert.equal(queried, false);
});

test('role landing path only uses the role-selected route', async () => {
  let query = '';
  let parameters = [];
  const pool = {
    async execute(sql, values) {
      query = sql;
      parameters = values;
      return [[{ route: '/admin/pages/student_my_attendance' }]];
    }
  };
  const path = await getRoleLandingPath(pool, parentUser);
  assert.equal(path, '/admin/pages/student_my_attendance');
  assert.deepEqual(parameters, [5, 3, 8, 1, 8]);
  assert.match(query, /JOIN role_pages rp/);
  assert.match(query, /p\.id = r\.landing_page_id/);
  assert.match(query, /parent\.code = 'student_portal'/);
});
