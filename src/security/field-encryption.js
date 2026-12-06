const crypto = require('crypto');

function getEncryptionKey() {
  const configuredKey = process.env.PERSONAL_DATA_ENCRYPTION_KEY || '';
  if (!/^[\da-f]{64}$/i.test(configuredKey)) {
    const error = new Error('PERSONAL_DATA_ENCRYPTION_KEY must be 64 hexadecimal characters.');
    error.code = 'PERSONAL_DATA_ENCRYPTION_KEY_INVALID';
    throw error;
  }
  return Buffer.from(configuredKey, 'hex');
}

function encryptField(value) {
  const text = String(value || '').trim();
  if (!text) return null;

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${ciphertext.toString('base64')}`;
}

function decryptField(value) {
  if (!value) return '';
  const [version, encodedIv, encodedTag, encodedCiphertext] = String(value).split(':');
  if (version !== 'v1' || !encodedIv || !encodedTag || !encodedCiphertext) {
    throw new Error('Stored personal data has an invalid encrypted format.');
  }
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getEncryptionKey(),
    Buffer.from(encodedIv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(encodedTag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(encodedCiphertext, 'base64')),
    decipher.final()
  ]).toString('utf8');
}

module.exports = { encryptField, decryptField };
