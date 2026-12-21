document.addEventListener('DOMContentLoaded', () => {
  const loginForm = document.getElementById('loginForm');
  const registerForm = document.getElementById('registerForm');
  const authError = document.getElementById('authError');
  const PROFILE_URL = '/profile';

  checkAuth();

  async function checkAuth() {
    try {
      const res = await fetch('/api/auth/me');
      if (res.ok) {
        const user = await res.json();
        renderUserMenu(user);
      }
    } catch (e) {
      console.log('Не авторизован');
    }
  }

  function renderUserMenu(user) {
    const navEnterBtn = document.querySelector('.nav-enter');
    if (!navEnterBtn) return;
    const menu = document.createElement('div');
    menu.className = 'user-menu-container';
    menu.innerHTML = `
      <button class="user-menu-btn" type="button" aria-expanded="false">
        <img src="default-avatar.svg" class="user-avatar-mini" alt="">
        <span class="user-nickname"></span>
      </button>
      <div class="user-dropdown">
        <div class="user-dropdown-content">
          <a href="${PROFILE_URL}" class="dropdown-item">Профиль</a>
          ${user.role === 'admin' ? '<a href="/admin" class="dropdown-item">Админка</a>' : ''}
          <button id="logoutBtn" type="button" class="dropdown-item">Выйти</button>
        </div>
      </div>`;
    menu.querySelector('.user-nickname').textContent = user.nickname;
    if (typeof user.avatar_url === 'string' && user.avatar_url.startsWith('/uploads/avatars/')) {
      menu.querySelector('img').src = user.avatar_url;
    }
    navEnterBtn.replaceWith(menu);

    const menuButton = menu.querySelector('.user-menu-btn');
    menuButton.addEventListener('click', () => {
      const isOpen = menu.classList.toggle('is-open');
      menuButton.setAttribute('aria-expanded', String(isOpen));
    });

    document.getElementById('logoutBtn').addEventListener('click', async () => {
      await fetch('/api/auth/logout', { method: 'POST' });
      window.location.reload();
    });
  }

  document.querySelectorAll('.password-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const input = btn.previousElementSibling;
      const showPassword = input.type === 'password';
      input.type = showPassword ? 'text' : 'password';
      btn.classList.toggle('is-visible', showPassword);
      btn.title = showPassword ? 'Скрыть пароль' : 'Показать пароль';
      btn.setAttribute('aria-label', btn.title);
    });
  });

  const tabs = document.querySelectorAll('[data-auth-tab]');
  tabs.forEach(btn => {
    btn.addEventListener('click', () => {
      tabs.forEach(b => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      
      const mode = btn.dataset.authTab;
      if (mode === 'login') {
        loginForm.hidden = false;
        registerForm.hidden = true;
      } else {
        loginForm.hidden = true;
        registerForm.hidden = false;
      }
      if (authError) authError.hidden = true;
    });
  });

  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (authError) authError.hidden = true;
      const data = Object.fromEntries(new FormData(loginForm).entries());

      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data)
        });
        
        if (res.ok) {
          window.location.href = PROFILE_URL;
        } else {
          const result = await res.json();
          showError(result.error || 'Ошибка входа');
        }
      } catch (err) {
        showError('Ошибка сети');
      }
    });
  }

  if (registerForm) {
    registerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (authError) authError.hidden = true;

      const formData = new FormData(registerForm);
      const pass1 = formData.get('password');
      const pass2 = formData.get('password_repeat');

      if (pass1 !== pass2) {
        showError('Пароли не совпадают');
        return;
      }

      const data = Object.fromEntries(formData.entries());
      delete data.password_repeat;

      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data)
        });

        if (res.ok) {
          window.location.href = PROFILE_URL;
        } else {
          const result = await res.json();
          showError(result.error || 'Ошибка регистрации');
        }
      } catch (err) {
        showError('Ошибка сети');
      }
    });
  }

  function showError(msg) {
    if (authError) {
      authError.textContent = msg;
      authError.hidden = false;
    } else {
      alert(msg);
    }
  }
});
