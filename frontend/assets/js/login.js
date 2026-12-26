const loginForm = document.getElementById('loginForm');
const identifierInput = document.getElementById('identifier');
const passwordInput = document.getElementById('password');
const loginTitle = document.getElementById('loginTitle');
const feedback = document.getElementById('loginFeedback');
const togglePasswordBtn = document.getElementById('togglePassword');

ensureSessionValidity();

const getLoginDestination = () => {
  const requested = new URLSearchParams(window.location.search).get('next');
  if (!requested) return 'home.html';
  try {
    const target = new URL(requested, window.location.href);
    if (target.origin !== window.location.origin || !/^\/pages\/[a-z0-9-]+\.html$/.test(target.pathname)) {
      return 'home.html';
    }
    return target.pathname + target.search + target.hash;
  } catch (_error) {
    return 'home.html';
  }
};

const activeSession = getCurrentSessionUser();
if (activeSession) {
  location.replace(getLoginDestination());
}


const showMessage = (message, isSuccess = false) => {
  feedback.textContent = message;
  feedback.classList.toggle('success', isSuccess);
};

const isIgnorableGoogleError = (message) =>
  typeof message === 'string' && message.toLowerCase().includes('did not return a credential');

const setButtonLoading = (button, isLoading, idleText) => {
  if (!button) return;
  button.disabled = isLoading;
  if (!button.dataset.defaultText) {
    button.dataset.defaultText = idleText || button.textContent.trim();
  }
  button.textContent = isLoading ? 'Please wait...' : button.dataset.defaultText;
};

const completeLogin = (payload, successMessage) => {
  persistSession(payload || {});
  if (loginTitle) loginTitle.textContent = 'Welcome!';
  showMessage(successMessage || 'Login successful. Redirecting...', true);
  try { loginForm?.reset(); } catch (_) {}

  setTimeout(() => {
    window.location.href = getLoginDestination();
  }, 400);
};


togglePasswordBtn.addEventListener('click', () => {
  const icon = togglePasswordBtn.querySelector('.eye');
  const showPassword = passwordInput.type === 'password';
  passwordInput.type = showPassword ? 'text' : 'password';
  icon.classList.toggle('fa-eye', !showPassword);
  icon.classList.toggle('fa-eye-slash', showPassword);
  icon.parentElement.setAttribute('aria-pressed', String(showPassword));
});

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  const identifier = identifierInput.value.trim();
  const password = passwordInput.value;

  if (!identifier || !password) {
    showMessage('Please enter both email/username and password.');
    return;
  }

  try {
    setButtonLoading(document.getElementById('loginBtn'), true, 'Login');
    const response = await fetch(`${AUTH_API_BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
    });

    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.message || 'Invalid credentials. Please try again.');
    }

    const payload = result?.data || {};
    completeLogin(payload, 'Login successful. Redirecting...');
  } catch (error) {
    showMessage(error.message || 'Unable to login right now.');
  } finally {
    setButtonLoading(document.getElementById('loginBtn'), false, 'Login');
  }
});

renderGoogleSignIn({
  mountId: 'googleLoginMount',
  onCredential: async ({ credential }) => {
    try {
      showMessage('Verifying Google credentials...', true);
      const response = await fetch(`${AUTH_API_BASE_URL}/auth/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.message || 'Google login failed.');
      }

      completeLogin(result.data || {}, 'Google login successful. Redirecting...');
    } catch (error) {
      showMessage(error.message || 'Google login failed.');
    }
  },
  onError: (message) => {
    if (!isIgnorableGoogleError(message)) {
      showMessage(message);
    }
  },
});
