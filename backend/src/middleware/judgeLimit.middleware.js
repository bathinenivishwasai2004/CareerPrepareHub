import { randomUUID } from 'node:crypto';
import { ApiError } from './error.middleware.js';
import { getProducer } from '../queue/queues.js';

const windowSeconds = Number(process.env.JUDGE_RATE_WINDOW_SECONDS || 900);
const slotSeconds = Number(process.env.JUDGE_SLOT_SECONDS || 3600);
const maxConcurrent = Number(process.env.JUDGE_MAX_CONCURRENT_PER_USER || 3);

export const judgeRateLimit = kind => async (req, _res, next) => {
  try {
    if (!process.env.REDIS_URL && process.env.NODE_ENV !== 'production') return next();
    const userId = String(req.user.id);
    const bucket = Math.floor(Date.now() / (windowSeconds * 1000));
    const key = `judge:rate:${kind}:${userId}:${bucket}`;
    const max = Number(kind === 'run' ? process.env.JUDGE_RUN_LIMIT || 30 : process.env.JUDGE_SUBMIT_LIMIT || 10);
    const reply = await getProducer().multi().incr(key).expire(key, windowSeconds * 2).exec();
    if (reply[0][1] > max) throw new ApiError('Too many execution requests. Try again later.', 429, 'JUDGE_RATE_LIMIT');
    next();
  } catch (error) { next(error); }
};

export async function reserveJudgeSlot(userId) {
  if (!process.env.REDIS_URL && process.env.NODE_ENV !== 'production') return null;
  const id = randomUUID();
  const key = `judge:active:${userId}`;
  const now = Date.now();
  const script = `redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[1]);
    if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[3]) then return 0 end;
    redis.call('ZADD', KEYS[1], ARGV[2], ARGV[4]);
    redis.call('EXPIRE', KEYS[1], ARGV[5]); return 1`;
  const allowed = await getProducer().eval(script, 1, key, now, now + slotSeconds * 1000,
    maxConcurrent, id, slotSeconds);
  if (!allowed) throw new ApiError('You already have too many active executions', 429, 'JUDGE_CONCURRENCY_LIMIT');
  return id;
}

export async function releaseJudgeSlot(userId, id) {
  if (userId && id) await getProducer().zrem(`judge:active:${userId}`, id);
}
