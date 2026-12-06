const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const ejs = require('ejs');

test('error page renders when session middleware has not set currentUser', async () => {
  const html = await ejs.renderFile(path.join(__dirname, '..', 'src', 'views', 'error.ejs'), {
    title: 'Something went wrong',
    message: 'The request could not be completed. Please try again.'
  });

  assert.match(html, /href="\/login"/);
  assert.doesNotMatch(html, /currentUser is not defined/);
});
