(function () {
  'use strict';

  const API = typeof AUTH_API_BASE_URL !== 'undefined' ? AUTH_API_BASE_URL : (window.API_BASE_URL || ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') && window.location.port !== '5000' ? 'http://localhost:5000/api' : '/api'));


  const getToken = () => localStorage.getItem('authToken') || '';
  const getUser  = () => JSON.parse(localStorage.getItem('currentUser') || 'null');

  const user = getUser();
  if (!user || !getToken()) {
    window.location.href = 'login.html?next=' + encodeURIComponent(window.location.href);
    return;
  }

  const navBadge = document.getElementById('navUserBadge');
  if (navBadge) {
    navBadge.textContent = ((user.firstname || user.email || 'U')[0]).toUpperCase();
    navBadge.classList.remove('hidden');
  }

  // ── Get session ID from URL ──
  const params    = new URLSearchParams(window.location.search);
  const sessionId = params.get('session');
  if (!sessionId) {
    window.location.href = 'mock-interview.html';
    return;
  }

  // ── DOM refs ──
  const loadingEl           = document.getElementById('loadingState');
  const layoutEl            = document.getElementById('interviewLayout');
  const errorBanner         = document.getElementById('errorBanner');
  const messagesArea        = document.getElementById('messagesArea');
  const endBtn              = document.getElementById('endInterviewBtn');
  const qCounter            = document.getElementById('qCounter');
  const sideProgress        = document.getElementById('sideProgress');
  const sideTimer           = document.getElementById('sideTimer');
  const sideType            = document.getElementById('sideType');
  const sideDiff            = document.getElementById('sideDiff');
  const sideTopics          = document.getElementById('sideTopics');
  const answerArea          = document.getElementById('answerArea');
  const voiceAnswerContainer= document.getElementById('voiceAnswerContainer');
  const completeBanner      = document.getElementById('completeBanner');
  const viewReportBtn       = document.getElementById('viewReportBtn');

  // Voice Mode DOM refs
  const micRecordBtn        = document.getElementById('micRecordBtn');
  const micIcon             = document.getElementById('micIcon');
  const micStatusText       = document.getElementById('micStatusText');
  const recordingTimer      = document.getElementById('recordingTimer');
  const transcriptBox       = document.getElementById('transcriptBox');
  const transcript = document.getElementById('voiceTranscript');
  const termReview = document.getElementById('termReview');
  const termChoices = document.getElementById('termChoices');
  const submitVoiceAnswerBtn= document.getElementById('submitVoiceAnswerBtn');
  const reRecordBtn         = document.getElementById('reRecordBtn');
  const voiceErrorBanner    = document.getElementById('voiceErrorBanner');
  const voiceErrorTitle     = document.getElementById('voiceErrorTitle');
  const voiceErrorMsg       = document.getElementById('voiceErrorMsg');
  const retryMicBtn         = document.getElementById('retryMicBtn');

  // ── State ──
  let session             = null;
  let submitting          = false;
  let timerInterval       = null;
  let startTime           = Date.now();

  // Voice & Speech Recognition State
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  let recognition         = null;
  let recordSeconds       = 0;
  let recordTimerInterval = null;
  let currentTranscript   = '';
  let vocabulary = { hints: [], formats: [], choices: [] };
  let termButtons = [];
  let skipHints = false;

  // Restrict vocabulary to the current question. Some browsers expose no phrase API.
  function addSpeechHints(engine) {
    const Phrase = window.SpeechRecognitionPhrase;
    if (skipHints || !Phrase || !('phrases' in engine) || !vocabulary.hints.length) return;
    try {
      engine.phrases = vocabulary.hints.map(term => new Phrase(term, 3));
      return true;
    } catch { skipHints = true; }
  }

  function reviewTerms(raw) {
    termReview.hidden = true;
    termChoices.textContent = '';
    termButtons = [];
    const formatted = vocabulary.formats.reduce((text, [pattern, term]) => text.replace(pattern, term), raw);
    currentTranscript = formatted;
    const matches = vocabulary.choices.flatMap(([pattern, replacement]) =>
      Array.from(formatted.matchAll(pattern), match => ({
        start: match.index, original: match[0], replacement, applied: false,
      }))
    ).sort((a, b) => a.start - b.start || b.original.length - a.original.length);
    // Overlapping phrases (e.g. "my sequel" and "sequel") need one button.
    const edits = [];
    let end = 0;
    for (const match of matches) {
      if (match.start < end || match.original === match.replacement) continue;
      edits.push(match);
      end = match.start + match.original.length;
    }
    for (const edit of edits) {
      const button = document.createElement('button');
      button.type = 'button';
      const label = edit.original + ' → ' + edit.replacement;
      button.textContent = label;
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => {
        if (submitting || ending || recognition) return;
        edit.applied = !edit.applied;
        button.setAttribute('aria-pressed', String(edit.applied));
        button.textContent = (edit.applied ? '✓ ' : '') + label;
        let revised = formatted;
        for (const item of [...edits].reverse()) {
          if (item.applied) revised = revised.slice(0, item.start) + item.replacement +
            revised.slice(item.start + item.original.length);
        }
        transcript.textContent = currentTranscript = revised;
        updateControls();
      });
      termChoices.appendChild(button);
      termButtons.push(button);
    }
    termReview.hidden = !edits.length;
  }

  function showError(msg) {
    errorBanner.textContent = msg;
    errorBanner.classList.add('show');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function clearError() { errorBanner.classList.remove('show'); }

  // ── Timer ──
  function startTimer() {
    timerInterval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startTime) / 1000);
      const m = String(Math.floor(elapsed / 60)).padStart(2, '0');
      const s = String(elapsed % 60).padStart(2, '0');
      sideTimer.textContent = `${m}:${s}`;
    }, 1000);
  }

  // ── Text-To-Speech (TTS) for AI Questions ──
  function speakQuestion(text, btnEl) {
    if (recognition) return;
    if (!('speechSynthesis' in window)) {
      alert('Text-to-speech is not supported in this browser.');
      return;
    }

    if (window.speechSynthesis.speaking) {
      window.speechSynthesis.cancel();
      if (btnEl) btnEl.innerHTML = '<i class="fa-solid fa-volume-high"></i> Listen';
      return;
    }

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.0;
    utterance.pitch = 1.0;

    if (btnEl) btnEl.innerHTML = '<i class="fa-solid fa-square"></i> Stop';

    utterance.onend = () => {
      if (btnEl) btnEl.innerHTML = '<i class="fa-solid fa-volume-high"></i> Listen';
    };
    utterance.onerror = () => {
      if (btnEl) btnEl.innerHTML = '<i class="fa-solid fa-volume-high"></i> Listen';
    };

    window.speechSynthesis.speak(utterance);
  }

  // ── Render a message bubble ──
  function appendMessage(role, content, topic) {
    const isAI = role === 'interviewer';
    if (isAI && window.interviewVocabulary) vocabulary = window.interviewVocabulary(content, topic, session);
    const div = document.createElement('div');
    div.className = `msg ${isAI ? 'ai' : 'user'}`;

    let ttsBtnHtml = '';
    if (isAI) {
      ttsBtnHtml = `
        <button class="tts-play-btn" type="button" aria-label="Listen to question">
          <i class="fa-solid fa-volume-high"></i> Listen
        </button>
      `;
    }

    div.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
        <span class="msg-label">${isAI ? 'Interviewer' : 'You'}</span>
        ${ttsBtnHtml}
      </div>
      <div class="msg-bubble">${escapeHtml(content)}</div>
    `;

    const ttsBtn = div.querySelector('.tts-play-btn');
    if (ttsBtn) {
      ttsBtn.addEventListener('click', () => speakQuestion(content, ttsBtn));
    }

    messagesArea.appendChild(div);
    messagesArea.scrollTop = messagesArea.scrollHeight;
    return div;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br>');
  }

  // ── Show typing indicator ──
  function showTyping() {
    const div = document.createElement('div');
    div.className = 'msg ai';
    div.id = 'typingIndicator';
    div.innerHTML = `
      <span class="msg-label">Interviewer</span>
      <div class="msg-bubble typing-indicator">
        <span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span>
      </div>`;
    messagesArea.appendChild(div);
    messagesArea.scrollTop = messagesArea.scrollHeight;
  }

  function hideTyping() {
    const el = document.getElementById('typingIndicator');
    if (el) el.remove();
  }

  // ── Update sidebar and counter ──
  function updateSidebar(questionNumber, questionLimit) {
    sideProgress.textContent = `${questionNumber}/${questionLimit}`;
    qCounter.textContent = `Question ${questionNumber} of ${questionLimit}`;
  }

  function updateControls() {
    const busy = submitting || ending;
    for (const button of termButtons) button.disabled = busy || !!recognition;
    micRecordBtn.disabled = busy || !SpeechRecognition || (!!recognition && !listening);
    micRecordBtn.classList.toggle('recording', listening);
    micRecordBtn.setAttribute('aria-label', listening ? 'Stop recording' : 'Start recording answer');
    micIcon.className = listening ? 'fa-solid fa-square' : 'fa-solid fa-microphone';
    reRecordBtn.disabled = retryMicBtn.disabled = busy || !!recognition;
    submitVoiceAnswerBtn.disabled = busy || !!recognition || !currentTranscript || currentTranscript.length > 5000;
    endBtn.disabled = busy || !!recognition;
    viewReportBtn.disabled = busy;
  }

  function startRecording() {
    if (recognition || submitting || ending || !SpeechRecognition) return;
    clearError();
    clearVoiceError();
    window.speechSynthesis?.cancel();
    try {
      const engine = new SpeechRecognition();
      const previousAnswer = currentTranscript;
      let heardSpeech = false;
      recognition = engine;
      engine.continuous = true;
      engine.interimResults = true;
      engine.lang = 'en-US';
      const hinted = addSpeechHints(engine);
      let retryWithoutHints = false;
      let started = false;
      micStatusText.textContent = 'Waiting for microphone access…';
      updateControls();
      engine.onstart = () => {
        if (engine !== recognition) return;
        started = true;
        listening = true;
        termReview.hidden = true;
        currentTranscript = '';
        transcript.textContent = '';
        transcriptBox.classList.add('hidden');
        micStatusText.textContent = 'Listening… Tap the square to stop.';
        startRecordTimer();
        updateControls();
      };
      engine.onresult = event => {
        if (engine !== recognition) return;
        const results = Array.from(event.results);
        // A trailing interim phrase can disappear when recognition stops.
        // Keep the confirmed sentences available for review and retry.
        currentTranscript = results.filter(r => r.isFinal)
          .map(r => r[0].transcript.trim()).join(' ').trim();
        transcript.textContent = results.map(r => r[0].transcript.trim()).join(' ');
        heardSpeech ||= !!transcript.textContent.trim();
        transcriptBox.classList.toggle('hidden', !transcript.textContent);
        transcript.scrollTop = transcript.scrollHeight;
      };
      engine.onerror = event => {
        if (engine !== recognition) return;
        // Chrome may expose the phrase API but reject it at start. Wait for
        // onend before retrying once, never after speech or permission errors.
        retryWithoutHints = event.error === 'phrases-not-supported' && hinted && !started && !heardSpeech;
        if (event.error === 'phrases-not-supported') skipHints = true;
        if (retryWithoutHints) return;
        const errors = {
          'phrases-not-supported': 'Tap retry to record without vocabulary hints.',
          'not-allowed': 'Allow microphone access in your browser settings and retry.',
          'service-not-allowed': 'Speech recognition is blocked in this browser. Check your browser settings.',
          'audio-capture': 'Connect a microphone and check your audio settings.',
          'no-speech': 'No speech detected. Try speaking closer to the microphone.',
          network: 'Check your connection and retry speech recognition.',
        };
        showVoiceError('Recording interrupted', errors[event.error] || 'Could not recognize your speech. Please retry.');
      };
      engine.onend = () => {
        if (engine !== recognition) return;
        recognition = null;
        listening = false;
        clearInterval(recordTimerInterval);
        recordingTimer.classList.add('hidden');
        if (retryWithoutHints && !document.hidden) return startRecording();
        const restored = !currentTranscript && !!previousAnswer;
        if (restored) {
          currentTranscript = previousAnswer;
          termReview.hidden = !termButtons.length;
        } else {
          reviewTerms(currentTranscript);
        }
        transcript.textContent = currentTranscript;
        transcriptBox.classList.toggle('hidden', !currentTranscript);
        micStatusText.textContent = currentTranscript.length > 5000 ? 'Answer exceeds 5,000 characters. Record a shorter answer.'
          : restored ? 'No new answer captured. Review your previous answer below or record again.'
          : currentTranscript ? 'Check technical terms in your transcript. Re-record if needed before submitting.'
          : heardSpeech ? 'The browser did not finish transcribing. Record again and pause before stopping.'
          : 'No speech captured. Check your microphone, then tap it and wait for Listening before speaking.';
        updateControls();
      };
      engine.start();
    } catch {
      recognition = null;
      listening = false;
      micStatusText.textContent = 'Could not start recording.';
      showVoiceError('Microphone unavailable', 'Check your microphone permissions and retry.');
      updateControls();
    }
  }

  function startRecordTimer() {
    recordSeconds = 0;
    if (recordingTimer) {
      recordingTimer.classList.remove('hidden');
      recordingTimer.textContent = 'Recording... 00:00';
    }
    if (recordTimerInterval) clearInterval(recordTimerInterval);
    recordTimerInterval = setInterval(() => {
      recordSeconds++;
      const m = String(Math.floor(recordSeconds / 60)).padStart(2, '0');
      const s = String(recordSeconds % 60).padStart(2, '0');
      if (recordingTimer) recordingTimer.textContent = `Recording... ${m}:${s}`;
    }, 1000);
  }

  function showVoiceError(title, msg) {
    if (voiceErrorTitle) voiceErrorTitle.textContent = title;
    if (voiceErrorMsg) voiceErrorMsg.textContent = msg;
    if (voiceErrorBanner) voiceErrorBanner.style.display = 'block';
  }

  function clearVoiceError() {
    if (voiceErrorBanner) voiceErrorBanner.style.display = 'none';
  }

  let listening = false;
  let ending = false;
  micRecordBtn.addEventListener('click', () => {
    if (!listening) return startRecording();
    listening = false;
    micStatusText.textContent = 'Finishing transcript…';
    updateControls();
    recognition.stop();
  });
  reRecordBtn.addEventListener('click', startRecording);
  retryMicBtn.addEventListener('click', startRecording);
  window.addEventListener('pagehide', () => {
    recognition?.abort();
    window.speechSynthesis?.cancel();
    clearInterval(recordTimerInterval);
  });

  function takeOpeningQuestion() {
    try {
      const raw = sessionStorage.getItem('interviewStart');
      if (!raw) return null;
      sessionStorage.removeItem('interviewStart');
      const data = JSON.parse(raw);
      if (!data?.owner || data.owner !== (user.id || user._id) || data.sessionId !== sessionId ||
          !(data.expires > Date.now()) || !Array.isArray(data.selectedTopics) ||
          typeof data.question !== 'string' || !data.question.trim()) return null;
      return { ...data, currentQuestionNumber: 1, status: 'in_progress',
        messages: [{ role: 'interviewer', content: data.question, topic: data.topic, questionNumber: 1 }] };
    } catch { return null; }
  }

  // Reloads, history links and unavailable browser storage use the authenticated API.
  async function loadSession() {
    try {
      session = takeOpeningQuestion();
      if (!session) {
        const res = await fetch(`${API}/interviews/${sessionId}`, {
          headers: { 'Authorization': `Bearer ${getToken()}` },
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Session not found');
        session = data.data;
      }

      // Populate sidebar
      sideType.textContent = session.interviewType;
      sideDiff.textContent = session.difficulty;
      sideTopics.innerHTML = (session.selectedTopics || [])
        .map(t => `<span class="topic-pill-sm">${escapeHtml(t)}</span>`).join('');

      updateSidebar(session.currentQuestionNumber, session.questionLimit);

      updateControls();
      if (!SpeechRecognition) {
        retryMicBtn.hidden = true;
        micStatusText.textContent = 'Voice input unavailable';
        showVoiceError('Speech recognition unavailable', 'Open this interview in a supported browser such as Chrome over HTTPS or localhost.');
      }

      // If session is already completed, redirect to report
      if (session.status === 'completed') {
        window.location.href = `mock-interview-report.html?session=${sessionId}`;
        return;
      }

      // Render all existing messages
      (session.messages || []).forEach(m => appendMessage(m.role, m.content, m.topic));

      // Set timer start based on session start time
      if (session.startedAt) {
        startTime = new Date(session.startedAt).getTime();
      }

      loadingEl.classList.add('hidden');
      layoutEl.classList.remove('hidden');
      startTimer();

      if (session.currentQuestionNumber >= session.questionLimit &&
          session.messages?.some(m => m.role === 'candidate' && m.questionNumber === session.questionLimit)) {
        showCompleted();
      }
    } catch (err) {
      loadingEl.classList.add('hidden');
      showError(err.message || 'Failed to load interview session.');
    }
  }

  // ── Show completed state ──
  function showCompleted() {
    answerArea.classList.add('hidden');
    completeBanner.classList.remove('hidden');
    if (timerInterval) clearInterval(timerInterval);

  }

  // ── Submit answer ──
  submitVoiceAnswerBtn.addEventListener('click', async () => {
    if (submitVoiceAnswerBtn.disabled) return;
    const answer = currentTranscript;
    clearError();
    clearVoiceError();
    submitting = true;
    updateControls();
    submitVoiceAnswerBtn.textContent = 'Submitting…';
    showTyping();

    try {
      const res = await fetch(`${API}/interviews/${sessionId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${getToken()}` },
        body: JSON.stringify({ answer }),
      });
      const data = await res.json();
      hideTyping();

      if (!res.ok) throw new Error(data.message || 'Failed to get next question');

      appendMessage('candidate', answer);
      termButtons = [];
      termChoices.textContent = '';
      termReview.hidden = true;
      currentTranscript = '';
      transcript.textContent = '';
      transcriptBox.classList.add('hidden');
      micStatusText.textContent = 'Tap the microphone to answer.';
      const result = data.data;

      if (result.isInterviewComplete) {
        showCompleted();
      } else if (result.nextQuestion) {
        appendMessage('interviewer', result.nextQuestion.content, result.nextQuestion.topic);
        updateSidebar(result.currentQuestionNumber, session.questionLimit);
        session.currentQuestionNumber = result.currentQuestionNumber;
      }
    } catch (err) {
      hideTyping();
      showError(err.message || 'Failed to submit answer. Please try again.');
    } finally {
      submitting = false;
      submitVoiceAnswerBtn.textContent = 'Submit answer';
      updateControls();
    }
  });

  // ── End interview ──
  endBtn.addEventListener('click', async () => {
    if (!confirm(currentTranscript
      ? 'Your recording has not been submitted. End the interview and discard it? Only submitted answers will be evaluated.'
      : 'End the interview now? Your answers so far will be evaluated.')) return;
    clearError();
    ending = true;
    updateControls();
    endBtn.innerHTML = '<span class="spinner"></span> Generating report...';
    try {
      const res = await fetch(`${API}/interviews/${sessionId}/end`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${getToken()}` },
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.message || 'Failed to end interview');
      }
      if (timerInterval) clearInterval(timerInterval);

      window.location.href = `mock-interview-report.html?session=${sessionId}`;
    } catch (err) {
      showError(err.message);
      ending = false;
      updateControls();
      endBtn.innerHTML = '<i class="fa-solid fa-flag-checkered"></i> End Interview';
    }
  });

  // ── View report ──
  viewReportBtn.addEventListener('click', async () => {
    clearError();
    ending = true;
    updateControls();
    viewReportBtn.innerHTML = '<span class="spinner"></span> Generating Report...';
    try {
      const res = await fetch(`${API}/interviews/${sessionId}/end`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${getToken()}` },
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.message || 'Failed to generate report');
      }
      window.location.href = `mock-interview-report.html?session=${sessionId}`;
    } catch (err) {
      showError(err.message);
      ending = false;
      updateControls();
      viewReportBtn.textContent = 'Retry report';
    }
  });

  // ── Init ──
  loadSession();
})();
