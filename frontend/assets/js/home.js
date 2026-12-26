document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('copyrightYear').textContent = new Date().getFullYear();
  ensureSessionValidity();
  const API_BASE_URL = AUTH_API_BASE_URL;
  const currentUser = localStorage.getItem('authToken') ? getCurrentSessionUser() : null;
  const toggle = document.querySelector('.nav-toggle');
  const menu = document.getElementById('menu');
  const profile = document.getElementById('profileCircle');
  const card = document.getElementById('profileCard');
  const login = document.getElementById('navLoginBtn');
  const access = document.getElementById('accessDialog');
  const editor = document.getElementById('editProfileModal');
  const form = document.getElementById('editProfileForm');

  function setMenu(open) {
    toggle.setAttribute('aria-expanded', String(open));
    menu.classList.toggle('active', open);
  }

  function setProfile(open) {
    profile.setAttribute('aria-expanded', String(open));
    card.classList.toggle('hidden', !open);
  }

  toggle.addEventListener('click', () => setMenu(!menu.classList.contains('active')));
  profile.addEventListener('click', () => setProfile(card.classList.contains('hidden')));
  document.addEventListener('click', event => {
    if (!profile.contains(event.target) && !card.contains(event.target)) setProfile(false);
    if (!toggle.contains(event.target)) setMenu(false);
    // Keep the homepage public. Prompt only when a guest chooses a practice area.
    const link = event.target.closest('a[data-practice]');
    if (link && !getCurrentSessionUser()) {
      event.preventDefault();
      access.querySelector('a').href = login.href + '?next=' + encodeURIComponent(link.pathname.split('/').pop());
      access.showModal();
    }
  });

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (menu.classList.contains('active')) {
      setMenu(false);
      toggle.focus();
    }
    if (!card.classList.contains('hidden')) {
      setProfile(false);
      profile.focus();
    }
  });

  function showUser(user) {
    profile.textContent = (user.email || user.username || user.firstname || 'U').trim().charAt(0).toUpperCase();
    const details = document.getElementById('profileDetails');
    details.replaceChildren();
    for (const input of form.querySelectorAll('input')) {
      const name = document.createElement('dt');
      const value = document.createElement('dd');
      name.textContent = input.labels[0].textContent;
      value.textContent = user[input.name] || '–';
      details.append(name, value);
    }
  }

  async function loadDashboard() {
    const token = localStorage.getItem('authToken');
    if (!token) return;
    const headers = { Authorization: 'Bearer ' + token };
    try {
      const response = await fetch(API_BASE_URL + '/dashboard', { headers });
      if (!response.ok) throw new Error('Dashboard unavailable');
      const { data } = await response.json();
      if (!data) throw new Error('Missing dashboard data');
      document.getElementById('aptitudeSolvedCount').textContent = data.aptitudeSolvedCount ?? 0;
      document.getElementById('codingSolvedCount').textContent = data.codingSolvedCount ?? 0;
      const roadmap = data.currentRoadmap;
      document.getElementById('dashboardRoadmapStatus').textContent = roadmap ? roadmap.title + ' · ' + roadmap.percentage + '% complete' : 'No roadmap started yet.';
      if (roadmap?.slug) {
        const widget = document.getElementById('continueLearningWidget');
        widget.href = '/pages/roadmap-detail.html?slug=' + encodeURIComponent(roadmap.slug);
        widget.querySelector('strong').textContent = roadmap.title;
        widget.querySelector('.percent').textContent = roadmap.percentage + '%';
        widget.querySelector('progress').value = roadmap.percentage;
        widget.classList.remove('hidden');
        const link = document.getElementById('dashboardRoadmapLink');
        link.href = '/pages/roadmap-detail.html?slug=' + encodeURIComponent(roadmap.slug);
        link.classList.remove('hidden');
      }
      const list = document.getElementById('dashboardCodingList');
      const recent = Array.isArray(data.recentCodingQuestions) ? data.recentCodingQuestions.slice(0, 10) : [];
      document.getElementById('dashboardCodingStatus').textContent = recent.length ? '' : 'No coding questions solved yet.';
      list.replaceChildren(...recent.map(question => {
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.href = '/pages/coding-questions.html?questionId=' + encodeURIComponent(question.id);
        link.textContent = question.title;
        item.append(link);
        return item;
      }));
    } catch {
      document.getElementById('dashboardRoadmapStatus').textContent = 'Could not load roadmap progress.';
      document.getElementById('dashboardCodingStatus').textContent = 'Could not load solved questions.';
    }
  }

  if (currentUser) {
    login.classList.add('hidden');
    profile.classList.remove('hidden');
    showUser(currentUser);
    document.getElementById('faq').classList.add('hidden');
    document.getElementById('dashboard').classList.remove('hidden');
    const footerFaq = document.querySelector('footer a[href="#faq"]');
    footerFaq.href = '#dashboard';
    footerFaq.textContent = 'Dashboard';
    loadDashboard();
  } else {
    document.getElementById('faq').classList.remove('hidden');
  }

  document.getElementById('editProfileBtn').addEventListener('click', () => {
    const user = getCurrentSessionUser();
    for (const input of form.querySelectorAll('input')) input.value = user[input.name] || '';
    setProfile(false);
    editor.showModal();
  });
  for (const id of ['closeModalBtn', 'cancelModalBtn']) {
    document.getElementById(id).addEventListener('click', () => editor.close());
  }
  editor.addEventListener('close', () => profile.focus());
  form.addEventListener('submit', event => {
    event.preventDefault();
    const previous = getCurrentSessionUser();
    if (!previous) return;
    const updated = { ...previous };
    for (const [name, value] of new FormData(form)) updated[name] = value.trim();

    // Keep the existing browser-local profile and saved user list in sync.
    const users = JSON.parse(localStorage.getItem('users') || '[]');
    const index = users.findIndex(user =>
      (previous.email && user.email?.toLowerCase() === previous.email.toLowerCase()) ||
      (previous.username && user.username === previous.username)
    );
    if (index !== -1) {
      users[index] = { ...users[index], ...updated };
      localStorage.setItem('users', JSON.stringify(users));
    }
    localStorage.setItem('currentUser', JSON.stringify(updated));
    showUser(updated);
    editor.close();
    setProfile(true);
  });
  document.getElementById('logoutBtn').addEventListener('click', () => {
    clearSession();
    location.assign('/pages/home.html');
  });

  // ---------------- Aptitude Section Logic ----------------
  // This powers: data loading, option selection, show-answer confirmation modal,
  // correct/wrong highlighting, topic filter, previous/next navigation, and progress.
  const aptitudeEls = {
    topicFilter: document.getElementById('aptitudeTopicFilter'),
    progress: document.getElementById('aptitudeProgress'),
    questionNumber: document.getElementById('aptitudeQuestionNumber'),
    difficulty: document.getElementById('aptitudeDifficulty'),
    questionText: document.getElementById('aptitudeQuestionText'),
    optionsWrap: document.getElementById('aptitudeOptions'),
    showAnswerBtn: document.getElementById('showAnswerBtn'),
    answerPanel: document.getElementById('answerPanel'),
    correctAnswerText: document.getElementById('correctAnswerText'),
    explanationText: document.getElementById('explanationText'),
    prevBtn: document.getElementById('prevQuestionBtn'),
    nextBtn: document.getElementById('nextQuestionBtn'),
    statusMessage: document.getElementById('aptitudeStatusMessage'),
    modal: document.getElementById('answerConfirmModal'),
    modalYes: document.getElementById('confirmShowAnswerBtn'),
    modalNo: document.getElementById('cancelShowAnswerBtn')
  };

  const aptitudeSectionAvailable = Object.values(aptitudeEls).every(Boolean);

  if (aptitudeSectionAvailable) {
    const aptitudeState = {
      allQuestions: [],
      filteredQuestions: [],
      currentIndex: 0,
      selectedAnswersById: {},
      revealedById: {},
      activeTopic: 'all'
    };

    const getQuestionId = (question) => question.__id;

    const normalizeTopicLabel = (topicKey) =>
      topicKey
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (char) => char.toUpperCase());

    const getQuestionTopic = (question) =>
      question.topic || question.Topic || question.__topicKey || 'General';

    const setStatus = (message = '') => {
      aptitudeEls.statusMessage.textContent = message;
      aptitudeEls.statusMessage.classList.toggle('hidden', !message);
    };

    const closeAnswerModal = () => {
      aptitudeEls.modal.classList.add('hidden');
    };

    const openAnswerModal = () => {
      aptitudeEls.modal.classList.remove('hidden');
    };

    const updateNavigationControls = () => {
      const total = aptitudeState.filteredQuestions.length;
      aptitudeEls.prevBtn.disabled = aptitudeState.currentIndex <= 0;
      aptitudeEls.nextBtn.disabled = aptitudeState.currentIndex >= total - 1;
    };

    const updateProgress = () => {
      const total = aptitudeState.filteredQuestions.length;
      const current = total ? aptitudeState.currentIndex + 1 : 0;
      aptitudeEls.progress.textContent = `${current} / ${total}`;
    };

    const buildOptionButton = (optionText, optionIndex, question) => {
      const questionId = getQuestionId(question);
      const selectedAnswer = aptitudeState.selectedAnswersById[questionId];
      const isRevealed = !!aptitudeState.revealedById[questionId];
      const isSelected = selectedAnswer === optionText;
      const isCorrect = question.answer === optionText;

      const optionBtn = document.createElement('button');
      optionBtn.type = 'button';
      optionBtn.className = 'option-btn';
      optionBtn.setAttribute('role', 'radio');
      optionBtn.setAttribute('aria-checked', String(isSelected));
      optionBtn.textContent = `${String.fromCharCode(65 + optionIndex)}. ${optionText}`;

      if (isSelected) {
        optionBtn.classList.add('selected');
      }

      // After answer reveal: always highlight correct in green.
      // If selected option is wrong, highlight it in red.
      if (isRevealed) {
        if (isCorrect) optionBtn.classList.add('correct');
        if (isSelected && !isCorrect) optionBtn.classList.add('wrong');
      }

      optionBtn.addEventListener('click', () => {
        aptitudeState.selectedAnswersById[questionId] = optionText;
        renderQuestion();
      });

      return optionBtn;
    };

    const revealAnswerForCurrent = () => {
      const question = aptitudeState.filteredQuestions[aptitudeState.currentIndex];
      if (!question) return;

      const questionId = getQuestionId(question);
      aptitudeState.revealedById[questionId] = true;
      renderQuestion();
      closeAnswerModal();
    };

    const renderQuestion = () => {
      const question = aptitudeState.filteredQuestions[aptitudeState.currentIndex];
      const total = aptitudeState.filteredQuestions.length;

      if (!question || total === 0) {
        aptitudeEls.questionNumber.textContent = 'Q0';
        aptitudeEls.questionText.textContent = 'No questions found for this topic.';
        aptitudeEls.optionsWrap.innerHTML = '';
        aptitudeEls.answerPanel.classList.add('hidden');
        aptitudeEls.showAnswerBtn.disabled = true;
        aptitudeEls.prevBtn.disabled = true;
        aptitudeEls.nextBtn.disabled = true;
        aptitudeEls.difficulty.classList.add('hidden');
        updateProgress();
        return;
      }

      const questionId = getQuestionId(question);
      const isRevealed = !!aptitudeState.revealedById[questionId];
      const topic = getQuestionTopic(question);

      aptitudeEls.questionNumber.textContent = `Q${aptitudeState.currentIndex + 1}`;
      aptitudeEls.questionText.textContent = question.question;

      if (question.difficulty) {
        aptitudeEls.difficulty.textContent = question.difficulty;
        aptitudeEls.difficulty.classList.remove('hidden');
      } else {
        aptitudeEls.difficulty.classList.add('hidden');
      }

      aptitudeEls.optionsWrap.innerHTML = '';
      (question.options || []).forEach((option, optionIndex) => {
        aptitudeEls.optionsWrap.appendChild(buildOptionButton(option, optionIndex, question));
      });

      aptitudeEls.correctAnswerText.textContent = `${question.answer} (${topic})`;
      aptitudeEls.explanationText.textContent = question.explanation || 'No explanation available.';

      aptitudeEls.answerPanel.classList.toggle('hidden', !isRevealed);
      aptitudeEls.answerPanel.classList.toggle('show', isRevealed);

      aptitudeEls.showAnswerBtn.disabled = isRevealed;
      aptitudeEls.showAnswerBtn.textContent = isRevealed ? 'Answer Shown' : 'Show Answer';

      updateNavigationControls();
      updateProgress();
    };

    const applyTopicFilter = () => {
      const topic = aptitudeState.activeTopic;

      aptitudeState.filteredQuestions = topic === 'all'
        ? [...aptitudeState.allQuestions]
        : aptitudeState.allQuestions.filter((question) => question.__topicKey === topic);

      aptitudeState.currentIndex = 0;
      renderQuestion();
    };

    const populateTopicFilter = (topicKeys) => {
      const options = ['<option value="all">All Topics</option>'];
      topicKeys.forEach((topicKey) => {
        options.push(`<option value="${topicKey}">${normalizeTopicLabel(topicKey)}</option>`);
      });
      aptitudeEls.topicFilter.innerHTML = options.join('');
    };

    const loadAptitudeQuestions = async () => {
      try {
        setStatus('');
        const response = await fetch(`${API_BASE_URL}/aptitude`, {
          headers: localStorage.getItem('authToken') ? { Authorization: 'Bearer ' + localStorage.getItem('authToken') } : {},
        });
        if (!response.ok) {
          throw new Error(`Could not load dataset (HTTP ${response.status})`);
        }

        const data = await response.json();

        aptitudeState.allQuestions = (Array.isArray(data) ? data : []).map((question, index) => {
          const topicKey = (question.topicKey || question.topic || 'general').toLowerCase().replace(/\s+/g, '_');
          return {
            ...question,
            __topicKey: topicKey,
            __id: question._id || `${topicKey}-${index}`
          };
        });

        const topicKeys = [...new Set(aptitudeState.allQuestions.map((question) => question.__topicKey))];

        if (!aptitudeState.allQuestions.length) {
          setStatus('No aptitude questions available in dataset.');
        }

        populateTopicFilter(topicKeys);
        applyTopicFilter();
      } catch (error) {
        setStatus(`Unable to load aptitude questions. ${error.message}`);
      }
    };

    aptitudeEls.topicFilter.addEventListener('change', (event) => {
      aptitudeState.activeTopic = event.target.value;
      applyTopicFilter();
    });

    aptitudeEls.prevBtn.addEventListener('click', () => {
      if (aptitudeState.currentIndex > 0) {
        aptitudeState.currentIndex -= 1;
        renderQuestion();
      }
    });

    aptitudeEls.nextBtn.addEventListener('click', () => {
      if (aptitudeState.currentIndex < aptitudeState.filteredQuestions.length - 1) {
        aptitudeState.currentIndex += 1;
        renderQuestion();
      }
    });

    aptitudeEls.showAnswerBtn.addEventListener('click', () => {
      const question = aptitudeState.filteredQuestions[aptitudeState.currentIndex];
      if (!question) return;

      const questionId = getQuestionId(question);
      if (aptitudeState.revealedById[questionId]) return;
      openAnswerModal();
    });

    aptitudeEls.modalYes.addEventListener('click', revealAnswerForCurrent);
    aptitudeEls.modalNo.addEventListener('click', closeAnswerModal);
    aptitudeEls.modal.addEventListener('click', (event) => {
      if (event.target === aptitudeEls.modal) {
        closeAnswerModal();
      }
    });

    loadAptitudeQuestions();
  }
});
