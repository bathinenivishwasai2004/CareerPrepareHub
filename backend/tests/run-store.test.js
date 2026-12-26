import { jest } from '@jest/globals';

const data = new Map();
const ttls = new Map();
const producer = {
  set: jest.fn(async (key, value, mode, ttl) => { data.set(key, value); ttls.set(key, ttl); return 'OK'; }),
  get: jest.fn(async key => data.get(key) || null),
};
jest.unstable_mockModule('../src/queue/queues.js', () => ({ getProducer: () => producer }));
const { createRun, getRun, updateRun } = await import('../src/queue/runStore.js');

test('Run source exists only in temporary Redis state and completion uses short retention', async () => {
  const runId = await createRun({ userId: 'user-1', sourceCode: 'print(1)', problemId: 'problem-1' });
  const key = 'judge:run:' + runId;
  expect((await getRun(runId)).sourceCode).toBe('print(1)');
  expect(ttls.get(key)).toBe(86400);
  await updateRun(runId, { status: 'Accepted', sourceCode: undefined, stdout: '1' }, true);
  expect(await getRun(runId)).toMatchObject({ status: 'Accepted', stdout: '1' });
  expect((await getRun(runId)).sourceCode).toBeUndefined();
  expect(ttls.get(key)).toBe(900);
});
