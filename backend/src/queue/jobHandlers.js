import logger from '../logger/index.js';
import { judgeSubmissionById, judgeRunPayload } from '../services/execution/orchestrator.service.js';
import { getRun, updateRun } from './runStore.js';
import Submission from '../models/submission.model.js';
import { releaseJudgeSlot } from '../middleware/judgeLimit.middleware.js';

export const handleSubmissionJob = async (job) => {
  if (job?.name === 'judge-run') {
    const runId = String(job?.data?.runId || '');
    const record = await getRun(runId);
    if (!record) throw new Error('Temporary run expired before processing');
    if (!['QUEUED', 'RUNNING'].includes(record.status)) return { status: record.status };
    await updateRun(runId, { status: 'RUNNING' });
    try {
      const result = await judgeRunPayload(record);
      await updateRun(runId, {
        status: result.status, runtimeMs: result.runtimeMs, memoryMb: result.memoryMb,
        stdout: result.stdout, stderr: result.stderr, compileError: result.compileError,
        runtimeError: result.runtimeError, perTestResults: result.perTestResults,
        customInput: result.customInput, finishedAt: new Date().toISOString(),
        sourceCode: undefined,
      }, true);
      return { status: result.status };
    } catch (error) {
      await updateRun(runId, { status: 'System Error', runtimeError: 'Judge execution failed',
        sourceCode: undefined, finishedAt: new Date().toISOString() }, true);
      throw error;
    } finally {
      await releaseJudgeSlot(record.userId, record.reservationId);
    }
  }
  const submissionId = String(job?.data?.submissionId || '');
  logger.info({ message: 'Started submission job', submissionId, jobId: String(job.id) });

  try {
    const result = await judgeSubmissionById(submissionId);
    logger.info({
      message: 'Completed submission job',
      submissionId,
      jobId: String(job.id),
      finalStatus: result?.status,
    });
    return { status: result.status };
  } catch (error) {
    logger.error({
      message: 'Submission job failed',
      submissionId,
      jobId: String(job.id),
      error: error.message,
      stack: error.stack,
    });
    throw error;
  } finally {
    const submission = await Submission.findById(submissionId).select('userId reservationId').lean();
    if (submission) await releaseJudgeSlot(String(submission.userId), submission.reservationId);
  }
};
