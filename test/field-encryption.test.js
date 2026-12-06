const test = require('node:test');
const assert = require('node:assert/strict');
const { encryptField, decryptField } = require('../src/security/field-encryption');

test('encrypts and decrypts sensitive staff fields', () => {
  const previousKey = process.env.PERSONAL_DATA_ENCRYPTION_KEY;
  process.env.PERSONAL_DATA_ENCRYPTION_KEY = 'a'.repeat(64);
  try {
    const encrypted = encryptField('1234-5678');
    assert.notEqual(encrypted, '1234-5678');
    assert.equal(decryptField(encrypted), '1234-5678');
    assert.equal(encryptField(''), null);
    assert.equal(decryptField(null), '');
  } finally {
    if (previousKey === undefined) delete process.env.PERSONAL_DATA_ENCRYPTION_KEY;
    else process.env.PERSONAL_DATA_ENCRYPTION_KEY = previousKey;
  }
});

test('requires a valid key before encrypting sensitive data', () => {
  const previousKey = process.env.PERSONAL_DATA_ENCRYPTION_KEY;
  delete process.env.PERSONAL_DATA_ENCRYPTION_KEY;
  try {
    assert.throws(() => encryptField('1234'), { code: 'PERSONAL_DATA_ENCRYPTION_KEY_INVALID' });
  } finally {
    if (previousKey !== undefined) process.env.PERSONAL_DATA_ENCRYPTION_KEY = previousKey;
  }
});
