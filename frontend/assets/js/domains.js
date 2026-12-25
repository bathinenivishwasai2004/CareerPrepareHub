const spokenLanguageSelect = document.getElementById('spokenLanguage');
const watchButtons = document.querySelectorAll('.watch-btn');
const API_BASE_URL = typeof AUTH_API_BASE_URL !== 'undefined' ? AUTH_API_BASE_URL : (window.API_BASE_URL || ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') && window.location.port !== '5000' ? 'http://localhost:5000/api' : '/api'));


// Add your own YouTube links below for each domain and spoken language.
let videoLinks = {
  webDevelopment: {
    english: 'https://www.youtube.com/watch?v=zJSY8tbf_ys',
  },
  mobileDevelopment: {
    english: 'https://www.youtube.com/watch?v=fis26HvvDII',
  },
  artificialIntelligence: {
    english: 'https://www.youtube.com/watch?v=EHBNe31y65s',
  },
  machineLearning: {
    english: 'https://www.youtube.com/watch?v=GwIo3gDZCVQ',
  },
  dataScience: {
    english: 'https://www.youtube.com/watch?v=ua-CiDNNj30',
  },
  cloudComputing: {
    english: 'https://www.youtube.com/watch?v=2LaAJq1lB1Q',
  },
  cyberSecurity: {
    english: 'https://www.youtube.com/watch?v=Gg_cwHFy9h0',
  },
  devOps: {
    english: 'https://www.youtube.com/watch?v=j5Zsa_eOXeY',
  },
  iot: {
    english: 'https://www.youtube.com/watch?v=QSIPNhOiMoE',
  },
  blockchain: {
    english: 'https://www.youtube.com/watch?v=gyMwXuJrbJQ',
  },
  gameDevelopment: {
    english: 'https://www.youtube.com/watch?v=gB1F9G0JXOo',
  },
};

function capitalize(word) {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function updateCardsBySpokenLanguage() {
  const selectedSpokenLanguage = spokenLanguageSelect?.value || 'english';

  watchButtons.forEach((button) => {
    const domainKey = button.dataset.domainKey;
    const links = videoLinks[domainKey] || {};
    const link = links[selectedSpokenLanguage];
    const fallback = !link || (selectedSpokenLanguage !== 'english' && link === links.english);
    const url = fallback ? links.english : link;
    if (url) button.href = url;
    else button.removeAttribute('href');
    button.textContent = !url ? 'Video unavailable' : fallback
      ? 'Open English video (fallback)'
      : 'Open ' + capitalize(selectedSpokenLanguage) + ' Video';
  });
}

spokenLanguageSelect?.addEventListener('change', updateCardsBySpokenLanguage);

async function init() {
  try {
    const response = await fetch(`${API_BASE_URL}/content/domain-videos`);
    if (response.ok) {
      const payload = await response.json();
      videoLinks = payload?.data || videoLinks;
    }
  } catch (_error) {
    // keep seeded fallback links
  }

  updateCardsBySpokenLanguage();
}

init();
