import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const file = path => readFileSync(new URL('../../frontend/' + path, import.meta.url), 'utf8');
const html = file('pages/mock-interview-session.html');
const scripts = [...html.matchAll(/src="\.\.\/assets\/js\/(interview-vocabulary|mock-interview-session)\.js"/g)]
  .map(m => file('assets/js/' + m[1] + '.js')).join('\n');
const samples = [
  ['Java', 'JBM runs Bitcoin', 'JVM runs bytecode', 'JVM'],
  ['Python', 'numb pie', 'NumPy', 'Python'],
  ['C++', 'see plus plus', 'C++', 'STL'],
  ['JavaScript', 'a sink', 'async', 'JavaScript'],
  ['OOP', 'poly morphism', 'polymorphism', 'OOP'],
  ['Data Structures', 'a cue', 'a queue', 'queue'],
  ['Algorithms / DSA', 'memorization', 'memoization', 'DFS'],
  ['DBMS', 'dee bee em ess', 'DBMS', 'DBMS'],
  ['SQL', 'my sequel', 'MySQL', 'SQL'],
  ['MongoDB', 'mango d b', 'MongoDB', 'BSON'],
  ['Operating Systems', 'the colonel', 'the kernel', 'CPU'],
  ['Computer Networks', 'tee see pee', 'TCP', 'DNS'],
  ['System Design', 'cash', 'cache', 'Redis'],
  ['Node.js', 'note j s', 'Node.js', 'Node.js'],
  ['React', 'red ducks', 'Redux', 'JSX'],
  ['Spring Boot', 'spring boat', 'Spring Boot', 'JPA'],
  ['REST APIs', 'a pee eye', 'API', 'JWT'],
  ['Git & Version Control', 'get hub', 'GitHub', 'Git'],
  ['HR / Behavioral', 'steak holder', 'stakeholder', 'STAR'],
];

test('simulations cover every selectable interview topic', () => {
  const topics = vm.runInNewContext(file('assets/js/mock-interview.js').match(/const TOPICS = (\[[^\]]+\])/)[1]);
  expect(samples.map(row => row[0])).toEqual(topics);
});

// No audio, credentials or remote submissions. Exercise the actual page handlers.
async function simulate(withHints, rejectHints = false) {
  const element = () => ({
    classList: { add() {}, remove() {}, toggle() {} }, style: {}, children: [],
    set textContent(value) { this.value = value; this.children = []; },
    get textContent() { return this.value; },
    appendChild(child) { this.children.push(child); }, querySelector: () => null,
    setAttribute() {}, addEventListener(key, fn) { this[key] = fn; },
  });
  const nodes = Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(m => [m[1], element()]));
  const document = { getElementById: id => nodes[id], createElement: element };
  let engine;
  class SpeechRecognition {
    constructor() { if (withHints) this.phrases = []; }
    start() {
      engine = this;
      if (rejectHints && this.phrases.length) {
        this.onerror({ error: 'phrases-not-supported' });
        this.onend();
        return;
      }
      this.onstart();
    }
    stop() { this.onend(); }
  }
  const window = { location: new URL('https://example.test/?session=simulation'), SpeechRecognition,
    addEventListener() {}, scrollTo() {} };
  if (withHints) window.SpeechRecognitionPhrase = class { constructor(term) { this.term = term; } };
  const submitted = [];
  const turn = i => ({ role: 'interviewer', topic: samples[i]?.[0] || 'Other', content: 'Explain your approach.' });
  const fetch = async (url, opts) => {
    if (opts.method === 'POST') submitted.push(JSON.parse(opts.body).answer);
    const data = submitted.length ? { currentQuestionNumber: submitted.length + 1, nextQuestion: turn(submitted.length) }
      : { currentQuestionNumber: 1, questionLimit: 50, selectedTopics: samples.map(s => s[0]), messages: [turn(0)] };
    return { ok: true, json: async () => ({ data }) };
  };
  const localStorage = { getItem: key => key === 'authToken' ? 'fixture' : '{}' };
  vm.runInNewContext(scripts, { window, document, localStorage, URLSearchParams, fetch,
    AUTH_API_BASE_URL: '/mock', setInterval() {}, clearInterval() {} });
  await new Promise(resolve => setImmediate(resolve));
  for (const [topic, raw, expected, hint] of samples) {
    nodes.micRecordBtn.click();
    if (rejectHints) expect(engine.phrases).toHaveLength(0);
    else if (withHints) expect(engine.phrases.map(p => p.term)).toContain(hint);
    engine.onresult({ results: [{ isFinal: true, 0: { transcript: raw } }] });
    nodes.micRecordBtn.click();
    expect(nodes.voiceTranscript.textContent).toBe(raw);
    const choices = nodes.termChoices.children;
    expect(choices).toHaveLength(topic === 'Java' ? 2 : 1);
    for (const button of choices) button.click();
    expect(nodes.voiceTranscript.textContent).toBe(expected);
    for (const button of choices) button.click();
    expect(nodes.voiceTranscript.textContent).toBe(raw);
    for (const button of choices) button.click();
    await nodes.submitVoiceAnswerBtn.click();
    expect(submitted.at(-1)).toBe(expected);
  }
}

test.each([true, false])('simulated interview through submission with phrase hints %s', hints => simulate(hints));
test('interview retries unsupported hints automatically and retains corrections', () => simulate(true, true));

test('custom topics, résumé and HR sessions use scoped hints without copying private questions', () => {
  const window = {};
  vm.runInNewContext(file('assets/js/interview-vocabulary.js'), { window });
  const vocab = window.interviewVocabulary;
  expect(vocab('Explain this.', '', { selectedTopics: ['GraphQL'] }).hints).toContain('GraphQL');
  expect(vocab('Describe a time.', '', { interviewType: 'HR' }).hints).toContain('STAR');
  const hints = vocab('Describe your private project with React.', '', { interviewType: 'Resume Based' }).hints;
  expect(hints).toEqual(expect.arrayContaining(['JSX', 'portfolio']));
  expect(hints.join(' ')).not.toMatch(/private/);
  expect(vocab('Explain this.', 'Python', { selectedTopics: ['Python', 'Java'] }).hints).not.toContain('JVM');
});
