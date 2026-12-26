import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

const exists = jest.fn();
jest.unstable_mockModule('ioredis', () => ({
  default: class {
    on() {}
    exists(key) { return exists(key); }
  },
}));
jest.unstable_mockModule('bullmq', () => ({ Queue: class {} }));
jest.unstable_mockModule('../src/middleware/auth.middleware.js', () => ({
  protect: (req, _res, next) => { req.user = { id: 'fixture' }; next(); },
  optionalAuth: (_req, _res, next) => next(),
}));
jest.unstable_mockModule('../src/middleware/judgeLimit.middleware.js', () => ({
  judgeRateLimit: () => (_req, _res, next) => next(),
}));
const noop = (_req, res) => res.sendStatus(204);
jest.unstable_mockModule('../src/controllers/execution.controller.js', () => ({
  runCode: noop, submitCode: noop, debugCode: noop, getSubmissionResult: noop,
  getRunResult: noop, getMySubmissions: noop, getQuestionSubmissions: noop, getLatestAcceptedSubmission: noop,
}));
const routes = (await import('../src/routes/execution.routes.js')).default;
const app = express().use('/api', routes);
const previous = process.env.REDIS_URL;
beforeAll(() => { process.env.REDIS_URL = 'redis://fixture'; });
afterAll(() => {
  if (previous === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = previous;
});

test('judge distinguishes redis failure, absent worker and ready worker', async () => {
  exists.mockRejectedValueOnce(new Error('offline'));
  await request(app).get('/api/judge/health').expect(503, { redis: false, worker: false });
  exists.mockResolvedValue(0);
  await request(app).get('/api/judge/health').expect(503, { redis: true, worker: false });
  for (const route of ['run', 'submit']) await request(app).post('/api/' + route).expect(410);
  exists.mockResolvedValue(1);
  await request(app).get('/api/judge/health').expect(200, { redis: true, worker: true });
  for (const route of ['run', 'submit']) await request(app).post('/api/' + route).expect(410);
});
