const express = require('express');
const path = require('path');
const storagePaths = require('../storage-paths');
const pool = require('../db');
const { findLinkedStudent, listLinkedStudents } = require('../services/parent-students');
const { getRoleLandingPath } = require('../services/role-landing-page');

const router = express.Router();
const imageDirectory = storagePaths.studentImages;

function requireParentAccount(req, res, next) {
  if (req.session.user.userType !== 'parent' || !req.session.user.roleIsParent) {
    return res.status(403).render('error', {
      title: 'Access denied',
      message: 'A parent portal account with a role marked Is Parent is required.'
    });
  }
  next();
}

router.get('/students', requireParentAccount, async (req, res, next) => {
  try {
    delete req.session.user.activeStudentId;
    res.locals.selectedStudent = null;
    const students = await listLinkedStudents(pool, req.session.user);
    res.render('parent/students', { title: 'Select a Student', students });
  } catch (error) {
    next(error);
  }
});

router.post('/students/:id/select', requireParentAccount, async (req, res, next) => {
  try {
    const student = await findLinkedStudent(pool, req.session.user, req.params.id);
    if (!student) {
      return res.status(404).render('error', {
        title: 'Student not found',
        message: 'This student is not available in your parent portal.'
      });
    }
    req.session.user.activeStudentId = student.id;
    const landingPath = await getRoleLandingPath(pool, req.session.user);
    req.session.save((error) => {
      if (error) return next(error);
      res.redirect(landingPath);
    });
  } catch (error) {
    next(error);
  }
});

router.get('/students/:id/image', requireParentAccount, async (req, res, next) => {
  try {
    const student = await findLinkedStudent(pool, req.session.user, req.params.id);
    if (!student || !student.image_path || path.basename(student.image_path) !== student.image_path) {
      return res.status(404).render('error', {
        title: 'Image not found',
        message: 'The requested student image could not be found.'
      });
    }
    res.set('Cache-Control', 'private, no-store');
    res.sendFile(path.join(imageDirectory, student.image_path), (error) => {
      if (error && !res.headersSent) next(error);
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
