import { env } from '../config/env.js';
import logger from '../logger/index.js';
import connectDB from '../config/db.js';
import { createConnection, heartbeatKey } from '../queue/queues.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { handleSubmissionJob } from '../queue/jobHandlers.js';

let worker = null;
let heartbeat;
const docker = promisify(execFile);

const startWorker = async () => {
  if (!process.env.REDIS_URL) throw new Error('Worker requires REDIS_URL');
  await docker('docker', ['image', 'inspect', '--format', '{{.Id}}',
    env.judgeImageJava, env.judgeImagePython, env.judgeImageCpp, env.judgeImageJavascript], { timeout: 10000 });
  await connectDB();
  const { Worker } = await import('bullmq');
  const connection = createConnection(true);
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

  worker.on('failed', (job, error) => {
    logger.error({
      message: 'Worker failed submission job',
      jobId: String(job?.id || ''),
      submissionId: String(job?.data?.submissionId || ''),
      error: error.message,
    });
  });

  worker.on('error', (error) => {
    logger.error({ message: 'Submission worker error', error: error.message, stack: error.stack });
  });

  await worker.waitUntilReady();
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
  logger.info({ message: 'Shutting down submission worker', signal });
  if (worker) await worker.close();
  process.exit(0);
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

startWorker().catch((error) => {
  logger.error({ message: 'Failed to start submission worker', error: error.message, stack: error.stack });
  process.exit(1);
});
