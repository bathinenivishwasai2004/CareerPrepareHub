import { jest } from '@jest/globals';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import { getDashboard, recordAptitudeAttempt, setCodingSolved } from '../src/controllers/dashboard.controller.js';
import AptitudeAttempt from '../src/models/aptitudeAttempt.model.js';
import AptitudeQuestion from '../src/models/aptitudeQuestion.model.js';
import User from '../src/models/user.model.js';
import Submission from '../src/models/submission.model.js';
import CodingQuestion from '../src/models/codingQuestion.model.js';
import Progress from '../src/models/progress.model.js';
import { Roadmap, RoadmapTopic, UserRoadmapProgress } from '../src/models/roadmap.model.js';

const userId = new mongoose.Types.ObjectId();
const questionId = new mongoose.Types.ObjectId();
const query = value => ({ select: () => ({ lean: async () => value }) });
const response = () => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  return res;
};

afterEach(() => jest.restoreAllMocks());

test('dashboard rejects guests', async () => {
  await request(app).get('/api/dashboard').expect(401);
  await request(app).post('/api/dashboard/aptitude-attempts').send({}).expect(401);
  await request(app).put(`/api/dashboard/coding/${questionId}/solved`).send({ solved: true }).expect(401);
});

test('self-marking and undo use the authenticated user and one progress record', async () => {
  jest.spyOn(CodingQuestion, 'exists').mockResolvedValue({ _id: questionId });
  const update = jest.spyOn(Progress, 'updateOne').mockResolvedValue({ acknowledged: true });
  for (const solved of [true, false]) {
    const res = response();
    await setCodingSolved({ user: { id: String(userId) }, params: { questionId: String(questionId) }, body: { solved, userId: 'ignored' } }, res, error => { throw error; });
    expect(res.json.mock.calls[0][0].data.solved).toBe(solved);
  }
  expect(update).toHaveBeenCalledTimes(2);
  expect(update.mock.calls[0][0]).toEqual({ user: String(userId), questionType: 'coding', questionId: String(questionId) });
  expect(update.mock.calls[1][1].$set).toEqual({ selfMarkedSolved: false, selfMarkedAt: null });
});

test('dashboard counts distinct accepted coding questions and returns only the latest ten', async () => {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const solved = Array.from({ length: 12 }, (_, i) => ({
    _id: new mongoose.Types.ObjectId(), solvedAt: new Date(Date.UTC(2026, 0, 12 - i)),
  }));
  jest.spyOn(AptitudeAttempt, 'countDocuments').mockResolvedValue(4);
  jest.spyOn(Submission, 'aggregate').mockResolvedValueOnce(solved).mockResolvedValueOnce([
    { _id: today, count: 2 },
  ]);
  jest.spyOn(Submission, 'distinct').mockResolvedValue(solved.slice(0, 10).map(item => item._id));
  jest.spyOn(Progress, 'find').mockReturnValue(query([
    { questionId: solved[0]._id, selfMarkedAt: now },
    { questionId: solved[11]._id, selfMarkedAt: new Date('2020-02-29T23:59:59Z') },
    { questionId: solved[10]._id, selfMarkedAt: null },
  ]));
  jest.spyOn(Submission, 'find').mockReturnValue({ select: () => ({ sort: () => ({ limit: () => ({ lean: async () => [] }) }) }) });
  jest.spyOn(UserRoadmapProgress, 'find').mockReturnValue({ sort: () => ({ limit: () => ({ lean: async () => [{
    roadmapId: new mongoose.Types.ObjectId(), completedTopics: [new mongoose.Types.ObjectId()],
  }] }) }) });
  jest.spyOn(CodingQuestion, 'find').mockReturnValue(query(solved.map((item, i) => ({ _id: item._id, title: `Question ${i + 1}`, difficulty: 'easy' }))));
  jest.spyOn(CodingQuestion, 'countDocuments').mockResolvedValue(100);
  jest.spyOn(Roadmap, 'findById').mockReturnValue(query({ title: 'FDE', slug: 'fde' }));
  jest.spyOn(RoadmapTopic, 'countDocuments').mockResolvedValue(4);
  const res = response();
  await getDashboard({ user: { id: String(userId) } }, res, error => { throw error; });
  const data = res.json.mock.calls[0][0].data;
  expect(data).toMatchObject({ aptitudeSolvedCount: 4, codingSolvedCount: 12, codingQuestionCount: 100,
    submissionActivity: [{ date: '2020-02-29', count: 1 }, { date: today, count: 3 }],
    currentRoadmap: { title: 'FDE', slug: 'fde', percentage: 25 } });
  expect(data.recentCodingQuestions).toHaveLength(10);
  expect(Submission.aggregate.mock.calls[1][0][0].$match).toEqual({
    userId, mode: 'submit', createdAt: { $lte: expect.any(Date) },
  });
  expect(data.recentCodingQuestions[0].title).toBe('Question 1');
  expect(Submission.aggregate.mock.calls[0][0][0].$match).toMatchObject({ mode: 'submit', status: 'Accepted' });
});

test('a wrong aptitude retry cannot erase an earlier correct solve', async () => {
  jest.spyOn(AptitudeQuestion, 'findById').mockReturnValue(query({
    answer: 'A', options: ['A', 'B'], difficulty: 'easy', isPremium: false,
  }));
  jest.spyOn(User, 'findById').mockReturnValue(query({ role: 'free', isPremium: false }));
  const update = jest.spyOn(AptitudeAttempt, 'updateOne').mockResolvedValue({ acknowledged: true });
  const res = response();
  await recordAptitudeAttempt({ user: { id: String(userId) }, body: { questionId: String(questionId), answer: 'B' } }, res, error => { throw error; });
  expect(res.json.mock.calls[0][0].data.isCorrect).toBe(false);
  expect(update).toHaveBeenCalledTimes(1);
  expect(update.mock.calls[0][1]).toEqual({ $setOnInsert: { isCorrect: false } });
});
