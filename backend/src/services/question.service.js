import AptitudeQuestion from '../models/aptitudeQuestion.model.js';
import CodingQuestion from '../models/codingQuestion.model.js';
import { DEFAULT_LIMIT, DEFAULT_PAGE, MAX_LIMIT } from '../config/constants.js';
import { ApiError } from '../middleware/error.middleware.js';
import { escapeRegex } from '../utils/regex.js';
import { readFile } from 'node:fs/promises';

let questionBankPromise;
const questionBank = () => {
  questionBankPromise ||= readFile(new URL('../../scripts/data/questions.json', import.meta.url), 'utf8')
    .then(content => JSON.parse(content))
    .catch(() => []);
  return questionBankPromise;
};

const normalize = (value = '') => String(value).trim().toLowerCase();
const toInt = (v, fallback) => {
  const n = Number.parseInt(v, 10);
  return Number.isNaN(n) ? fallback : n;
};

const getPagination = ({ page, limit }) => {
  const parsedPage = Math.max(toInt(page, DEFAULT_PAGE), 1);
  const parsedLimit = Math.min(Math.max(toInt(limit, DEFAULT_LIMIT), 1), MAX_LIMIT);
  return { page: parsedPage, limit: parsedLimit, skip: (parsedPage - 1) * parsedLimit };
};

export const getAptitudeList = async (query = {}) => {
  const { topic, difficulty } = query;
  const { page, limit, skip } = getPagination(query);

  const filters = {};
  if (topic) {
    const safeTopic = escapeRegex(String(topic).trim());
    filters.topic = { $regex: new RegExp(`^${safeTopic}$`, 'i') };
  }
  if (difficulty) filters.difficulty = normalize(difficulty);

  const [items, total] = await Promise.all([
    AptitudeQuestion.find(filters)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    AptitudeQuestion.countDocuments(filters),
  ]);

  return { items, total, page, limit };
};

export const getAptitudeById = async ({ id }) => {
  const question = await AptitudeQuestion.findById(id).lean();
  if (!question) throw new ApiError('Aptitude question not found', 404, 'APTITUDE_NOT_FOUND');
  return question;
};

export const getHardAptitudeForPaidUsers = async (query = {}) => {
  const { page, limit, skip } = getPagination(query);
  const filters = { difficulty: 'hard' };

  const [items, total] = await Promise.all([
    AptitudeQuestion.find(filters)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    AptitudeQuestion.countDocuments(filters),
  ]);

  return { items, total, page, limit };
};

export const getCodingList = async (query = {}) => {
  const { difficulty, company, topic, search } = query;
  const { page, limit, skip } = getPagination(query);

  const filters = {};
  if (difficulty) filters.difficulty = normalize(difficulty);
  if (company) {
    const safeCompany = escapeRegex(String(company).trim());
    filters.company = { $regex: new RegExp(`^${safeCompany}$`, 'i') };
  }
  if (topic) {
    const safeTopic = escapeRegex(String(topic).trim());
    filters.topic = { $regex: new RegExp(`^${safeTopic}$`, 'i') };
  }

  if (search) {
    const keyword = escapeRegex(String(search).trim());
    filters.$or = [
      { title: { $regex: keyword, $options: 'i' } },
      { description: { $regex: keyword, $options: 'i' } },
      { topic: { $regex: keyword, $options: 'i' } },
      { company: { $regex: keyword, $options: 'i' } },
      { category: { $regex: keyword, $options: 'i' } },
    ];
  }

  const [items, total] = await Promise.all([
    CodingQuestion.find(filters)
      .select('-testCases')
      .sort({ createdAt: -1, _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    CodingQuestion.countDocuments(filters),
  ]);

  return { items: items, total, page, limit };
};


export async function checkCodingAccess(id, user) {
  if (typeof id !== 'string' || !/^[a-f0-9]{24}$/i.test(id)) throw new ApiError('Invalid problem ID', 400);
  const question = await CodingQuestion.findById(id).select('difficulty isPremium').lean();
  if (!question) throw new ApiError('Coding question not found', 404, 'CODING_NOT_FOUND');
}

export const getCodingById = async ({ id, user }) => {
  const question = await CodingQuestion.findById(id).lean();
  if (!question) throw new ApiError('Coding question not found', 404, 'CODING_NOT_FOUND');

  const normalizeField = value => String(value ?? '').trim().toLowerCase();
  const matches = (await questionBank()).filter(item => normalizeField(item.title) === normalizeField(question.title));
  const matchingSamples = matches.filter(item => normalizeField(item.sampleInput) === normalizeField(question.sampleInput) && normalizeField(item.sampleOutput) === normalizeField(question.sampleOutput));
  const sources = matches.length === 1 ? matches : matchingSamples;
  const cases = [...(question.testCases || []), ...sources.flatMap(source => source.testCases || [])];
  const seen = new Set();
  question.testCases = cases.map(({ input, output }) => ({ input, output }))
    .filter(item => { const key = JSON.stringify([item.input, item.output]); if (seen.has(key)) return false; seen.add(key); return true; });

  return question;
};

