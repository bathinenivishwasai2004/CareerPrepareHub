document.addEventListener('DOMContentLoaded', async () => {
  const API_BASE_URL = typeof AUTH_API_BASE_URL !== 'undefined' ? AUTH_API_BASE_URL : (window.API_BASE_URL || ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') && window.location.port !== '5000' ? 'http://localhost:5000/api' : '/api'));
  const grid = document.getElementById('topicGrid');
  const status = document.getElementById('topicsStatus');

  const descriptions = {
    'Percentage': 'Foundation topic used in profit, loss, SI/CI, data interpretation, and quick comparisons.',
    'Profit and Loss': 'Learn marked price, discount, cost-price relationships, and shortcut-based calculations.',
    'Ratio and Proportion': 'Understand ratio balancing, direct variation, and proportional reasoning for word problems.',
    'Average': 'Solve weighted and replacement averages quickly for mixed-value datasets.',
    'Time and Work': 'Use efficiency and work-rate methods for individual and combined workforce problems.',
    'Speed, Distance and Time': 'Master relative speed, trains, boats-streams, and journey-based scenarios.',
    'Number System': 'Practice divisibility, remainders, factors, and base properties for objective exams.',
    'HCF and LCM': 'Build number relationship logic useful in synchronization and grouping questions.',
    'Simplification': 'Improve speed with BODMAS shortcuts, rounding logic, and quick expression solving.',
    'Alligation and Mixture': 'Learn ratio-based mixing techniques and alligation rule for concentration problems.',
    'Permutation and Combination': 'Count arrangements and selections with restriction-based and position-based rules.',
    'Probability': 'Understand favorable outcomes, conditional cases, and event-based reasoning.',
    'Area and Perimeter': 'Revise area, perimeter, and mensuration-based formulas commonly asked in aptitude tests.',
    'Algebra': 'Solve expressions, equations, and algebra-based aptitude shortcuts with confidence.',
    'Arithmetic Progression': 'Handle sequence patterns, nth term, and sum formulas in arithmetic progressions.',
    'Geometric Progression': 'Learn ratio-based sequence growth and sum formulas in geometric progressions.',
    'Coding and Decoding': 'Decode symbol, number, and alphabet patterns through transformation logic.',
    'Blood Relations': 'Build family-tree understanding for relation mapping and statement-based puzzles.'
  };

  function setStatus(message = '') {
    status.textContent = message;
    status.classList.toggle('hidden', !message);
  }

  function buildEnglishLink(langData = {}) {
    const item = langData.English;
    if (!item) return '';

    const href = item.link || '#';
    const channel = item.channel ? `<span class="channel">${item.channel}</span>` : '';

    return `
      <a class="lang-link" href="${href}" target="_blank" rel="noopener noreferrer">
        <strong>Open English Video</strong>
        ${channel}
      </a>
    `;
  }

  try {
    const response = await fetch(`${API_BASE_URL}/content/aptitude-topics-links`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    const data = payload?.data || {};
    const entries = Object.entries(data || {});

    if (!entries.length) {
      setStatus('No topic links found.');
      return;
    }

    grid.innerHTML = entries.map(([topic, langData]) => {
      const desc = descriptions[topic] || 'Topic resource available in English.';
      return `
        <article class="topic-card">
          <div class="topic-body">
            <h3>${topic}</h3>
            <p>${desc}</p>
            <div class="topic-links">
              ${buildEnglishLink(langData)}
            </div>
          </div>
        </article>
      `;
    }).join('');
  } catch (error) {
    setStatus(`Unable to load aptitude topic links. ${error.message}`);
  }
});
