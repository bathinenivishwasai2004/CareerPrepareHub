import express from 'express';
import { protect } from '../middleware/auth.middleware.js';
import { getDashboard, recordAptitudeAttempt, getCodingSolved, setCodingSolved } from '../controllers/dashboard.controller.js';

const router = express.Router();
router.get('/', protect, getDashboard);
router.post('/aptitude-attempts', protect, recordAptitudeAttempt);
router.get('/coding/:questionId/solved', protect, getCodingSolved);
router.put('/coding/:questionId/solved', protect, setCodingSolved);
export default router;
