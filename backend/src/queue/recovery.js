import Submission from '../models/submission.model.js';
import logger from '../logger/index.js';
import { env } from '../config/env.js';

export async function recoverOrphanedSubmissions(queue) {
  const now = Date.now();
  const candidates = await Submission.find({ $or: [
    { status: 'QUEUED', createdAt: { $lt: new Date(now - 60000) } },
    { status: 'RUNNING', startedAt: { $lt: new Date(now - 3600000) } },
  ] }).select('_id status').limit(50).lean();

  for (const candidate of candidates) {
    try {
      const id = String(candidate._id);
      const existing = await queue.getJob(id);
      const state = existing ? await existing.getState() : null;
      if (['active', 'waiting', 'delayed', 'waiting-children'].includes(state)) continue;
      if (existing) await existing.remove();
      if (candidate.status === 'RUNNING') {
        const reset = await Submission.updateOne({ _id: candidate._id, status: 'RUNNING' },
          { $set: { status: 'QUEUED' } });
        if (!reset.modifiedCount) continue;
      }
      await queue.add('judge-submission', { submissionId: id }, {
        jobId: id, attempts: 2, backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: env.judgeCompletedJobRetention, removeOnFail: env.judgeFailedJobRetention,
      });
      logger.warn({ message: 'Recovered orphaned submission', submissionId: id });
    } catch (error) {
      logger.error({ message: 'Could not recover submission', submissionId: String(candidate._id), error: error.message });
    }
  }
}
