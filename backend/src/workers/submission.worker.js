import { env } from '../config/env.js';
import logger from '../logger/index.js';
import connectDB from '../config/db.js';
import { createConnection, heartbeatKey } from '../queue/queues.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { handleSubmissionJob } from '../queue/jobHandlers.js';
import { recoverOrphanedSubmissions } from '../queue/recovery.js';
import Submission from '../models/submission.model.js';
import { getRun, updateRun } from '../queue/runStore.js';

let worker = null;
let heartbeat;
let recoveryTimer;
let recoveryQueue;
const docker = promisify(execFile);

const startWorker = async () => {
  if (!process.env.REDIS_URL) throw new Error('Worker requires REDIS_URL');
  await docker('docker', ['image', 'inspect', '--format', '{{.Id}}',
    env.judgeImageJava, env.judgeImagePython, env.judgeImageCpp, env.judgeImageJavascript], { timeout: 10000 });
  await connectDB();
  const { Worker, Queue } = await import('bullmq');
  const connection = createConnection(true);
  recoveryQueue = new Queue(env.judgeQueueName, { connection });
  worker = new Worker(env.judgeQueueName, handleSubmissionJob, {
    connection,
    concurrency: env.judgeWorkerConcurrency,
  });

  worker.on('completed', (job, result) => {
    logger.info({
      message: 'Worker completed submission job',
      jobId: String(job.id),
      submissionId: String(job.data?.submissionId || ''),
      resultStatus: result?.status,
    });
  });

  worker.on('failed', async (job, error) => {
    logger.error({
      message: 'Worker failed submission job',
      jobId: String(job?.id || ''),
      submissionId: String(job?.data?.submissionId || ''),
      error: error.message,
    });
    if (!job || job.attemptsMade < (job.opts.attempts || 1)) return;
    if (job.name === 'judge-run') {
      const run = await getRun(String(job.data?.runId || '')).catch(() => null);
      if (run && ['QUEUED', 'RUNNING'].includes(run.status)) {
        await updateRun(String(job.data.runId), { status: 'System Error', sourceCode: undefined,
          runtimeError: 'Judge stopped before completing the run' }, true).catch(() => {});
      }
    } else {
      await Submission.updateOne({ _id: job.data?.submissionId, status: { $in: ['QUEUED', 'RUNNING'] } },
        { $set: { status: 'System Error', runtimeError: 'Judge stopped before completing the submission', finishedAt: new Date() } });
    }
  });

  worker.on('error', (error) => {
    logger.error({ message: 'Submission worker error', error: error.message, stack: error.stack });
  });

  await worker.waitUntilReady();
  await recoverOrphanedSubmissions(recoveryQueue);
  recoveryTimer = setInterval(() => recoverOrphanedSubmissions(recoveryQueue).catch(error =>
    logger.warn({ message: 'Submission recovery failed', error: error.message })), 60000);
  const announce = async () => {
    if (connection.status === 'ready' && worker.isRunning()) {
      await connection.set(heartbeatKey, '1', 'EX', 30);
    }
  };
  await announce();
  heartbeat = setInterval(() => announce().catch(() => logger.warn('Judge heartbeat failed')), 10000);
  logger.info({ message: 'Submission worker connected to Redis', concurrency: env.judgeWorkerConcurrency });
  process.send?.({ type: 'ready' });
};

const shutdown = async (signal) => {
  clearInterval(heartbeat);
  clearInterval(recoveryTimer);
  logger.info({ message: 'Shutting down submission worker', signal });
  if (worker) await worker.close();
  if (recoveryQueue) await recoveryQueue.close();
  process.exit(0);
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

startWorker().catch((error) => {
  logger.error({ message: 'Failed to start submission worker', error: error.message, stack: error.stack });
  process.exit(1);
});
