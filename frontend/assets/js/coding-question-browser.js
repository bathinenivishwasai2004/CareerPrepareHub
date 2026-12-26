document.addEventListener('DOMContentLoaded', () => {
  const api = typeof AUTH_API_BASE_URL !== 'undefined' ? AUTH_API_BASE_URL : '/api';
  const $ = id => document.getElementById(id);
  let catalog = [], questions = [], index = 0, sequence = 0, currentQuestionId = null, markedSolved = false;
  const headers = () => localStorage.getItem('authToken') ? { Authorization: `Bearer ${localStorage.getItem('authToken')}` } : {};
  async function request(url) {
    const response = await fetch(url, { headers: headers() });
    const body = await response.json();
    if (!response.ok) throw new Error(body.message || 'Unable to load questions.');
    return body;
  }
  function text(id, value) { $(id).textContent = value || 'Not provided.'; }
  async function showQuestion(next) {
    if (!questions.length) return;
    index = Math.max(0, Math.min(next, questions.length - 1));
    const requestId = ++sequence;
    currentQuestionId = null;
    $('markSolvedBtn').disabled = true;
    $('markSolvedBtn').textContent = 'Loading progress…';
    $('problemTitle').textContent = questions[index].title;
    $('problemDifficulty').textContent = questions[index].difficulty;
    $('problemCompany').textContent = questions[index].company;
    $('activeQuestionStatus').textContent = `Question ${index + 1} / ${questions.length}`;
    for (const id of ['problemDescription', 'problemConstraints', 'problemSampleInput', 'problemSampleOutput', 'problemExplanation', 'questionTestCases']) $(id).textContent = 'Loading…';
    $('problemHints').replaceChildren();
    $('markSolvedStatus').textContent = '';
    try {
      const { data: q } = await request(`${api}/coding/${encodeURIComponent(questions[index]._id)}`);
      if (requestId !== sequence) return;
      currentQuestionId = q._id;
      text('problemDescription', q.description); text('problemConstraints', q.constraints);
      text('problemSampleInput', q.sampleInput); text('problemSampleOutput', q.sampleOutput); text('problemExplanation', q.explanation);
      $('prevQuestionBtn').disabled = index === 0; $('nextQuestionBtn').disabled = index === questions.length - 1;
      $('problemHints').replaceChildren(...(q.hints || []).map(h => { const li = document.createElement('li'); li.textContent = h; return li; }));
      $('problemHints').classList.add('hidden'); $('toggleHintsBtn').textContent = 'Show Hints';
      const cases = Array.isArray(q.testCases) ? q.testCases : [];
      $('questionTestCases').replaceChildren(...cases.map((tc, i) => {
        const section = document.createElement('section'); section.className = 'question-test-case';
        const title = document.createElement('h4'); title.textContent = `Test case ${i + 1}`;
        const inputLabel = document.createElement('strong'); inputLabel.textContent = 'Input';
        const input = document.createElement('pre'); input.className = 'code-block'; input.textContent = tc.input ?? '';
        const outputLabel = document.createElement('strong'); outputLabel.textContent = 'Expected output';
        const output = document.createElement('pre'); output.className = 'code-block'; output.textContent = tc.output === '' ? '(empty output)' : (tc.output ?? 'Not provided');
        section.append(title, inputLabel, input, outputLabel, output); return section;
      }));
      if (!cases.length) $('questionTestCases').textContent = 'No test cases are available for this question.';
      try {
        const progress = await request(`${api}/dashboard/coding/${encodeURIComponent(q._id)}/solved`);
        if (requestId !== sequence) return;
        markedSolved = progress.data.solved;
        $('markSolvedBtn').textContent = markedSolved ? '✓ Marked as solved · Undo' : 'Mark as solved';
        $('markSolvedBtn').disabled = false;
      } catch (error) {
        if (requestId !== sequence) return;
        $('markSolvedBtn').textContent = 'Progress unavailable';
        $('markSolvedStatus').textContent = error.message;
      }
    } catch (error) { if (requestId === sequence) text('problemTitle', error.message); }
  }
  async function load() {
    ++sequence;
    currentQuestionId = null;
    $('markSolvedBtn').disabled = true;
    $('resultsMeta').textContent = 'Loading questions…';
    $('prevQuestionBtn').disabled = true;
    $('nextQuestionBtn').disabled = true;
    const filters = [['companyFilter','company'], ['topicFilter','topic'], ['difficultyFilter','difficulty']]
      .map(([id, key]) => [key, $(id).value.trim().toLowerCase()])
      .filter(([, value]) => value !== 'all');
    questions = catalog.filter(question => filters.every(([key, value]) =>
      String(question[key] || '').trim().toLowerCase() === value));
    $('resultsMeta').textContent = `${questions.length} question${questions.length === 1 ? '' : 's'}${filters.length ? ' matching your filters' : ''}`;
    if (!questions.length) {
      $('markSolvedBtn').textContent = 'Mark as solved';
      $('markSolvedStatus').textContent = '';
      text('problemTitle', 'No questions found');
      for (const id of ['problemCompany', 'problemDifficulty', 'activeQuestionStatus', 'problemDescription', 'problemConstraints', 'problemSampleInput', 'problemSampleOutput', 'problemExplanation', 'questionTestCases']) $(id).textContent = '';
      $('problemHints').replaceChildren();
      return;
    }
    const linked = new URLSearchParams(location.search).get('questionId');
    const selected = questions.findIndex(q => q._id === linked);
    await showQuestion(selected < 0 ? 0 : selected);
  }
  async function init() {
    const selectors = ['companyFilter', 'topicFilter', 'difficultyFilter'].map($);
    selectors.forEach(control => { control.disabled = true; });
    try {
      let page = 1, pages = 1, all = [];
      do { const result = await request(`${api}/coding?page=${page}&limit=100`); all.push(...(result.data || [])); pages = result.meta?.pagination?.totalPages || 1; page++; } while (page <= pages);
      for (const [id, key] of [['companyFilter','company'], ['topicFilter','topic']]) {
        [...new Set(all.map(q => q[key]).filter(Boolean))].sort().forEach(value => { const option = document.createElement('option'); option.value = value; option.textContent = value; $(id).append(option); });
      }
      catalog = all;
      selectors.forEach(control => { control.disabled = false; });
      await load();
    } catch (error) { $('resultsMeta').textContent = error.message; }
  }
  for (const id of ['companyFilter','topicFilter','difficultyFilter']) $(id).addEventListener('change', load);
  $('prevQuestionBtn').addEventListener('click', () => showQuestion(index - 1));
  $('nextQuestionBtn').addEventListener('click', () => showQuestion(index + 1));
  $('markSolvedBtn').addEventListener('click', async () => {
    const questionId = currentQuestionId;
    if (!questionId) return;
    $('markSolvedBtn').disabled = true;
    $('markSolvedStatus').textContent = 'Saving…';
    try {
      const response = await fetch(`${api}/dashboard/coding/${encodeURIComponent(questionId)}/solved`, {
        method: 'PUT', headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify({ solved: !markedSolved }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Could not save progress.');
      localStorage.setItem('codingProgressChanged', String(Date.now()));
      if (questionId !== currentQuestionId) return;
      markedSolved = result.data.solved;
      $('markSolvedBtn').textContent = markedSolved ? '✓ Marked as solved · Undo' : 'Mark as solved';
      $('markSolvedStatus').textContent = markedSolved ? 'Saved to your dashboard.' : 'Removed from your self-marked progress.';
    } catch (error) { if (questionId === currentQuestionId) $('markSolvedStatus').textContent = error.message || 'Could not save progress.'; }
    finally { if (questionId === currentQuestionId) $('markSolvedBtn').disabled = false; }
  });
  $('toggleHintsBtn').addEventListener('click', () => { $('problemHints').classList.toggle('hidden'); $('toggleHintsBtn').textContent = $('problemHints').classList.contains('hidden') ? 'Show Hints' : 'Hide Hints'; });
  init();
});
