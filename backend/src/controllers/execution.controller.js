import { checkCodingAccess } from '../services/question.service.js';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import asyncHandler from '../middleware/asyncHandler.middleware.js';
import { ApiError } from '../middleware/error.middleware.js';
import logger from '../logger/index.js';
import Submission from '../models/submission.model.js';
import { enqueueRun, enqueueSubmission } from '../queue/queues.js';
import { createRun, getRun, updateRun } from '../queue/runStore.js';
import { reserveJudgeSlot, releaseJudgeSlot } from '../middleware/judgeLimit.middleware.js';
import { buildSubmissionPayload, judgeSubmissionById } from '../services/execution/orchestrator.service.js';
import { diagnoseAndFix } from '../services/debugEngine.service.js';
import { sendPaginated, sendSuccess } from '../utils/apiResponse.js';

const ensureCode = (code) => {
  if (typeof code !== 'string' || !code.trim()) {
    throw new ApiError('Code is required', 400, 'CODE_REQUIRED');
  }
  if (Buffer.byteLength(code, 'utf8') > 65536) {
    throw new ApiError('Code must be 64 KB or less', 413, 'CODE_TOO_LARGE');
  }
};

const ensureLanguage = language => {
  const normalized = String(language || '').trim().toLowerCase();
  if (!['java', 'python', 'c', 'cpp', 'javascript'].includes(normalized)) {
    throw new ApiError('Unsupported programming language', 400, 'INVALID_LANGUAGE');
  }
  return normalized;
};
const publicSubmissionDetail = submission => {
  const { idempotencyKey: _key, requestFingerprint: _fingerprint,
    reservationId: _reservation, queueJobId: _queueJobId, ...detail } = submission;
  return detail;
};

export const runCode = asyncHandler(async (req, res) => {
  const { code, language, input = '', problemId = null } = req.body || {};
  ensureCode(code);
  const selectedLanguage = ensureLanguage(language);
  if (!problemId || !mongoose.isValidObjectId(problemId)) throw new ApiError('Valid problemId is required', 400, 'INVALID_PROBLEM_ID');
  if (typeof input !== 'string' || Buffer.byteLength(input, 'utf8') > 8192) {
    throw new ApiError('Custom input must be 8 KB or less', 413, 'INPUT_TOO_LARGE');
  }
  if (problemId) await checkCodingAccess(problemId, req.user);
  const userId = String(req.user.id);
  const reservationId = await reserveJudgeSlot(userId);
  let runId;
  try {
    runId = await createRun({
    userId, reservationId, problemId,
    language: selectedLanguage,
    sourceCode: code,
    mode: 'run',
    customInput: input,
    });
  } catch (error) {
    await releaseJudgeSlot(userId, reservationId);
    throw error;
  }
  try {
    await enqueueRun(runId);
  } catch (error) {
    await updateRun(runId, { status: 'System Error', sourceCode: undefined, runtimeError: 'Judge unavailable' }, true);
    await releaseJudgeSlot(userId, reservationId);
    throw error;
  }
  return sendSuccess(res, {
    statusCode: 202,
    message: 'Run request queued successfully',
    data: { runId, status: 'QUEUED' },
  });
});

export const getRunResult = asyncHandler(async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.runId)) throw new ApiError('Invalid run ID', 400);
  const record = await getRun(req.params.runId);
  if (!record) throw new ApiError('Run expired or not found', 404, 'RUN_NOT_FOUND');
  if (record.userId !== String(req.user.id)) throw new ApiError('Access denied', 403, 'FORBIDDEN');
  const { sourceCode: _sourceCode, userId: _userId, ...result } = record;
  return sendSuccess(res, { data: result });
});

export const submitCode = asyncHandler(async (req, res) => {
  const { code, language, problemId } = req.body || {};
  ensureCode(code);
  const selectedLanguage = ensureLanguage(language);
  if (problemId) await checkCodingAccess(problemId, req.user);

  if (!problemId) {
    throw new ApiError('problemId is required', 400, 'PROBLEM_ID_REQUIRED');
  }

  const userId = req.user?.id || req.user?._id || null;
  const idempotencyKey = req.get('Idempotency-Key') || undefined;
  if (idempotencyKey && !/^[a-zA-Z0-9_-]{8,128}$/.test(idempotencyKey)) {
    throw new ApiError('Invalid idempotency key', 400, 'INVALID_IDEMPOTENCY_KEY');
  }
  const requestFingerprint = crypto.createHash('sha256').update(JSON.stringify({ problemId, language: selectedLanguage, code })).digest('hex');
  if (idempotencyKey) {
    const existing = await Submission.findOne({ userId, idempotencyKey }).lean();
    if (existing) {
      if (existing.requestFingerprint !== requestFingerprint) throw new ApiError('Idempotency key reused for different code', 409, 'IDEMPOTENCY_CONFLICT');
      const pending = ['QUEUED', 'RUNNING'].includes(existing.status);
      return sendSuccess(res, { statusCode: pending ? 202 : 200,
        data: pending ? { submissionId: existing._id, status: existing.status } : publicSubmissionDetail(existing) });
    }
  }
  const reservationId = await reserveJudgeSlot(String(userId));

  let submission;
  try {
    submission = await buildSubmissionPayload({
    userId,
    problemId,
    language: selectedLanguage,
    sourceCode: code,
    mode: 'submit',
    idempotencyKey, requestFingerprint, reservationId,
    });
  } catch (error) {
    await releaseJudgeSlot(String(userId), reservationId);
    if (error.code !== 11000 || !idempotencyKey) throw error;
    const existing = await Submission.findOne({ userId, idempotencyKey }).lean();
    if (!existing || existing.requestFingerprint !== requestFingerprint) throw new ApiError('Idempotency conflict', 409, 'IDEMPOTENCY_CONFLICT');
    const pending = ['QUEUED', 'RUNNING'].includes(existing.status);
    return sendSuccess(res, { statusCode: pending ? 202 : 200,
      data: pending ? { submissionId: existing._id, status: existing.status } : publicSubmissionDetail(existing) });
  }

  let job;
  try {
    job = await enqueueSubmission(submission._id);
  } catch (error) {
    await releaseJudgeSlot(String(userId), reservationId);
    throw error;
  }
  submission.queueJobId = String(job.id);
  await submission.save();

  if (String(job.id).startsWith('local-')) {
    try { await judgeSubmissionById(submission._id); }
    finally { await releaseJudgeSlot(String(userId), reservationId); }
    const updatedSubmission = await Submission.findById(submission._id).lean();
    return sendSuccess(res, {
      statusCode: 200,
      message: 'Submission executed in local fallback mode',
      data: publicSubmissionDetail(updatedSubmission),
    });
  }

  return sendSuccess(res, {
    statusCode: 202,
    message: 'Submission queued successfully',
    data: {
      submissionId: submission._id,
      queueJobId: submission.queueJobId,
      status: submission.status,
    },
  });
});

export const getSubmissionResult = asyncHandler(async (req, res) => {
  const { submissionId } = req.params;
  if (!/^[a-f0-9]{24}$/i.test(submissionId)) throw new ApiError('Invalid submission ID', 400);
  const submission = await Submission.findById(submissionId).lean();

  if (!submission) {
    throw new ApiError('Submission not found', 404, 'SUBMISSION_NOT_FOUND');
  }

  // ── Ownership Check ───────────────────────────────────────────────
  const currentUserId = req.user?.id || req.user?._id || null;
  if (!submission.userId || !currentUserId || String(submission.userId) !== String(currentUserId)) {
    throw new ApiError('Access denied to this submission', 403, 'FORBIDDEN');
  }

  logger.info({ message: 'Fetched submission result', submissionId: String(submissionId), status: submission.status });

  return sendSuccess(res, {
    message: 'Submission fetched successfully',
    data: publicSubmissionDetail(submission),
  });
});

const historyPage = async (req, res, filters) => {
  const page = Math.min(Math.max(Number.parseInt(req.query.page, 10) || 1, 1), 10000);
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 20, 1), 50);
  const [items, total] = await Promise.all([
    Submission.find(filters)
      .select('_id problemId language status runtimeMs memoryMb passedTests totalTests createdAt finishedAt')
      .sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Submission.countDocuments(filters),
  ]);
  return sendPaginated(res, { data: items, total, page, limit });
};

export const getMySubmissions = asyncHandler(async (req, res) =>
  historyPage(req, res, { userId: req.user.id, mode: 'submit' }));

export const getQuestionSubmissions = asyncHandler(async (req, res) => {
  const { problemId } = req.params;
  if (!mongoose.isValidObjectId(problemId)) throw new ApiError('Invalid problem ID', 400, 'INVALID_PROBLEM_ID');
  return historyPage(req, res, { userId: req.user.id, problemId, mode: 'submit' });
});

export const getLatestAcceptedSubmission = asyncHandler(async (req, res) => {
  const { problemId } = req.params;
  if (!mongoose.isValidObjectId(problemId)) throw new ApiError('Invalid problem ID', 400, 'INVALID_PROBLEM_ID');
  const submission = await Submission.findOne({ userId: req.user.id, problemId, mode: 'submit', status: 'Accepted' })
    .sort({ createdAt: -1, _id: -1 }).lean();
  if (!submission) throw new ApiError('Accepted solution not found', 404, 'SUBMISSION_NOT_FOUND');
  return sendSuccess(res, { data: publicSubmissionDetail(submission) });
});

export const debugCode = asyncHandler(async (req, res) => {
  const {
    code = '',
    language = '',
    stdin = '',
    expected_output: expectedOutput = '',
    actual_output: actualOutput = '',
    execution_result: executionResult = '',
    error_log: errorLog = '',
    status = '',
  } = req.body || {};

  if (!String(code).trim()) {
    throw new ApiError('Code is required for debugging', 400, 'CODE_REQUIRED');
  }

  if (!String(status).trim() && !String(errorLog).trim()) {
    throw new ApiError('Error status or error_log is required for debugging', 400, 'ERROR_CONTEXT_REQUIRED');
  }

  logger.info({
    message: 'Debug request received',
    language: String(language).trim().toLowerCase(),
    status,
    hasErrorLog: Boolean(errorLog),
  });

  const diagnosis = diagnoseAndFix({
    language,
    code,
    stdin,
    expectedOutput,
    actualOutput,
    executionResult,
    errorLog,
    status,
  });

  return sendSuccess(res, {
    message: 'Diagnosis completed successfully',
    data: diagnosis,
  });
});
