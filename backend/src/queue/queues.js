import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../config/env.js';
import { ApiError } from '../middleware/error.middleware.js';
import Submission from '../models/submission.model.js';
import logger from '../logger/index.js';

let queue;
let producer;
export const heartbeatKey = 'judge-ready:' + env.judgeQueueName;
export const localJudge = () => !process.env.REDIS_URL && !process.env.VERCEL && env.nodeEnv !== 'production';

export function getProducer() {
  if (!producer || producer.status === 'end') {
    producer = createConnection();
    queue = null;
  }
  return producer;
}

export async function judgeHealth() {
  if (!process.env.REDIS_URL) return { redis: false, worker: false };
  try {
    const redis = getProducer();
    const worker = await redis.exists(heartbeatKey);
    return { redis: true, worker: worker === 1 };
  } catch {
    return { redis: false, worker: false };
  }
}

export function createConnection(worker = false) {
  const connection = new IORedis(env.redisUrl, {
    maxRetriesPerRequest: worker ? null : 1,
    connectTimeout: 4000,
    ...(!worker && { commandTimeout: 5000 }),
    retryStrategy: attempt => worker || attempt <= 1 ? 500 : null,
  });
  connection.on('error', error => logger.warn({ message: 'Redis unavailable', error: error.message }));
  return connection;
}

export async function enqueueSubmission(submissionId) {
  if (localJudge()) {
    return { id: 'local-' + submissionId };
  }
  try {
    if (!process.env.REDIS_URL) throw new Error('REDIS_URL is required');
    if (!queue) {
      queue = new Queue(env.judgeQueueName, { connection: getProducer() });
      queue.on('error', error => logger.warn({ message: 'Queue error', error: error.message }));
    }
    return await queue.add('judge-submission', { submissionId: String(submissionId) }, {
      jobId: String(submissionId), attempts: 2, backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: env.judgeCompletedJobRetention, removeOnFail: env.judgeFailedJobRetention,
    });
  } catch (error) {
    const failedQueue = queue;
    queue = null;
    failedQueue?.disconnect().catch(() => {});
    logger.warn({ message: 'Cannot queue submission', error: error.message });
    await Submission.updateOne({ _id: submissionId, status: 'QUEUED' }, {
      status: 'System Error', finishedAt: new Date(), runtimeError: 'Judge unavailable',
    });
    throw new ApiError('Judge unavailable. Please try again later.', 503, 'JUDGE_UNAVAILABLE');
  }
}

export async function enqueueRun(runId) {
  if (!process.env.REDIS_URL) throw new ApiError('Redis is required for temporary runs', 503, 'JUDGE_UNAVAILABLE');
  try {
    if (!queue) {
      queue = new Queue(env.judgeQueueName, { connection: getProducer() });
      queue.on('error', error => logger.warn({ message: 'Queue error', error: error.message }));
    }
    return await queue.add('judge-run', { runId }, {
      jobId: 'run-' + runId, removeOnComplete: env.judgeCompletedJobRetention, removeOnFail: env.judgeFailedJobRetention,
    });
  } catch {
    throw new ApiError('Judge unavailable. Please try again later.', 503, 'JUDGE_UNAVAILABLE');
  }
}
