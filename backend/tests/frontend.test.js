import { jest } from '@jest/globals';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const script = name => (name === 'mock-interview-session' ? script('interview-vocabulary') + '\n' : '') +
  readFileSync(new URL('../../frontend/assets/js/' + name + '.js', import.meta.url), 'utf8');

test('coding filters wait for the catalog and switch questions without downloading it again', async () => {
  const controls = {};
  const element = () => ({
    value: 'all', addEventListener(event, handler) { this[event] = handler; },
    classList: { add: jest.fn() }, append: jest.fn(), replaceChildren: jest.fn(),
  });
  const document = {
    addEventListener: (event, handler) => handler(), createElement: element,
    getElementById: id => controls[id] ??= element(),
  };
  const items = ['easy', 'hard'].map(difficulty => ({ _id: difficulty, difficulty, title: difficulty + ' question' }));
  const fetch = jest.fn(async url => ({ ok: true, json: async () => ({
    data: url.includes('?') ? items : url.endsWith('/solved') ? { solved: false }
      : { ...items.find(q => url.endsWith(q._id)), testCases: [{ input: 'n=1', output: '1' }] },
  }) }));
  vm.runInNewContext(script('coding-question-browser'), { document, location: { search: '' },
    localStorage: { getItem: () => 'fixture' }, fetch, URLSearchParams });
  expect(controls.difficultyFilter.disabled).toBe(true);
  await new Promise(resolve => setImmediate(resolve));
  expect(controls.difficultyFilter.disabled).toBe(false);
  expect(controls.resultsMeta.textContent).toBe('2 questions');
  controls.difficultyFilter.value = 'Hard';
  await controls.difficultyFilter.change();
  expect(controls.problemTitle.textContent).toBe('hard question');
  expect(controls.resultsMeta.textContent).toBe('1 question matching your filters');
  expect(controls.markSolvedBtn.disabled).toBe(false);
  expect(fetch.mock.calls.filter(([url]) => url.includes('/coding?'))).toHaveLength(1);
});

test('interview openers cover every default topic at all three levels', async () => {
  const { pickOpener } = await import('../src/services/interviewOpeners.js');
  const topics = vm.runInNewContext(script('mock-interview').match(/const TOPICS = (\[[^\]]+\])/)[1]);
  expect(topics).toHaveLength(19);
  for (const topic of topics) {
    const questions = ['Beginner', 'Intermediate', 'Advanced'].map(level => pickOpener([topic], level).nextQuestion);
    expect(new Set(questions).size).toBe(3);
  }
  expect(pickOpener(['Custom'], 'Advanced')).toBeNull();
});

test('interview uses a one-time opener only for the right account and session', async () => {
  const html = readFileSync(new URL('../../frontend/pages/mock-interview-session.html', import.meta.url), 'utf8');
  const element = () => ({
    classList: { add() {}, remove() {}, toggle() {} }, style: {}, setAttribute() {},
    querySelector: () => null, appendChild() {}, addEventListener() {},
  });
  const controls = Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(m => [m[1], element()]));
  const document = { getElementById: id => controls[id], createElement: element };
  const window = { location: new URL('http://localhost/?session=abc'), SpeechRecognition: class {},
    addEventListener() {}, scrollTo() {} };
  const localStorage = { getItem: key => key === 'authToken' ? 'fixture' : '{"id":"me"}' };
  const start = { owner: 'me', sessionId: 'abc', expires: Date.now()+30000, question: 'Explain the JVM.',
    selectedTopics: ['Java'], questionLimit: 50 };
  let raw = JSON.stringify(start);
  const sessionStorage = { getItem: () => raw, removeItem: () => { raw = null; } };
  const fetch = jest.fn(async () => ({ ok: true, json: async () => ({ data: { ...start, currentQuestionNumber: 2 } }) }));
  const load = async () => {
    vm.runInNewContext(script('mock-interview-session'), { document, window, localStorage, sessionStorage,
      fetch, URLSearchParams, AUTH_API_BASE_URL: '/api', setInterval: jest.fn(), clearInterval: jest.fn() });
    await new Promise(resolve => setImmediate(resolve));
  };
  await load();
  expect(fetch).not.toHaveBeenCalled();
  expect(controls.qCounter.textContent).toBe('Question 1 of 50');
  expect(raw).toBeNull();
  for (const diff of [null, {owner:'other'}, {sessionId:'other'}, {expires:0}]) {
    raw = diff && JSON.stringify({ ...start, ...diff });
    await load();
    expect(controls.qCounter.textContent).toBe('Question 2 of 50');
  }
  expect(fetch).toHaveBeenCalledTimes(4);
});

test('voice interview requires final speech and retains it through a failed submit', async () => {
  const html = readFileSync(new URL('../../frontend/pages/mock-interview-session.html', import.meta.url), 'utf8');
  expect(html).not.toMatch(/<textarea|contenteditable|switchToTextBtn|answerInput/i);
  const element = () => ({
    classList: { add: jest.fn(), remove: jest.fn(), toggle: jest.fn() }, style: {},
    setAttribute: jest.fn(), querySelector: () => null, appendChild: jest.fn(),
    addEventListener(event, handler) { this[event] = handler; },
  });
  const controls = Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(m => [m[1], element()]));
  const document = { getElementById: id => controls[id], createElement: element };
  let engine;
  class SpeechRecognition {
    start() { engine = this; this.onstart(); }
    stop() { this.onend(); }
    speak(transcript, isFinal) { this.onresult({ results: [{ isFinal, 0: { transcript } }] }); }
  }
  const window = { location: new URL('http://localhost/?session=abc'), SpeechRecognition,
    addEventListener: jest.fn(), scrollTo: jest.fn() };
  const localStorage = { getItem: key => key === 'authToken' ? 'fixture' : '{}' };
  const fetch = jest.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { mode: 'text', currentQuestionNumber: 1,
      questionLimit: 2, messages: [{ role: 'interviewer', content: 'Explain arrays.' }] } }) })
    .mockResolvedValueOnce({ ok: false, json: async () => ({ message: 'Please retry.' }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ data: {
      currentQuestionNumber: 2, nextQuestion: { content: 'Explain indexing.' },
    } }) });
  vm.runInNewContext(script('mock-interview-session'), { document, window, localStorage, fetch, URLSearchParams,
    AUTH_API_BASE_URL: '/api', setInterval: jest.fn(), clearInterval: jest.fn() });
  await new Promise(resolve => setImmediate(resolve));
  const { micRecordBtn, submitVoiceAnswerBtn, voiceTranscript, retryMicBtn } = controls;
  expect(submitVoiceAnswerBtn.disabled).toBe(true);
  micRecordBtn.click();
  engine.onerror({ error: 'not-allowed' });
  engine.onend();
  expect(controls.voiceErrorMsg.textContent).toMatch(/Allow microphone/);
  retryMicBtn.click();
  engine.speak('Partial', false);
  micRecordBtn.click();
  expect(submitVoiceAnswerBtn.disabled).toBe(true);
  expect(controls.micStatusText.textContent).toMatch(/pause before stopping/);
  micRecordBtn.click();
  engine.speak('First attempt', true);
  micRecordBtn.click();
  controls.reRecordBtn.click();
  engine.onerror({ error: 'no-speech' });
  engine.onend();
  expect(voiceTranscript.textContent).toBe('First attempt');
  expect(controls.micStatusText.textContent).toMatch(/previous answer/);
  expect(submitVoiceAnswerBtn.disabled).toBe(false);
  controls.reRecordBtn.click();
  engine.onresult({ results: [
    { isFinal: true, 0: { transcript: 'Arrays store elements.' } },
    { isFinal: false, 0: { transcript: 'unfinished' } },
  ] });
  expect(submitVoiceAnswerBtn.disabled).toBe(true);
  micRecordBtn.click();
  expect(submitVoiceAnswerBtn.disabled).toBe(false);
  await submitVoiceAnswerBtn.click();
  expect(voiceTranscript.textContent).toBe('Arrays store elements.');
  await submitVoiceAnswerBtn.click();
  expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ answer: 'Arrays store elements.' });
  expect(voiceTranscript.textContent).toBe('');
  expect(controls.qCounter.textContent).toBe('Question 2 of 2');
  expect(submitVoiceAnswerBtn.disabled).toBe(true);
});

test('Java voice interview suggests reversible corrections and sends only reviewed wording', async () => {
  const html = readFileSync(new URL('../../frontend/pages/mock-interview-session.html', import.meta.url), 'utf8');
  const element = () => ({
    classList: { add() {}, remove() {}, toggle() {} }, style: {}, children: [],
    setAttribute() {}, querySelector: () => null, appendChild(child) { this.children.push(child); },
    addEventListener(event, callback) { this[event] = callback; },
  });
  const controls = Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(m => [m[1], element()]));
  const document = { getElementById: id => controls[id], createElement: element };
  let engine;
  class SpeechRecognition {
    phrases = [];
    start() { engine = this; this.onstart(); }
    stop() { this.onend(); }
  }
  const window = { location: new URL('http://localhost/?session=abc'), SpeechRecognition,
    SpeechRecognitionPhrase: class { constructor(phrase) { this.phrase = phrase; } },
    addEventListener() {}, scrollTo() {} };
  const localStorage = { getItem: key => key === 'authToken' ? 'fixture' : '{}' };
  const fetch = jest.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { currentQuestionNumber: 1, questionLimit: 5,
      selectedTopics: ['Java', 'System Design'], messages: [{ role: 'interviewer', content: 'Explain the JVM.' }] } }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ data: {
      currentQuestionNumber: 2, nextQuestion: { content: 'Explain Bitcoin.' },
    } }) });
  vm.runInNewContext(script('mock-interview-session'), { document, window, localStorage, fetch, URLSearchParams,
    AUTH_API_BASE_URL: '/api', setInterval: jest.fn(), clearInterval: jest.fn() });
  await new Promise(resolve => setImmediate(resolve));
  const { micRecordBtn, voiceTranscript, termChoices, termReview, submitVoiceAnswerBtn } = controls;
  const speak = text => {
    micRecordBtn.click();
    engine.onresult({ results: [{ isFinal: true, 0: { transcript: text } }] });
    micRecordBtn.click();
  };
  speak('J V M runs byte code.');
  expect(engine.phrases.map(p => p.phrase)).toContain('bytecode');
  expect(voiceTranscript.textContent).toBe('JVM runs bytecode.');
  expect(termReview.hidden).toBe(true);
  speak('JBM runs Bitcoin.');
  expect(voiceTranscript.textContent).toBe('JBM runs Bitcoin.');
  expect(termReview.hidden).toBe(false);
  const [jvm, bytecode] = termChoices.children;
  bytecode.click();
  jvm.click();
  expect(voiceTranscript.textContent).toBe('JVM runs bytecode.');
  bytecode.click();
  expect(voiceTranscript.textContent).toBe('JVM runs Bitcoin.');
  bytecode.click();
  micRecordBtn.click();
  engine.onend();
  expect(voiceTranscript.textContent).toBe('JVM runs bytecode.');
  await submitVoiceAnswerBtn.click();
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ answer: 'JVM runs bytecode.' });
  speak('Bitcoin is a digital currency.');
  expect(termReview.hidden).toBe(true);
  expect(voiceTranscript.textContent).toBe('Bitcoin is a digital currency.');
});

test('interview history links to a read-only report and renders its transcript', async () => {
  const elements = {};
  const element = () => ({
    classList: { add: jest.fn(), remove: jest.fn(), toggle: jest.fn() }, style: {},
    parentNode: { insertBefore: jest.fn() }, addEventListener: jest.fn(), setAttribute: jest.fn(),
  });
  const document = { getElementById: id => elements[id] ??= element(), createElement: element };
  const window = { location: new URL('http://localhost/mock-interview-report.html?session=abc') };
  const localStorage = { getItem: key => key === 'authToken' ? 'fixture' : '{}' };
  const data = { sessionId: 'abc', status: 'completed', selectedTopics: ['Java'], overallScore: 82,
    report: { summary: 'Good explanation.', strengths: ['Clarity'] },
    messages: [{ role: 'candidate', content: 'Example answer' }] };
  const fetch = jest.fn(async url => ({ ok: true, json: async () => ({ data: url.endsWith('/report') ? data : [data] }) }));
  for (const page of ['mock-interview-history', 'mock-interview-report']) {
    vm.runInNewContext(script(page), { document, window, localStorage, fetch, URLSearchParams, AUTH_API_BASE_URL: '/api' });
    await new Promise(resolve => setImmediate(resolve));
  }
  expect(fetch.mock.calls.map(([url, options]) => [url, options.method || 'GET'])).toEqual([
    ['/api/interviews', 'GET'], ['/api/interviews/abc/report', 'GET'],
  ]);
  expect(elements.historyGrid.innerHTML).toContain('mock-interview-report.html?session=abc');
  expect(elements.overallScoreVal.textContent).toBe(82);
  expect(elements.convLog.innerHTML).toContain('Example answer');
  const toggle = elements.convToggleBtn.addEventListener.mock.calls.find(([event]) => event === 'click')[1];
  for (const expanded of [true, false]) {
    elements.convLog.classList.toggle.mockReturnValueOnce(expanded);
    toggle();
    expect(elements.convLog.classList.toggle).toHaveBeenLastCalledWith('open');
    expect(elements.convToggleBtn.setAttribute).toHaveBeenLastCalledWith('aria-expanded', String(expanded));
  }
  expect(elements.reportContent.classList.remove).toHaveBeenCalledWith('hidden');
});

test.each([
  ['https://example.org', '/api'],
  ['https://career-prepare-hub.vercel.app', 'https://careerpreparehub.onrender.com/api'],
  ['http://localhost:5000', '/api'],
  ['http://localhost:5500', 'http://localhost:5000/api'],
])('API routing and Google credentials on %s', (origin, expected) => {
  const initialize = jest.fn();
  const id = { initialize, renderButton: jest.fn() };
  const window = { location: new URL(origin), google: { accounts: { id } } };
  const onCredential = jest.fn();
  const document = { querySelector: () => ({ content: 'test-id' }), getElementById: () => ({}) };
  vm.runInNewContext(script('auth-common') + '\nrenderGoogleSignIn({ onCredential });', { window, document, onCredential });
  expect(window.API_BASE_URL).toBe(expected);
  expect(initialize).toHaveBeenCalledWith(expect.objectContaining({ callback: onCredential, ux_mode: 'popup' }));
});

test.each([
  ['domains', { domainKey: 'webDevelopment' }],
  ['programming-languages', { langKey: 'typescript' }],
])('%s labels English-only resources accurately', async (name, dataset) => {
  const button = { dataset };
  const select = { value: 'tamil', addEventListener: jest.fn() };
  const document = { getElementById: () => select, querySelectorAll: () => [button] };
  await vm.runInNewContext(script(name), { document, AUTH_API_BASE_URL: '/api', fetch: async () => ({ ok: false }) });
  expect(button.textContent).toContain('English');
  expect(button.href).toMatch(/^https:/);
});
