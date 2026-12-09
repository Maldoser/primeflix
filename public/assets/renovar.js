const state = {
  token: '',
  account: null,
  plans: [],
  selectedPlanId: null,
  orderId: null,
  pollTimer: null,
  paymentMode: 'manual'
};

const els = {
  alert: document.querySelector('#renew-alert'),
  loading: document.querySelector('#renew-loading'),
  blocked: document.querySelector('#renew-blocked'),
  blockedText: document.querySelector('#renew-blocked-text'),
  content: document.querySelector('#renew-content'),
  email: document.querySelector('#renew-email'),
  planLabel: document.querySelector('#renew-plan-label'),
  title: document.querySelector('#renew-title'),
  subtitle: document.querySelector('#renew-subtitle'),
  currentPlan: document.querySelector('#renew-current-plan'),
  expiry: document.querySelector('#renew-expiry'),
  expiryLabel: document.querySelector('#renew-expiry-label'),
  plans: document.querySelector('#renew-plans'),
  submit: document.querySelector('#renew-submit'),
  note: document.querySelector('#renew-note'),
  payment: document.querySelector('#renew-payment'),
  pixNote: document.querySelector('#pix-note'),
  pixKey: document.querySelector('#pix-key'),
  pixName: document.querySelector('#pix-name'),
  pixAmount: document.querySelector('#pix-amount'),
  pixOrder: document.querySelector('#pix-order'),
  pixCopy: document.querySelector('#pix-copy'),
  poll: document.querySelector('#renew-poll'),
  success: document.querySelector('#renew-success'),
  newExpiry: document.querySelector('#renew-new-expiry')
};

function showAlert(message, ok = false) {
  els.alert.textContent = message;
  els.alert.classList.remove('hidden', 'is-ok');
  if (ok) els.alert.classList.add('is-ok');
}

function clearAlert() {
  els.alert.textContent = '';
  els.alert.classList.add('hidden');
}

function money(cents) {
  if (typeof cents !== 'number') return '—';
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  });
}

function formatDate(timestamp) {
  if (!timestamp) return '—';
  try {
    return new Date(timestamp).toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });
  } catch {
    return '—';
  }
}

function extractToken() {
  const parts = window.location.pathname.split('/').filter(Boolean);
  return parts[1] ? decodeURIComponent(parts[1]) : '';
}

function renderPlans() {
  if (!els.plans) return;
  els.plans.replaceChildren(
    ...state.plans.map((plan) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'renew-plan';
      button.dataset.planId = plan.id;
      button.setAttribute('role', 'radio');
      button.setAttribute(
        'aria-checked',
        String(plan.id === state.selectedPlanId)
      );

      const name = document.createElement('span');
      name.className = 'renew-plan-name';
      name.textContent = plan.name;

      const price = document.createElement('span');
      price.className = 'renew-plan-price';
      price.textContent = `${plan.price}${plan.periodSuffix || ''}`;

      const note = document.createElement('small');
      note.textContent = plan.billingNote || '';

      button.append(name, price, note);
      button.addEventListener('click', () => {
        if (state.orderId) return;
        state.selectedPlanId = plan.id;
        renderPlans();
        updateSubmitLabel();
      });
      return button;
    })
  );
  updateSubmitLabel();
}

function selectedPlan() {
  return state.plans.find((plan) => plan.id === state.selectedPlanId) || null;
}

function updateSubmitLabel() {
  const plan = selectedPlan();
  els.submit.textContent = plan
    ? `Gerar Pix de ${plan.price}`
    : 'Gerar Pix';
}

function renderAccount(account) {
  state.account = account;
  els.loading.classList.add('hidden');

  if (account.kind === 'deleted' || account.kind === 'unknown') {
    els.blocked.classList.remove('hidden');
    if (account.kind === 'deleted') {
      els.blockedText.textContent =
        'Esta conta já foi encerrada. Crie uma nova conta para voltar a assistir.';
    }
    return;
  }

  els.content.classList.remove('hidden');
  els.email.textContent = account.emailMasked;
  els.planLabel.textContent =
    account.kind === 'trial' || account.status.startsWith('trial')
      ? 'Conta de teste'
      : 'Assinante Prime Flix';

  const planName = account.planName || 'Mensal';
  els.currentPlan.textContent = planName;
  els.expiryLabel.textContent =
    account.kind === 'trial' || account.status.startsWith('trial')
      ? 'Teste vale até'
      : 'Válido até';
  els.expiry.textContent = formatDate(account.expiresAt);

  switch (account.status) {
    case 'active':
      els.title.textContent = 'Seu acesso está ativo.';
      els.subtitle.textContent =
        `Você pode adiantar a renovação quando quiser. O novo período ` +
        `é somado a partir de ${formatDate(account.expiresAt)}.`;
      break;
    case 'expiring':
      els.title.textContent =
        account.daysLeft <= 0
          ? 'Seu acesso vence hoje.'
          : `Faltam ${account.daysLeft} dia(s) para vencer.`;
      els.subtitle.textContent =
        'Renove agora para não perder o acesso e manter os addons instalados.';
      break;
    case 'expired':
      els.title.textContent = 'Seu acesso venceu.';
      els.subtitle.textContent =
        `Venceu em ${formatDate(account.expiresAt)}. Renove para voltar a assistir.`;
      break;
    case 'trial': {
      els.title.textContent = `Seu teste termina em ${account.hoursLeft}h.`;
      els.subtitle.textContent =
        'Assine agora para manter a conta, as preferências e os addons que você já escolheu.';
      break;
    }
    case 'trial_expired':
      els.title.textContent = 'Seu teste terminou.';
      els.subtitle.textContent =
        'Assine para continuar assistindo. A conta é mantida ao assinar.';
      break;
    default:
      els.title.textContent = 'Pronto para renovar.';
      els.subtitle.textContent = 'Escolha o plano abaixo.';
  }

  state.selectedPlanId =
    state.plans.find((plan) => plan.id === account.planId)?.id ||
    state.plans.find((plan) => plan.id === 'mensal')?.id ||
    state.plans[0]?.id ||
    null;
  renderPlans();
}

async function loadInfo() {
  const response = await fetch(
    `/api/renovar/${encodeURIComponent(state.token)}`
  );
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.error || 'Não foi possível carregar sua conta.');
  }
  state.account = data.account;
  state.plans = Array.isArray(data.plans) ? data.plans : [];
  state.paymentMode = data.paymentMode || 'manual';
  renderAccount(data.account);
}

async function createOrder() {
  const plan = selectedPlan();
  if (!plan) return;
  clearAlert();
  els.submit.disabled = true;
  els.submit.textContent = 'Gerando Pix...';

  try {
    const response = await fetch(
      `/api/renovar/${encodeURIComponent(state.token)}/order`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ planId: plan.id })
      }
    );
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(data?.error || 'Não foi possível gerar o Pix.');
    }

    const checkout = data.checkout || {};
    if (checkout.mode === 'off') {
      await loadInfo();
      showSuccess();
      return;
    }
    if (checkout.mode === 'mercadopago' && checkout.initPoint) {
      window.location.href = checkout.initPoint;
      return;
    }

    state.orderId = checkout.id;
    els.pixNote.textContent = checkout.note || 'Pague o Pix para renovar.';
    els.pixKey.textContent = checkout.pix?.key || '—';
    els.pixName.textContent = checkout.pix?.name || '—';
    els.pixAmount.textContent = checkout.pix?.amount || money(plan.priceCents);
    els.pixOrder.textContent = checkout.id;
    els.payment.classList.remove('hidden');
    els.note.classList.add('hidden');
    els.plans.classList.add('hidden');
    els.submit.disabled = true;
    els.submit.classList.add('hidden');
    startPolling();
  } catch (error) {
    showAlert(error.message || 'Falhou ao gerar o Pix.');
    els.submit.disabled = false;
    updateSubmitLabel();
  }
}

function stopPolling() {
  if (state.pollTimer) {
    clearInterval(state.pollTimer);
    state.pollTimer = null;
  }
}

function startPolling() {
  stopPolling();
  const check = async () => {
    if (!state.orderId) return;
    try {
      const response = await fetch(
        `/api/renovar/${encodeURIComponent(state.token)}/order/${encodeURIComponent(state.orderId)}`
      );
      const data = await response.json().catch(() => null);
      if (!response.ok) return;

      if (data.order?.status === 'paid' || data.order?.status === 'used') {
        stopPolling();
        if (data.account?.expiresAt) {
          state.account = data.account;
        }
        showSuccess();
        return;
      }
      if (data.order?.status === 'pending') {
        els.poll.textContent = 'Aguardando a confirmação do pagamento...';
      }
    } catch {
      /* tenta de novo na proxima rodada */
    }
  };
  check();
  state.pollTimer = setInterval(check, 5000);
}

function showSuccess() {
  if (state.account?.expiresAt) {
    els.expiry.textContent = formatDate(state.account.expiresAt);
    els.title.textContent = 'Acesso renovado.';
    els.subtitle.textContent =
      `Seu novo vencimento é ${formatDate(state.account.expiresAt)}.`;
  }
  els.plans.classList.add('hidden');
  els.payment.classList.add('hidden');
  els.submit.classList.add('hidden');
  els.note.classList.add('hidden');
  els.success.classList.remove('hidden');
  els.newExpiry.textContent = formatDate(state.account?.expiresAt);
  clearAlert();
}

async function copyPix() {
  const key = els.pixKey.textContent.trim();
  if (!key || key === '—') return;
  try {
    await navigator.clipboard.writeText(key);
    els.pixCopy.textContent = 'Copiado';
    setTimeout(() => {
      els.pixCopy.textContent = 'Copiar chave Pix';
    }, 1800);
  } catch {
    showAlert('Não foi possível copiar. Selecione a chave na tela.', true);
  }
}

async function start() {
  state.token = extractToken();
  if (!state.token) {
    els.loading.classList.add('hidden');
    els.blocked.classList.remove('hidden');
    return;
  }

  try {
    await loadInfo();
  } catch (error) {
    els.loading.classList.add('hidden');
    els.blocked.classList.remove('hidden');
    els.blockedText.textContent =
      error.message || 'O link pode ter expirado.';
  }
}

els.submit?.addEventListener('click', createOrder);
els.pixCopy?.addEventListener('click', copyPix);

start();
