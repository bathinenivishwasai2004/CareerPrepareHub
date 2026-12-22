// Run only against disposable local services. No production URI or queue is used.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';
import request from 'supertest';

const name = 'judgecheck-' + randomUUID();
Object.assign(process.env, {
  NODE_ENV: 'production', VERCEL: '', JWT_SECRET: randomUUID(),
  MONGODB_URI: 'mongodb://127.0.0.1:27028/' + name,
  REDIS_URL: 'redis://127.0.0.1:16379', JUDGE_QUEUE_NAME: name,
  LOG_LEVEL: 'warn',
});

const { default: app } = await import('../src/app.js');
const { default: Question } = await import('../src/models/codingQuestion.model.js');
const { default: sign } = await import('../src/utils/generateToken.js');
const { Queue } = await import('bullmq');
const api = request(app);
const auth = 'Bearer ' + sign({ _id: new mongoose.Types.ObjectId(), role: 'user' });
const solutions = {
  python: 'class Solution:\n    def solve(self, a, b):\n        return a + b',
  javascript: 'function solve(a,b) { return a + b; }',
  java: 'class Solution { public int solve(int a, int b) { return a + b; } }',
  cpp: 'class Solution { public: int solve(int a, int b) { return a + b; } };',
  c: 'int solve(int a, int b) { return a + b; }',
};

async function exercise(question, language, code, mode, verdict) {
  const { body } = await api.post('/api/' + mode).set('Authorization', auth)
    .send({ problemId: question.id, language, code }).expect(202);
  const path = '/api/submissions/' + body.data.submissionId;
  for (let attempt = 0; attempt < 100; attempt++) {
    await delay(300);
    const { body: { data } } = await api.get(path).set('Authorization', auth).expect(200);
    if (['QUEUED', 'RUNNING'].includes(data.status)) continue;
    console.log(language, mode, data.status, data.runtimeMs, 'ms', data.runtimeError || data.compileError || '');
    assert.equal(data.status, verdict);
    if (mode === 'run') assert.equal(data.stdout, '5');
    else {
      assert.equal(data.perTestResults[0].input, '[hidden]');
      assert.equal(data.perTestResults[0].stdout, '');
      if (verdict === 'Wrong Answer') assert.equal(data.failedTestCase.expectedOutput, '[hidden]');
    }
    return;
  }
  throw new Error('Worker did not return a verdict in 30 seconds');
}

async function main() {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  const queue = new Queue(name, { connection: { host: '127.0.0.1', port: 16379, maxRetriesPerRequest: 1 } });
  const worker = spawn(process.execPath, [fileURLToPath(new URL('../src/workers/submission.worker.js', import.meta.url))],
    { stdio: ['ignore', 'inherit', 'inherit', 'ipc'], windowsHide: true });
  try {
    const signal = AbortSignal.timeout(120000);
    await Promise.race([
      once(worker, 'message', { signal }).then(([msg]) => assert.equal(msg.type, 'ready')),
      once(worker, 'exit', { signal }).then(([code]) => { throw new Error('Worker exited before startup: ' + code); }),
    ]);
    console.log('Worker ready. Checking submissions.');
    await api.get('/api/health').expect(200);
    const question = await Question.create({
      title: 'Add', description: 'Return the sum', difficulty: 'easy', sampleInput: 'a=2, b=3',
      sampleOutput: '5', testCases: [{ input: 'a=17, b=13', output: '30', isHidden: true }],
    });
    await exercise(question, 'javascript', solutions.javascript, 'run', 'Accepted');
    await exercise(question, 'javascript', 'function solve(a,b) { return 5; }', 'submit', 'Wrong Answer');
    for (const [language, code] of Object.entries(solutions)) {
      await exercise(question, language, code, 'submit', 'Accepted');
    }
    await exercise(question, 'javascript', 'function solve(a,b) { throw new Error(String(a)); }', 'submit', 'Runtime Error');
    await exercise(question, 'javascript', 'function solve(a,b) { while (true) {} }', 'submit', 'Time Limit Exceeded');
  } finally {
    if (worker.exitCode === null && !worker.signalCode) {
      const stopped = once(worker, 'exit');
      worker.kill();
      await stopped;
    }
    await queue.obliterate({ force: true });
    await queue.close();
    assert.equal(mongoose.connection.name, name);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
}

main().then(() => process.exit(0), error => {
  console.error(error.message);
  process.exit(1);
});
