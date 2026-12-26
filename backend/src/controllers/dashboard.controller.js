import mongoose from 'mongoose';
import asyncHandler from '../middleware/asyncHandler.middleware.js';
import { ApiError } from '../middleware/error.middleware.js';
import AptitudeAttempt from '../models/aptitudeAttempt.model.js';
import AptitudeQuestion from '../models/aptitudeQuestion.model.js';
import User from '../models/user.model.js';
import Submission from '../models/submission.model.js';
import CodingQuestion from '../models/codingQuestion.model.js';
import { Roadmap, RoadmapTopic, UserRoadmapProgress } from '../models/roadmap.model.js';
import { sendSuccess } from '../utils/apiResponse.js';

export const recordAptitudeAttempt = asyncHandler(async (req, res) => {
  const { questionId, answer } = req.body;
  if (!mongoose.isValidObjectId(questionId) || typeof answer !== 'string' || !answer.trim()) {
    throw new ApiError('A valid question and answer are required', 400);
  }
  const [question, user] = await Promise.all([
    AptitudeQuestion.findById(questionId).select('answer options difficulty isPremium').lean(),
    User.findById(req.user.id).select('role isPremium').lean(),
  ]);
  if (!question) throw new ApiError('Question not found', 404);
  if ((question.difficulty === 'hard' || question.isPremium) && !user?.isPremium && !['paid', 'admin'].includes(user?.role)) {
    throw new ApiError('Premium access required for this question', 403, 'PREMIUM_REQUIRED');
  }
  if (!question.options.includes(answer)) throw new ApiError('Choose one of the provided answers', 400);
  const isCorrect = question.answer === answer;
  await AptitudeAttempt.updateOne(
    { userId: req.user.id, questionId },
    { $setOnInsert: { isCorrect } },
    { upsert: true, runValidators: true }
  );
  if (isCorrect) {
    await AptitudeAttempt.updateOne({ userId: req.user.id, questionId },
      { $set: { isCorrect: true, answeredAt: new Date() } });
  }
  return sendSuccess(res, { data: { isCorrect } });
});

export const getDashboard = asyncHandler(async (req, res) => {
  const userId = new mongoose.Types.ObjectId(req.user.id);
  const [aptitudeSolvedCount, solvedCoding, progress] = await Promise.all([
    AptitudeAttempt.countDocuments({ userId, isCorrect: true }),
    Submission.aggregate([
      { $match: { userId, mode: 'submit', status: 'Accepted', problemId: { $ne: null } } },
      { $sort: { finishedAt: -1, createdAt: -1 } },
      { $group: { _id: '$problemId', solvedAt: { $first: '$finishedAt' } } },
      { $sort: { solvedAt: -1 } },
    ]),
    UserRoadmapProgress.find({ userId }).sort({ lastAccessedAt: -1 }).limit(1).lean(),
  ]);
  const recent = solvedCoding.slice(0, 10);
  const [questions, roadmap] = await Promise.all([
    CodingQuestion.find({ _id: { $in: recent.map(item => item._id) } }).select('title').lean(),
    progress[0] ? Roadmap.findById(progress[0].roadmapId).select('title slug').lean() : null,
  ]);
  const totalTopics = progress[0] ? await RoadmapTopic.countDocuments({ roadmapId: progress[0].roadmapId }) : 0;
  const titles = new Map(questions.map(question => [String(question._id), question.title]));
  return sendSuccess(res, { data: {
    aptitudeSolvedCount,
    codingSolvedCount: solvedCoding.length,
    recentCodingQuestions: recent.filter(item => titles.has(String(item._id))).map(item => ({
      id: String(item._id), title: titles.get(String(item._id)), solvedAt: item.solvedAt,
    })),
    currentRoadmap: roadmap ? { title: roadmap.title, slug: roadmap.slug,
      percentage: totalTopics ? Math.round(progress[0].completedTopics.length / totalTopics * 100) : 0 } : null,
  } });
});
