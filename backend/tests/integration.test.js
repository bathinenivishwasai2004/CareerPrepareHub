import { jest } from '@jest/globals';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mongoose from 'mongoose';
import request from 'supertest';

// Opt in with the path to mongod. Never use an existing database or real provider keys.
const suite = process.env.TEST_MONGOD ? describe : describe.skip;
suite('isolated API and worker', () => {
  let child, directory, api, seedCoding, seedRoadmaps, otp, judge, Submission, CodingQuestion;
  const docker = jest.fn();
  const enqueue = jest.fn();
  const exists = jest.fn().mockResolvedValue(1);
  const generate = jest.fn();
  const send = jest.fn(async message => { otp = message.otp; });
  beforeAll(async () => {
    const listener = createServer();
    listener.listen(0, '127.0.0.1');
    await once(listener, 'listening');
    const port = listener.address().port;
    await new Promise(resolve => listener.close(resolve));
    directory = await mkdtemp(join(tmpdir(), 'careerprep-test-'));
    child = spawn(process.env.TEST_MONGOD, ['--dbpath', directory, '--port', String(port),
      '--bind_ip', '127.0.0.1', '--logpath', join(directory, 'mongo.log')], { windowsHide: true });
    await once(child, 'spawn');
    Object.assign(process.env, {
      JWT_SECRET: 'test-only', GOOGLE_CLIENT_ID: 'test-only', LOG_LEVEL: 'error',
      REDIS_URL: '', VERCEL: '', GEMINI_API_KEY: '', OPENAI_API_KEY: 'unused',
    });
    jest.unstable_mockModule('../src/services/mail.service.js', () => ({
      sendOtpEmail: send, sendResetOtpEmail: jest.fn(),
    }));
    jest.unstable_mockModule('../src/services/execution/sandbox/dockerRunner.js', () => ({ runInDocker: docker }));
    jest.unstable_mockModule('bullmq', () => ({
      Queue: class { on() {} add(...args) { return enqueue(...args); } },
    }));
    jest.unstable_mockModule('ioredis', () => ({ default: class { on() {} exists(key) { return exists(key); } } }));
    jest.unstable_mockModule('@google/generative-ai', () => ({
      GoogleGenerativeAI: class {
        constructor(key) { expect(key).toBe('fixture-key'); }
        getGenerativeModel() { return { generateContent: generate }; }
      },
    }));
    jest.unstable_mockModule('google-auth-library', () => ({
      OAuth2Client: class {
        async verifyIdToken() {
          return { getPayload: () => ({ email: 'google@example.com', email_verified: true, sub: 'test-id' }) };
        }
      },
    }));
    api = request((await import('../src/app.js')).default);
    ({ seedCoding } = await import('../scripts/seed.js'));
    ({ seedRoadmaps } = await import('../scripts/seed-roadmaps.js'));
    ({ judgeSubmissionById: judge } = await import('../src/services/execution/orchestrator.service.js'));
    ({ default: Submission } = await import('../src/models/submission.model.js'));
    ({ default: CodingQuestion } = await import('../src/models/codingQuestion.model.js'));
    await mongoose.connect('mongodb://127.0.0.1:' + port + '/isolated', { serverSelectionTimeoutMS: 15000 });
    await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  }, 40000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (child?.pid && child.exitCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
    if (directory) await rm(directory, { recursive: true, force: true, maxRetries: 3 });
  }, 15000);

  test('repeated seeds preserve question IDs, roadmaps and hidden cases', async () => {
    await api.get('/api/health').expect(200);
    const count = await seedCoding();
    await seedRoadmaps();
    const first = await CodingQuestion.findOne({ sourceId: 1 });
    const roads = await api.get('/api/roadmaps').expect(200);
    await seedCoding();
    await seedRoadmaps();
    expect(await CodingQuestion.countDocuments()).toBe(count);
    expect((await CodingQuestion.findById(first.id)).testCases.some(t => t.isHidden)).toBe(true);
    const response = await api.get('/api/coding/' + first.id).expect(200);
    expect(response.body.data.testCases.length).toBeGreaterThan(0);
    const again = await api.get('/api/roadmaps').expect(200);
    expect(again.body.data.map(r => r._id).sort()).toEqual(roads.body.data.map(r => r._id).sort());
  }, 60000);

  test('a rejected reset email does not block a retry', async () => {
    const email = 'retry@example.com';
    const { ApiError } = await import('../src/middleware/error.middleware.js');
    send.mockRejectedValueOnce(new ApiError('Unavailable', 503, 'MAIL_UNAVAILABLE'));
    const retry = () => api.post('/api/auth/send-otp').set('X-Forwarded-For', '192.0.2.20').send({ email });
    await retry().expect(503);
    await retry().expect(200);
    await retry().expect(429);
    const { default: Otp } = await import('../src/models/otp.model.js');
    await Otp.updateOne({ email }, { issuedAt: new Date(Date.now() - 61000), attempts: 2 });
    await retry().expect(200);
    expect((await Otp.findOne({ email })).attempts).toBe(2);
  });

  test('signup twice, login, reset password and sign in with a simulated Google account', async () => {
    for (const username of ['student1', 'student2']) {
      const email = username + '@example.com';
      const purpose = 'signup';
      await api.post('/api/auth/send-otp').send({ email, purpose }).expect(200);
      await api.post('/api/auth/verify-otp').send({ email, purpose, otp }).expect(200);
      await api.post('/api/auth/signup').send({ username, email, password: 'Testing123!' }).expect(201);
    }
    const email = 'student1@example.com';
    await api.post('/api/auth/send-otp').send({ email }).expect(200);
    const verified = await api.post('/api/auth/verify-otp').send({ email, otp }).expect(200);
    const password = 'Replacement123!';
    await api.post('/api/auth/reset-password').send({ email, password, resetToken: verified.body.data.resetToken }).expect(200);
    await api.post('/api/auth/login').send({ email, password }).expect(200);
    const google = await api.post('/api/auth/google').set('X-Forwarded-For', '192.0.2.10').send({ credential: 'fixture' }).expect(200);
    await api.get('/api/user/profile').set('Authorization', 'Bearer ' + google.body.data.token).expect(200);
  }, 15000);

  test('guests can practice legacy premium questions and signed-in solves count once', async () => {
    const { default: AptitudeQuestion } = await import('../src/models/aptitudeQuestion.model.js');
    const { default: sign } = await import('../src/utils/generateToken.js');
    const auth = 'Bearer ' + sign({ _id: new mongoose.Types.ObjectId() });
    const q = await AptitudeQuestion.create({
      question: 'What is 50% of 8?', topic: 'Percentages', difficulty: 'hard',
      isPremium: true, options: ['4', '8'], answer: '4', explanation: 'Half of 8 is 4.',
    });
    for (const path of ['', '/hard', '?topic=percentages&difficulty=hard', '/' + q.id]) {
      const { body } = await api.get('/api/aptitude' + path).expect(200);
      const question = Array.isArray(body.data) ? body.data.find(item => item._id === q.id) : body.data;
      expect(question).toMatchObject({ _id: q.id, answer: '4', explanation: q.explanation });
      expect(question).not.toHaveProperty('isPremium');
    }
    const endpoint = '/api/dashboard/aptitude-attempts';
    await api.post(endpoint).send({ questionId: q.id, answer: '4' }).expect(401);
    const { default: Attempt } = await import('../src/models/aptitudeAttempt.model.js');
    const originalDate = new Date('2024-02-29T23:59:00Z');
    for (const [index, answer] of ['8', '4', '4', '8'].entries()) {
      const { body } = await api.post(endpoint).set('Authorization', auth)
        .send({ questionId: q.id, answer }).expect(200);
      expect(body.data.isCorrect).toBe(answer === '4');
      if (index === 0) {
        const before = await api.get('/api/dashboard').set('Authorization', auth).expect(200);
        expect(before.body.data.submissionActivity).toEqual([]);
      }
      if (index === 1) {
        await Attempt.updateOne({ questionId: q._id, isCorrect: true }, { $set: { answeredAt: originalDate } });
      }
    }
    const dashboard = await api.get('/api/dashboard').set('Authorization', auth).expect(200);
    expect(dashboard.body.data.aptitudeSolvedCount).toBe(1);
    expect(dashboard.body.data.submissionActivity).toEqual([{ date: '2024-02-29', count: 1 }]);
  });

  test('free practice exposes hard cases, tracks one solve and supports undo without the judge', async () => {
    const { default: sign } = await import('../src/utils/generateToken.js');
    const owner = new mongoose.Types.ObjectId();
    const auth = 'Bearer ' + sign({ _id: owner, role: 'user' });
    const other = 'Bearer ' + sign({ _id: new mongoose.Types.ObjectId() });
    const q = await CodingQuestion.create({
      title: 'Dashboard fixture', description: 'Test', difficulty: 'hard', isPremium: true,
      testCases: [{ input: 'n=2', output: '2', isHidden: true }, { input: 'n=3', output: '3' }],
    });
    const list = await api.get('/api/coding?difficulty=hard&search=Dashboard%20fixture').expect(200);
    expect(list.body.data).toMatchObject([{ _id: q.id, difficulty: 'hard' }]);
    const detail = await api.get('/api/coding/' + q.id).set('Authorization', auth).expect(200);
    expect(detail.body.data.testCases).toEqual([{ input: 'n=2', output: '2' }, { input: 'n=3', output: '3' }]);
    for (const route of ['run', 'submit']) {
      await api.post('/api/' + route).expect(401);
      await api.post('/api/' + route).set('Authorization', auth).expect(410);
    }
    const url = '/api/dashboard/coding/' + q.id + '/solved';
    const mark = solved => api.put(url).set('Authorization', auth).send({ solved }).expect(200);
    const dashboard = async token => (await api.get('/api/dashboard').set('Authorization', token).expect(200)).body.data;
    await mark(true);
    await mark(true);
    expect(await dashboard(auth)).toMatchObject({ codingSolvedCount: 1, codingSolvedByDifficulty: { hard: 1 },
      recentCodingQuestions: [{ id: q.id }], submissionActivity: [{ count: 1 }] });
    expect(await dashboard(other)).toMatchObject({ codingSolvedCount: 0, submissionActivity: [] });
    await mark(false);
    expect(await dashboard(auth)).toMatchObject({ codingSolvedCount: 0, submissionActivity: [] });
    expect(await Submission.countDocuments({ userId: owner })).toBe(0);
    expect(enqueue).not.toHaveBeenCalled();
    expect(docker).not.toHaveBeenCalled();
  });

  test('legacy worker results are private and hidden failures remain redacted', async () => {
    const { default: sign } = await import('../src/utils/generateToken.js');
    const owner = new mongoose.Types.ObjectId();
    const auth = 'Bearer ' + sign({ _id: owner });
    const q = await CodingQuestion.create({
      title: 'Legacy fixture', description: 'Test', difficulty: 'easy',
      testCases: [{ input: 'n=2', output: '2', isHidden: true }],
    });
    const queued = await Submission.create({ userId: owner, problemId: q.id, language: 'javascript',
      sourceCode: 'function solve(n) { return n; }', mode: 'submit' });
    docker.mockResolvedValueOnce({ code: 1, stdout: 'secret', stderr: 'secret' });
    await judge(queued.id);
    const url = '/api/submissions/' + queued.id;
    await api.get(url).expect(401);
    await api.get(url).set('Authorization', 'Bearer ' + sign({ _id: new mongoose.Types.ObjectId() })).expect(403);
    const result = await api.get(url).set('Authorization', auth).expect(200);
    expect(result.body.data.status).toBe('Runtime Error');
    expect(result.text).not.toContain('secret');
  });

  test('interview accepts final answer once and stores the report', async () => {
    const { default: sign } = await import('../src/utils/generateToken.js');
    const auth = 'Bearer ' + sign({ _id: new mongoose.Types.ObjectId() });
    const post = url => api.post('/api/interviews' + url).set('Authorization', auth);
    const body = { interviewType: 'Technical', questionLimit: 1, useResume: false };
    await post('').send({ ...body, mode: 'text' }).expect(400);
    await post('').send({ ...body, questionLimit: 51 }).expect(400);
    await post('').attach('resume', Buffer.alloc(4 * 1024 * 1024 + 1), 'large.pdf').expect(400);
    const { generateNextQuestion } = await import('../src/services/aiInterviewer.service.js');
    await expect(generateNextQuestion({})).rejects.toMatchObject({ code: 'GEMINI_NOT_CONFIGURED' });
    process.env.GEMINI_API_KEY = 'fixture-key';
    const reply = value => ({ response: { text: () => JSON.stringify(value) } });
    generate.mockResolvedValueOnce(reply({ nextQuestion: 'Explain arrays.' }))
      .mockResolvedValueOnce(reply({}))
      .mockResolvedValueOnce(reply({ overallScore: 82 }));
    const session = await post('').send(body).expect(201);
    expect(session.body.data.mode).toBe('voice');
    const url = '/' + session.body.data.sessionId;
    await post(url + '/end').expect(409);
    await api.get('/api/interviews' + url + '/report').set('Authorization', auth).expect(409);
    const answer = { answer: 'An array stores a sequence of elements.' };
    const result = await post(url + '/messages').send(answer).expect(200);
    expect(result.body.data.isInterviewComplete).toBe(true);
    expect(generate).toHaveBeenCalledTimes(1);
    await post(url + '/messages').send(answer).expect(409);
    await post(url + '/end').expect(502);
    expect(generate.mock.calls[1][0]).toContain(answer.answer);
    await post(url + '/end').expect(200);
    const report = await api.get('/api/interviews' + url + '/report').set('Authorization', auth).expect(200);
    expect(report.body.data.overallScore).toBe(82);
    await post(url + '/end').expect(200);
    expect(generate).toHaveBeenCalledTimes(3);
    const history = await api.get('/api/interviews').set('Authorization', auth).expect(200);
    expect(history.body.data).toMatchObject([{ status: 'completed', overallScore: 82 }]);
  });

  test('technical interview opens without generation and uses the saved opener for AI follow-up and report', async () => {
    const { default: sign } = await import('../src/utils/generateToken.js');
    const auth = 'Bearer ' + sign({ _id: new mongoose.Types.ObjectId() });
    const post = path => api.post('/api/interviews' + path).set('Authorization', auth);
    process.env.GEMINI_API_KEY = 'fixture-key';
    generate.mockReset();
    const options = { interviewType: 'Technical', selectedTopics: ['Java'], difficulty: 'Beginner', useResume: false };
    const start = await post('').send(options).expect(201);
    const { sessionId, firstQuestion } = start.body.data;
    expect(firstQuestion.content).toMatch(/JVM/);
    expect(generate).not.toHaveBeenCalled();
    const url = '/' + sessionId;
    const restored = await api.get('/api/interviews' + url).set('Authorization', auth).expect(200);
    expect(restored.body.data.messages[0].content).toBe(firstQuestion.content);
    const reply = value => ({ response: { text: () => JSON.stringify(value) } });
    generate.mockResolvedValueOnce(reply({ nextQuestion: 'How does Java manage memory?' }))
      .mockResolvedValueOnce(reply({ overallScore: 80 }))
      .mockResolvedValueOnce(reply({ nextQuestion: 'Tell me about your resume project.' }));
    await post(url + '/messages').send({ answer: 'The JVM runs Java bytecode.' }).expect(200);
    expect(generate.mock.calls[0][0]).toContain(firstQuestion.content);
    await post(url + '/end').expect(200);
    expect(generate.mock.calls[1][0]).toContain(firstQuestion.content);
    expect(generate.mock.calls[1][0]).toContain('The JVM runs Java bytecode.');
    expect(generate.mock.calls[1][0]).not.toContain('How does Java manage memory?');
    const { generateNextQuestion } = await import('../src/services/aiInterviewer.service.js');
    const personalized = await generateNextQuestion({ ...options, currentQuestionNumber: 0, questionLimit: 5,
      previousQuestions: [], conversationHistory: [], resumeContext: 'Built a Java project for managing library loans and reservations.' });
    expect(personalized.nextQuestion).toContain('resume project');
    expect(generate).toHaveBeenCalledTimes(3);
  });

  test('interview failures leave no empty sessions, hide old failed starts and allow retry', async () => {
    const { default: sign } = await import('../src/utils/generateToken.js');
    const { InterviewSession, InterviewMessage } = await import('../src/models/interview.model.js');
    const userId = new mongoose.Types.ObjectId();
    const auth = 'Bearer ' + sign({ _id: userId });
    const post = path => api.post('/api/interviews' + path).set('Authorization', auth);
    const body = { interviewType: 'HR', useResume: false };
    process.env.GEMINI_API_KEY = 'fixture-key';
    generate.mockReset();
    generate.mockRejectedValueOnce({ status: 429 });
    await post('').send(body).expect(429);
    generate.mockResolvedValueOnce({ response: { text: () => '{"nextQuestion":"  "}' } });
    await post('').send(body).expect(502);
    expect(await InterviewSession.countDocuments({ userId })).toBe(0);
    expect(await InterviewMessage.countDocuments({ userId })).toBe(0);
    await InterviewSession.create({ userId, ...body, status: 'abandoned', currentQuestionNumber: 0 });
    generate.mockRejectedValueOnce({ status: 503 })
      .mockResolvedValueOnce({ response: { text: () => '{"nextQuestion":"Introduce yourself."}' } });
    const session = await post('').send(body).expect(201);
    const url = '/' + session.body.data.sessionId;
    const history = await api.get('/api/interviews').set('Authorization', auth).expect(200);
    expect(history.body.data).toMatchObject([{ status: 'in_progress', currentQuestionNumber: 1 }]);
    generate.mockRejectedValueOnce({ status: 403 });
    const answer = { answer: 'I am an engineering student.' };
    await post(url + '/messages').send(answer).expect(503);
    expect(await InterviewMessage.countDocuments({ userId })).toBe(1);
    generate.mockResolvedValueOnce({ response: { text: () => '{"nextQuestion":"What do you enjoy?"}' } });
    await post(url + '/messages').send(answer).expect(200);
    expect(await InterviewMessage.countDocuments({ userId })).toBe(3);
  });
});
