import { jest } from '@jest/globals';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { seedCoding } from '../scripts/seed.js';
import CodingQuestion from '../src/models/codingQuestion.model.js';
import { getCodingById, checkCodingAccess } from '../src/services/question.service.js';

afterEach(() => jest.restoreAllMocks());

test('coding seed retains all source IDs and test cases including empty expected output', async () => {
  const write = jest.spyOn(CodingQuestion, 'bulkWrite').mockResolvedValue({});
  const bank = JSON.parse(readFileSync(new URL('../scripts/data/questions.json', import.meta.url)));
  expect(await seedCoding()).toBe(bank.length);
  const docs = write.mock.calls[0][0].map(op => op.updateOne.update.$set);
  expect(docs.map(d => d.sourceId)).toEqual(bank.map(d => d.sourceId));
  expect(docs.map(d => d.testCases)).toEqual(bank.map(d => d.testCases));
  const errors = docs.map(d => new CodingQuestion(d).validateSync()?.message).filter(Boolean);
  expect(errors.slice(0, 3)).toEqual([]);
});

test.each([1, 358, 448])('question %i exposes test inputs and outputs', async sourceId => {
  jest.spyOn(CodingQuestion, 'findById').mockReturnValue({
    lean: async () => ({ sourceId, testCases: [{ input: 'secret', isHidden: true }] }),
  });
  expect(await getCodingById({ id: 'id' })).toMatchObject({ sourceId, testCases: [{ input: 'secret' }] });
});

test('hard coding questions are available to free users', async () => {
  const id = '0123456789abcdef01234567';
  const query = { lean: async () => ({ difficulty: 'hard' }), select: () => query };
  jest.spyOn(CodingQuestion, 'findById').mockReturnValue(query);
  await expect(getCodingById({ id })).resolves.toMatchObject({ difficulty: 'hard' });
  await expect(checkCodingAccess(id)).resolves.toBeUndefined();
  await expect(checkCodingAccess(id, { role: 'paid' })).resolves.toBeUndefined();
});

test('queued browser request polls until the real verdict', async () => {
  const script = readFileSync(new URL('../../frontend/assets/js/coding-questions.js', import.meta.url), 'utf8');
  const states = ['RUNNING', 'Wrong Answer'];
  const fetch = jest.fn(async () => ({ ok: true, json: async () => ({ data: { status: states.shift() } }) }));
  const resolve = vm.runInNewContext(script.slice(script.indexOf('async function resolveVerdict'), script.indexOf('async function fetchCodingPages')) + 'resolveVerdict', {
    fetch, AbortSignal, API_BASE_URL: '/api', getAuthHeaders: () => ({}), setTimeout: fn => fn(),
  });
  const verdict = await resolve({ status: 202 }, { data: { submissionId: 'abc' } });
  expect(verdict.status).toBe('Wrong Answer');
  expect(fetch).toHaveBeenCalledTimes(2);
});
