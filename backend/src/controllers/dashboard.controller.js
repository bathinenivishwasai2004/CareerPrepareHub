import mongoose from 'mongoose';
import asyncHandler from '../middleware/asyncHandler.middleware.js';
import { ApiError } from '../middleware/error.middleware.js';
import AptitudeAttempt from '../models/aptitudeAttempt.model.js';
import AptitudeQuestion from '../models/aptitudeQuestion.model.js';
import Submission from '../models/submission.model.js';
import CodingQuestion from '../models/codingQuestion.model.js';
import Progress from '../models/progress.model.js';
import { Roadmap, RoadmapTopic, UserRoadmapProgress } from '../models/roadmap.model.js';
import { sendSuccess } from '../utils/apiResponse.js';

export const recordAptitudeAttempt = asyncHandler(async (req, res) => {
  const { questionId, answer } = req.body;
  if (!mongoose.isValidObjectId(questionId) || typeof answer !== 'string' || !answer.trim()) {
    throw new ApiError('A valid question and answer are required', 400);
  }
  const question = await AptitudeQuestion.findById(questionId).select('answer options').lean();
  if (!question) throw new ApiError('Question not found', 404);
  if (!question.options.includes(answer)) throw new ApiError('Choose one of the provided answers', 400);
  const isCorrect = question.answer === answer;
  await AptitudeAttempt.updateOne(
    { userId: req.user.id, questionId },
    { $setOnInsert: { isCorrect } },
    { upsert: true, runValidators: true }
  );
  if (isCorrect) {
    // Only the first transition from incorrect to solved changes the activity date.
    await AptitudeAttempt.updateOne({ userId: req.user.id, questionId, isCorrect: false },
      { $set: { isCorrect: true, answeredAt: new Date() } });
  }
  return sendSuccess(res, { data: { isCorrect } });
});

export const getCodingSolved = asyncHandler(async (req, res) => {
  const { questionId } = req.params;
  if (!mongoose.isValidObjectId(questionId)) throw new ApiError('Invalid question ID', 400);
  const progress = await Progress.findOne({ user: req.user.id, questionType: 'coding', questionId }).select('selfMarkedSolved').lean();
  return sendSuccess(res, { data: { solved: Boolean(progress?.selfMarkedSolved) } });
});

export const setCodingSolved = asyncHandler(async (req, res) => {
  const { questionId } = req.params;
  if (!mongoose.isValidObjectId(questionId) || typeof req.body?.solved !== 'boolean') throw new ApiError('A valid question ID and solved status are required', 400);
  if (!(await CodingQuestion.exists({ _id: questionId }))) throw new ApiError('Question not found', 404);
  const filter = { user: req.user.id, questionType: 'coding', questionId };
  const update = { $set: { selfMarkedSolved: req.body.solved, selfMarkedAt: req.body.solved ? new Date() : null } };
  try { await Progress.updateOne(filter, update, { upsert: true, runValidators: true }); }
  catch (error) { if (error.code !== 11000) throw error; await Progress.updateOne(filter, update); }
  return sendSuccess(res, { data: { solved: req.body.solved } });
});

export const getDashboard = asyncHandler(async (req, res) => {
  const userId = new mongoose.Types.ObjectId(req.user.id);
  // Return daily totals only so the history filters can switch periods locally.
  const activityEnd = new Date();
  const [aptitudeActivity, acceptedCoding, attemptedCoding, recentSubmissions, progress, codingQuestionCount, submissionActivity, markedCoding] = await Promise.all([
    AptitudeAttempt.aggregate([
      { $match: { userId, isCorrect: true } },
      { $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: { $ifNull: ['$answeredAt', '$createdAt'] }, timezone: 'UTC' } },
        count: { $sum: 1 },
      } },
    ]),
    Submission.aggregate([
      { $match: { userId, mode: 'submit', status: 'Accepted', problemId: { $ne: null } } },
      { $sort: { finishedAt: -1, createdAt: -1 } },
      { $group: { _id: '$problemId', solvedAt: { $first: '$finishedAt' } } },
      { $sort: { solvedAt: -1 } },
    ]),
    Submission.distinct('problemId', { userId, mode: 'submit',
      status: { $in: ['Accepted', 'Wrong Answer', 'Compilation Error', 'Runtime Error', 'Time Limit Exceeded', 'Memory Limit Exceeded'] } }),
    Submission.find({ userId, mode: 'submit' })
      .select('_id problemId language status createdAt runtimeMs memoryMb')
      .sort({ createdAt: -1, _id: -1 }).limit(10).lean(),
    UserRoadmapProgress.find({ userId }).sort({ lastAccessedAt: -1 }).limit(1).lean(),
    CodingQuestion.countDocuments({}),
    Submission.aggregate([
      { $match: { userId, mode: 'submit', createdAt: { $lte: activityEnd } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    Progress.find({ user: userId, questionType: 'coding', selfMarkedSolved: true }).select('questionId selfMarkedAt').lean(),
  ]);
  const activity = new Map(submissionActivity.map(day => [day._id, day.count]));
  let aptitudeSolvedCount = 0;
  for (const { _id: day, count } of aptitudeActivity) {
    aptitudeSolvedCount += count;
    if (day) activity.set(day, (activity.get(day) || 0) + count);
  }
  const solvedMap = new Map(acceptedCoding.map(item => [String(item._id), item]));
  for (const item of markedCoding) {
    const markedAt = new Date(item.selfMarkedAt);
    if (item.selfMarkedAt && markedAt <= activityEnd) {
      const day = markedAt.toISOString().slice(0, 10);
      activity.set(day, (activity.get(day) || 0) + 1);
    }
    const key = String(item.questionId), old = solvedMap.get(key);
    if (!old || new Date(item.selfMarkedAt || 0) > new Date(old.solvedAt || 0)) solvedMap.set(key, { _id: item.questionId, solvedAt: item.selfMarkedAt });
  }
  const solvedCoding = [...solvedMap.values()].sort((a, b) => new Date(b.solvedAt || 0) - new Date(a.solvedAt || 0));
  const recent = solvedCoding.slice(0, 10);
  const [questions, roadmap] = await Promise.all([
    CodingQuestion.find({ _id: { $in: [...solvedCoding.map(item => item._id), ...recentSubmissions.map(item => item.problemId)] } }).select('title difficulty').lean(),
    progress[0] ? Roadmap.findById(progress[0].roadmapId).select('title slug').lean() : null,
  ]);
  const totalTopics = progress[0] ? await RoadmapTopic.countDocuments({ roadmapId: progress[0].roadmapId }) : 0;
  const titles = new Map(questions.map(question => [String(question._id), question.title]));
  const difficultyCounts = { easy: 0, medium: 0, hard: 0 };
  const solvedIds = new Set(solvedCoding.map(item => String(item._id)));
  for (const question of questions) {
    if (solvedIds.has(String(question._id)) && Object.hasOwn(difficultyCounts, question.difficulty)) difficultyCounts[question.difficulty] += 1;
  }
  return sendSuccess(res, { data: {
    aptitudeSolvedCount,
    codingSolvedCount: solvedCoding.length,
    codingQuestionCount,
    submissionActivity: [...activity.keys()].sort().map(date => ({ date, count: activity.get(date) })),
    totalSolvedCount: aptitudeSolvedCount + solvedCoding.length,
    attemptedCodingCount: attemptedCoding.filter(id => !solvedIds.has(String(id))).length,
    codingSolvedByDifficulty: difficultyCounts,
    recentSubmissions: recentSubmissions.map(item => ({
      id: String(item._id), problemId: String(item.problemId), title: titles.get(String(item.problemId)) || 'Coding question',
      language: item.language, status: item.status, createdAt: item.createdAt,
    })),
    recentCodingQuestions: recent.filter(item => titles.has(String(item._id))).map(item => ({
      id: String(item._id), title: titles.get(String(item._id)), solvedAt: item.solvedAt,
    })),
    currentRoadmap: roadmap ? { title: roadmap.title, slug: roadmap.slug,
      percentage: totalTopics ? Math.round(progress[0].completedTopics.length / totalTopics * 100) : 0 } : null,
  } });
});
