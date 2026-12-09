/* Primeiro acesso: cria o login e a senha do painel. */

const form = document.querySelector('#setup-form');
const errorBox = document.querySelector('#setup-error');
const submit = document.querySelector('#setup-submit');

function fail(message) {
  errorBox.textContent = message;
  errorBox.classList.remove('hidden');
  submit.disabled = false;
  submit.textContent = 'Salvar e entrar';
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorBox.classList.add('hidden');

  const user = document.querySelector('#setup-user').value.trim();
  const password = document.querySelector('#setup-pass').value;
  const repeat = document.querySelector('#setup-pass2').value;

  if (password !== repeat) return fail('As duas senhas não são iguais.');
  if (password.length < 8) return fail('A senha precisa ter pelo menos 8 caracteres.');

  submit.disabled = true;
  submit.textContent = 'Salvando...';

  try {
    const response = await fetch('/api/admin/setup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ user, password })
    });

    if (!response.ok) {
      if (response.status === 403) {
        // Login já existe (outra aba ou clique duplo): vai para a tela de entrar.
        location.replace('/admin');
        return;
      }
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || 'Não foi possível salvar.');
    }

    location.replace('/admin');
  } catch (error) {
    fail(error.message);
  }
});
