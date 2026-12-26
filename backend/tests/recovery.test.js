import { jest } from '@jest/globals';
import Submission from '../src/models/submission.model.js';
import { recoverOrphanedSubmissions } from '../src/queue/recovery.js';

afterEach(() => jest.restoreAllMocks());

test('orphaned queued submission is re-enqueued without creating another MongoDB document', async () => {
  const id = '507f1f77bcf86cd799439011';
  jest.spyOn(Submission, 'find').mockReturnValue({ select: () => ({ limit: () => ({ lean: async () => [{ _id: id, status: 'QUEUED' }] }) }) });
  const queue = { getJob: jest.fn().mockResolvedValue(null), add: jest.fn().mockResolvedValue({ id }) };
  await recoverOrphanedSubmissions(queue);
  expect(queue.add).toHaveBeenCalledWith('judge-submission', { submissionId: id }, expect.objectContaining({ jobId: id }));
  expect(queue.add).toHaveBeenCalledTimes(1);
});
