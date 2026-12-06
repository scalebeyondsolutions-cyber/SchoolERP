const path = require('path');

const storageRoot = process.env.VERCEL
  ? path.join('/tmp', 'schoolerp')
  : path.join(__dirname, '..');

module.exports = {
  uploads: path.join(storageRoot, 'uploads'),
  staffImages: path.join(storageRoot, 'storage', 'staff-images'),
  studentImages: path.join(storageRoot, 'storage', 'student-images')
};
