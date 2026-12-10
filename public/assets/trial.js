/* Teste gratis - front-end sem framework */

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    headers: options.body ? { 'content-type': 'application/json' } : undefined,
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const error = new Error(data?.error || 'Não foi possível completar a ação.');
    error.status = response.status;
    error.code = data?.code;
    throw error;
  }
  return data;
}

function initTrial() {
  const form = document.querySelector('#trial-form');
  if (!form) return;

  const alertBox = document.querySelector('#trial-alert');
  const emailInput = document.querySelector('#trial-email');
  const termsInput = document.querySelector('#trial-terms');

  const prefill = new URLSearchParams(location.search).get('email');
  if (prefill && emailInput && !emailInput.value) {
    emailInput.value = prefill.trim();
  }
  const submit = document.querySelector('#trial-submit');
  const success = document.querySelector('#trial-success');
  const continueLink = document.querySelector('#trial-continue');
  const hoursLabel = document.querySelector('#trial-hours');
  const hoursNote = document.querySelector('#trial-hours-note');
  const planNote = document.querySelector('#trial-plan-note');

  function showAlert(message, kind = 'error') {
    alertBox.textContent = message;
    alertBox.classList.remove('hidden', 'is-ok', 'is-warn');
    if (kind === 'ok') alertBox.classList.add('is-ok');
    if (kind === 'warn') alertBox.classList.add('is-warn');
  }

  function clearAlert() {
    alertBox.classList.add('hidden');
    alertBox.textContent = '';
  }

  function setBusy(busy) {
    submit.disabled = busy;
    submit.textContent = busy ? 'Criando conta...' : 'Criar minha conta grátis';
  }

  async function loadInfo() {
    try {
      const info = await api('/api/trial');
      if (!info.enabled) {
        showAlert('O teste grátis está temporariamente indisponível. Escolha um plano para continuar.');
        submit.disabled = true;
        return;
      }
      if (info.label) {
        hoursLabel.textContent = info.label;
        hoursNote.textContent = info.label;
      }
      if (info.plan?.name) {
        planNote.textContent = info.plan.name;
      }
    } catch {
      /* mantem o texto padrao da pagina */
    }
  }

  async function loadSession() {
    try {
      const session = await api('/api/session');
      if (session.connected) {
        const trial = session.trial;
        if (trial && !trial.active && trial.status !== 'converted') {
          showAlert(
            `O teste de ${session.user.email} já terminou. Escolha um plano para continuar ou use outro e-mail para um novo teste.`,
            'warn'
          );
        } else {
          showAlert(
            `Você já está conectado como ${session.user.email}. Se quiser, continue para as preferências.`,
            'ok'
          );
        }
      }
    } catch {
      /* sem sessao: segue o fluxo normal */
    }
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearAlert();

    const email = emailInput.value.trim();
    if (!email || !email.includes('@')) {
      return showAlert('Informe um e-mail válido.');
    }
    if (!termsInput.checked) {
      return showAlert('Marque os termos e a política de privacidade para começar.');
    }

    setBusy(true);
    try {
      const data = await api('/api/trials', {
        method: 'POST',
        body: { email, terms: true }
      });

      const planId = data.trial?.planId || 'mensal';
      continueLink.href = `/configurar?plano=${encodeURIComponent(planId)}`;

      form.classList.add('hidden');
      success.classList.remove('hidden');
      success.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (error) {
      if (error.code === 'email_taken') {
        showAlert(
          'Esse e-mail já tem uma conta. Entre com a sua senha na configuração ou escolha um plano.'
        );
      } else if (error.code === 'trial_used') {
        showAlert('Este e-mail já usou o teste grátis. Escolha um plano para continuar.');
      } else {
        showAlert(error.message);
      }
    } finally {
      setBusy(false);
    }
  });

  loadInfo();
  loadSession();
}

initTrial();
