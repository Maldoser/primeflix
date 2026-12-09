/* Entrada do painel: login e senha antes do token. */

const form = document.querySelector('#gate-form');
const errorBox = document.querySelector('#gate-error');
const submit = document.querySelector('#gate-submit');

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorBox.classList.add('hidden');
  submit.disabled = true;
  submit.textContent = 'Entrando...';

  try {
    const response = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        user: document.querySelector('#gate-user').value.trim(),
        password: document.querySelector('#gate-pass').value
      })
    });

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || 'Não foi possível entrar.');
    }

    location.replace('/admin');
  } catch (error) {
    errorBox.textContent = error.message;
    errorBox.classList.remove('hidden');
    submit.disabled = false;
    submit.textContent = 'Entrar';
  }
});

/* ---------- esqueci a senha ---------- */

const resetForm = document.querySelector('#reset-form');
const resetError = document.querySelector('#reset-error');
const resetSubmit = document.querySelector('#reset-submit');

resetForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  resetError.classList.add('hidden');
  resetSubmit.disabled = true;
  resetSubmit.textContent = 'Trocando...';

  try {
    const response = await fetch('/api/admin/reset', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-admin-token': document.querySelector('#reset-token').value.trim()
      },
      body: JSON.stringify({
        user: document.querySelector('#reset-user').value.trim(),
        password: document.querySelector('#reset-pass').value
      })
    });

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || 'Não foi possível trocar.');
    }

    location.replace('/admin');
  } catch (error) {
    resetError.textContent = error.message;
    resetError.classList.remove('hidden');
    resetSubmit.disabled = false;
    resetSubmit.textContent = 'Trocar login e senha';
  }
});
