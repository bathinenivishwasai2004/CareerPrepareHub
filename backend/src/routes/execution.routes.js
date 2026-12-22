import express from 'express';

import { debugCode, getSubmissionResult, runCode, submitCode } from '../controllers/execution.controller.js';
import { optionalAuth } from '../middleware/auth.middleware.js';
import { judgeHealth, localJudge } from '../queue/queues.js';

const router = express.Router();

router.get('/judge/health', async (_req, res) => {
  const status = await judgeHealth();
  res.set('Cache-Control', 'no-store').status(status.worker ? 200 : 503).json(status);
});

async function requireJudge(_req, res, next) {
  if (localJudge() || (await judgeHealth()).worker) return next();
  return res.status(503).json({
    success: false, code: 'JUDGE_UNAVAILABLE',
    message: 'The code judge is offline. Your code was not queued. Please try again later.',
  });
}

router.post('/run', optionalAuth, requireJudge, runCode);
router.post('/submit', optionalAuth, requireJudge, submitCode);
router.post('/debug', optionalAuth, debugCode);
router.get('/submissions/:submissionId', optionalAuth, getSubmissionResult);

export default router;
