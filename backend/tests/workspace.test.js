import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../../frontend/assets/js/coding-questions.js', import.meta.url), 'utf8');
const functions = source.slice(source.indexOf('const QUESTION_WORKSPACE_STORAGE_PREFIX'), source.indexOf('function getCurrentQuestionId'));

test('drafts are isolated by account, question and language and preserve empty code', () => {
  const data = new Map();
  const localStorage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
  const { getQuestionState, saveQuestionState } = vm.runInNewContext(functions + '\n({ getQuestionState, saveQuestionState })', {
    localStorage, getSelectedLanguage: () => 'python', monacoLoaderState: null, console,
  });
  const signIn = id => {
    localStorage.setItem('authToken', 'fixture');
    localStorage.setItem('currentUser', JSON.stringify({ id }));
  };
  signIn('user-1');
  saveQuestionState('question-1', { code: '' }, 'python');
  saveQuestionState('question-1', { code: 'class Main {}' }, 'java');
  saveQuestionState('question-2', { code: 'other' }, 'python');
  expect(getQuestionState('question-1', 'python').code).toBe('');
  expect(getQuestionState('question-1', 'java').code).toBe('class Main {}');
  expect(getQuestionState('question-2', 'python').code).toBe('other');
  signIn('user-2');
  expect(getQuestionState('question-1', 'python')).toBeNull();
  localStorage.setItem('authToken', '');
  expect(getQuestionState('question-1', 'python')).toBeNull();
  expect([...data.keys()].some(key => key === 'careerprephub-question-workspaces')).toBe(false);
});
