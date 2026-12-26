import express from 'express';

import { debugCode, getRunResult, getSubmissionResult, getMySubmissions, getQuestionSubmissions, getLatestAcceptedSubmission, runCode, submitCode } from '../controllers/execution.controller.js';
import { optionalAuth, protect } from '../middleware/auth.middleware.js';
import { judgeHealth, localJudge } from '../queue/queues.js';
import { judgeRateLimit } from '../middleware/judgeLimit.middleware.js';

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

async function requireRunJudge(_req, res, next) {
  if (process.env.REDIS_URL && (await judgeHealth()).worker) return next();
  return res.status(503).json({ success: false, code: 'JUDGE_UNAVAILABLE',
    message: 'Temporary code runs require the Redis judge worker.' });
}

router.post('/run', protect, (_req, res) => res.status(410).json({ success: false, message: 'Code execution is no longer available.' }));
router.get('/runs/:runId', protect, getRunResult);
router.post('/submit', protect, (_req, res) => res.status(410).json({ success: false, message: 'Code submission is no longer available.' }));
router.post('/debug', optionalAuth, debugCode);
router.get('/submissions/me', protect, getMySubmissions);
router.get('/submissions/question/:problemId/latest-accepted', protect, getLatestAcceptedSubmission);
router.get('/submissions/question/:problemId', protect, getQuestionSubmissions);
router.get('/submissions/:submissionId', protect, getSubmissionResult);

export default router;
