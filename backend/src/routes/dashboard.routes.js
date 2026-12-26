import express from 'express';
import { protect } from '../middleware/auth.middleware.js';
import { getDashboard, recordAptitudeAttempt } from '../controllers/dashboard.controller.js';

const router = express.Router();
router.get('/', protect, getDashboard);
router.post('/aptitude-attempts', protect, recordAptitudeAttempt);
export default router;
