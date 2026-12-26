import { jest } from '@jest/globals';

const checkCodingAccess = jest.fn().mockResolvedValue(undefined);
const createRun = jest.fn().mockResolvedValue('11111111-1111-4111-8111-111111111111');
const enqueueRun = jest.fn().mockResolvedValue({ id: 'run-job' });
const enqueueSubmission = jest.fn().mockResolvedValue({ id: 'submit-job' });
const reserveJudgeSlot = jest.fn().mockResolvedValue('slot-1');
const releaseJudgeSlot = jest.fn().mockResolvedValue(undefined);
const buildSubmissionPayload = jest.fn();
const findOne = jest.fn();
const findById = jest.fn();

jest.unstable_mockModule('../src/services/question.service.js', () => ({ checkCodingAccess }));
jest.unstable_mockModule('../src/queue/queues.js', () => ({ enqueueRun, enqueueSubmission }));
jest.unstable_mockModule('../src/queue/runStore.js', () => ({ createRun, getRun: jest.fn(), updateRun: jest.fn() }));
jest.unstable_mockModule('../src/middleware/judgeLimit.middleware.js', () => ({ reserveJudgeSlot, releaseJudgeSlot }));
jest.unstable_mockModule('../src/services/execution/orchestrator.service.js', () => ({
  buildSubmissionPayload, judgeSubmissionById: jest.fn(),
}));
jest.unstable_mockModule('../src/models/submission.model.js', () => ({ default: { findOne, findById } }));

const { runCode, submitCode, getSubmissionResult } = await import('../src/controllers/execution.controller.js');
const problemId = '507f1f77bcf86cd799439011';
const userId = '507f1f77bcf86cd799439012';
const response = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });
const invoke = async (handler, req) => {
  const res = response();
  let error;
  await handler(req, res, err => { error = err; });
  return { res, error };
};

beforeEach(() => {
  jest.clearAllMocks();
  findOne.mockReturnValue({ lean: async () => null });
  buildSubmissionPayload.mockResolvedValue({ _id: '507f1f77bcf86cd799439013', status: 'QUEUED', save: jest.fn() });
});

test('Run creates only temporary Redis state and a queue job', async () => {
  const { res, error } = await invoke(runCode, { user: { id: userId }, body: {
    code: 'print(1)', language: 'python', input: '1', problemId,
  } });
  expect(error).toBeUndefined();
  expect(res.status).toHaveBeenCalledWith(202);
  expect(createRun).toHaveBeenCalledWith(expect.objectContaining({ userId, sourceCode: 'print(1)', problemId }));
  expect(enqueueRun).toHaveBeenCalledTimes(1);
  expect(buildSubmissionPayload).not.toHaveBeenCalled();
});

test('Submit retains a repeated idempotency key without creating another document', async () => {
  const req = { user: { id: userId }, body: { code: 'print(1)', language: 'python', problemId },
    get: () => 'stable-key-123' };
  const first = await invoke(submitCode, req);
  expect(first.error).toBeUndefined();
  expect(buildSubmissionPayload).toHaveBeenCalledTimes(1);
  const fingerprint = buildSubmissionPayload.mock.calls[0][0].requestFingerprint;
  findOne.mockReturnValue({ lean: async () => ({ _id: '507f1f77bcf86cd799439013', status: 'QUEUED', requestFingerprint: fingerprint }) });
  const retry = await invoke(submitCode, req);
  expect(retry.error).toBeUndefined();
  expect(retry.res.status).toHaveBeenCalledWith(202);
  expect(buildSubmissionPayload).toHaveBeenCalledTimes(1);
});

test('submission detail rejects records without an owner', async () => {
  findById.mockReturnValue({ lean: async () => ({ userId: null, sourceCode: 'private' }) });
  const { error } = await invoke(getSubmissionResult, { user: { id: userId }, params: { submissionId: problemId } });
  expect(error?.statusCode).toBe(403);
});
