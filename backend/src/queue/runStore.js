import { randomUUID } from 'node:crypto';
import { ApiError } from '../middleware/error.middleware.js';
import { getProducer } from './queues.js';

const prefix = 'judge:run:';
const completedTtlSeconds = Number(process.env.RUN_RESULT_TTL_SECONDS || 900);
const pendingTtlSeconds = Number(process.env.RUN_PENDING_TTL_SECONDS || 86400);

export async function createRun(payload) {
  const runId = randomUUID();
  const record = { ...payload, status: 'QUEUED', createdAt: new Date().toISOString() };
  await getProducer().set(prefix + runId, JSON.stringify(record), 'EX', pendingTtlSeconds);
  return runId;
}

export async function getRun(runId) {
  const raw = await getProducer().get(prefix + runId);
  return raw ? JSON.parse(raw) : null;
}

export async function updateRun(runId, changes, finished = false) {
  const previous = await getRun(runId);
  if (!previous) throw new ApiError('Run result expired or missing', 404, 'RUN_NOT_FOUND');
  const record = { ...previous, ...changes };
  await getProducer().set(prefix + runId, JSON.stringify(record), 'EX', finished ? completedTtlSeconds : pendingTtlSeconds);
  return record;
}
