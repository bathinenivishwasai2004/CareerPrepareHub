import { jest } from '@jest/globals';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import { getDashboard, recordAptitudeAttempt } from '../src/controllers/dashboard.controller.js';
import AptitudeAttempt from '../src/models/aptitudeAttempt.model.js';
import AptitudeQuestion from '../src/models/aptitudeQuestion.model.js';
import User from '../src/models/user.model.js';
import Submission from '../src/models/submission.model.js';
import CodingQuestion from '../src/models/codingQuestion.model.js';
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
});

test('dashboard counts distinct accepted coding questions and returns only the latest ten', async () => {
  const solved = Array.from({ length: 12 }, (_, i) => ({
    _id: new mongoose.Types.ObjectId(), solvedAt: new Date(Date.UTC(2026, 0, 12 - i)),
  }));
  jest.spyOn(AptitudeAttempt, 'countDocuments').mockResolvedValue(4);
  jest.spyOn(Submission, 'aggregate').mockResolvedValue(solved);
  jest.spyOn(UserRoadmapProgress, 'find').mockReturnValue({ sort: () => ({ limit: () => ({ lean: async () => [{
    roadmapId: new mongoose.Types.ObjectId(), completedTopics: [new mongoose.Types.ObjectId()],
  }] }) }) });
  jest.spyOn(CodingQuestion, 'find').mockReturnValue(query(solved.slice(0, 10).map((item, i) => ({ _id: item._id, title: `Question ${i + 1}` }))));
  jest.spyOn(Roadmap, 'findById').mockReturnValue(query({ title: 'FDE', slug: 'fde' }));
  jest.spyOn(RoadmapTopic, 'countDocuments').mockResolvedValue(4);
  const res = response();
  await getDashboard({ user: { id: String(userId) } }, res, error => { throw error; });
  const data = res.json.mock.calls[0][0].data;
  expect(data).toMatchObject({ aptitudeSolvedCount: 4, codingSolvedCount: 12,
    currentRoadmap: { title: 'FDE', slug: 'fde', percentage: 25 } });
  expect(data.recentCodingQuestions).toHaveLength(10);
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
