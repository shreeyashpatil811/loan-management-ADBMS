(function () {
  const storageKey = 'loanpro_users';
  const sessionKey = 'loanpro_session';

  function getRegisteredUsers() {
    try {
      return JSON.parse(localStorage.getItem(storageKey)) || [];
    } catch (error) {
      return [];
    }
  }

  function setRegisteredUsers(users) {
    localStorage.setItem(storageKey, JSON.stringify(users));
  }

  function showToast(message, type = 'success') {
    const host = document.getElementById('toastHost');
    if (!host) return;

    const toast = document.createElement('div');
    toast.className = `toast-item ${type}`;
    toast.textContent = message;
    host.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('show');
    }, 20);

    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 250);
    }, 2600);
  }

  function validateEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  function clearFieldErrors() {
    document.querySelectorAll('.field-err').forEach((el) => {
      el.textContent = '';
    });
  }

  function setFieldError(id, message) {
    const el = document.getElementById(id);
    if (el) el.textContent = message;
  }

  function switchTab(tabName) {
    const tabLogin = document.getElementById('tab-login');
    const tabRegister = document.getElementById('tab-register');
    const loginForm = document.getElementById('loginForm');
    const registerForm = document.getElementById('registerForm');

    if (!tabLogin || !tabRegister || !loginForm || !registerForm) return;

    const isLogin = tabName === 'login';
    tabLogin.classList.toggle('active', isLogin);
    tabRegister.classList.toggle('active', !isLogin);
    loginForm.classList.toggle('active', isLogin);
    registerForm.classList.toggle('active', !isLogin);
    clearFieldErrors();
  }

  function togglePw(inputId, button) {
    const input = document.getElementById(inputId);
    const icon = button ? button.querySelector('i') : null;
    if (!input) return;

    const isHidden = input.type === 'password';
    input.type = isHidden ? 'text' : 'password';

    if (icon) {
      icon.classList.toggle('fa-eye', !isHidden);
      icon.classList.toggle('fa-eye-slash', isHidden);
    }
  }

  function handleLogin(event) {
    event.preventDefault();
    clearFieldErrors();

    const email = (document.getElementById('l-email') || {}).value.trim();
    const password = (document.getElementById('l-pass') || {}).value;

    if (!email) {
      setFieldError('err-l-email', 'Email is required.');
      return;
    }
    if (!validateEmail(email)) {
      setFieldError('err-l-email', 'Enter a valid email address.');
      return;
    }
    if (!password) {
      setFieldError('err-l-pass', 'Password is required.');
      return;
    }

    const registeredUsers = getRegisteredUsers();
    const match = registeredUsers.find((user) => user.email.toLowerCase() === email.toLowerCase());
    const isDemoUser = email.toLowerCase() === 'admin@loanpro.com' && password === 'admin123';

    if (isDemoUser || (match && match.password === password)) {
      const currentUser = {
        name: match ? match.name : 'Admin',
        email: email.toLowerCase(),
      };
      localStorage.setItem(sessionKey, JSON.stringify(currentUser));
      showToast('Login successful. Redirecting...', 'success');
      setTimeout(() => {
        window.location.href = 'index.html';
      }, 600);
      return;
    }

    setFieldError('err-l-email', 'Invalid email or password.');
    setFieldError('err-l-pass', 'Invalid email or password.');
    showToast('Login failed. Please try again.', 'error');
  }

  function handleRegister(event) {
    event.preventDefault();
    clearFieldErrors();

    const name = (document.getElementById('r-name') || {}).value.trim();
    const email = (document.getElementById('r-email') || {}).value.trim();
    const password = (document.getElementById('r-pass') || {}).value;
    const confirmPassword = (document.getElementById('r-confirm') || {}).value;

    if (!name) {
      setFieldError('err-r-name', 'Full name is required.');
      return;
    }
    if (!email) {
      setFieldError('err-r-email', 'Email is required.');
      return;
    }
    if (!validateEmail(email)) {
      setFieldError('err-r-email', 'Enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setFieldError('err-r-pass', 'Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setFieldError('err-r-confirm', 'Passwords do not match.');
      return;
    }

    const users = getRegisteredUsers();
    const emailExists = users.some((user) => user.email.toLowerCase() === email.toLowerCase());

    if (emailExists) {
      setFieldError('err-r-email', 'This email is already registered.');
      showToast('Account already exists.', 'error');
      return;
    }

    users.push({ name, email: email.toLowerCase(), password });
    setRegisteredUsers(users);
    localStorage.setItem(sessionKey, JSON.stringify({ name, email: email.toLowerCase() }));

    showToast('Registration successful. Redirecting...', 'success');
    setTimeout(() => {
      window.location.href = 'index.html';
    }, 600);
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (window.location.pathname.endsWith('login.html')) {
      const activeSession = localStorage.getItem(sessionKey);
      if (activeSession) {
        window.location.href = 'index.html';
        return;
      }
      const demoEmail = document.getElementById('l-email');
      if (demoEmail) demoEmail.value = 'admin@loanpro.com';
    }

    const loginForm = document.getElementById('loginForm');
    const registerForm = document.getElementById('registerForm');
    if (loginForm) loginForm.addEventListener('submit', handleLogin);
    if (registerForm) registerForm.addEventListener('submit', handleRegister);

    if (typeof window.switchTab === 'undefined') {
      window.switchTab = switchTab;
    }
    if (typeof window.togglePw === 'undefined') {
      window.togglePw = togglePw;
    }
  });
})();
