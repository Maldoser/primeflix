/* Prime Flix - front-end sem framework */

const money = (cents) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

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

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) {
    if (child == null || child === false) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

/* ---------- landing ---------- */

function planCard(plan) {
  const features = el(
    'ul',
    { class: 'plan-features' },
    plan.features.map((feature) => el('li', { text: feature }))
  );

  const included = el(
    'div',
    { class: 'plan-addons' },
    plan.included.map((item) =>
      el('span', { class: `addon-chip accent-${item.key}` }, [
        el('span', { class: 'dot' }),
        item.title
      ])
    )
  );

  const top = el('div', { class: 'plan-price-row' }, [
    plan.compareAt ? el('span', { class: 'plan-compare', text: plan.compareAt }) : null,
    el('span', { class: 'plan-price', text: plan.price }),
    el('span', { class: 'plan-period', text: plan.periodSuffix })
  ]);

  const card = el(
    'article',
    { class: `plan-card${plan.highlight ? ' is-featured' : ''}` },
    [
      plan.highlight ? el('span', { class: 'plan-badge', text: 'Melhor valor' }) : null,
      el('h3', { class: 'plan-name', text: plan.name }),
      el('p', { class: 'plan-tagline', text: plan.tagline }),
      top,
      el('span', { class: 'plan-once', text: plan.billingNote }),
      included,
      features,
      el('a', {
        class: `btn ${plan.highlight ? 'btn-primary' : 'btn-ghost'} btn-block`,
        href: `/configurar?plano=${encodeURIComponent(plan.id)}`,
        text: 'Quero esse plano'
      })
    ]
  );

  return card;
}

async function initLanding() {
  const grid = document.querySelector('#plan-grid');
  if (!grid) return;

  try {
    const data = await api('/api/plans');
    const plans = data.plans || [];
    if (!plans.length) {
      grid.replaceChildren(el('p', { class: 'muted', text: 'Nenhum plano disponível.' }));
      return;
    }
    grid.replaceChildren(...plans.map(planCard));
  } catch {
    grid.replaceChildren(
      el('p', { class: 'muted', text: 'Não foi possível carregar os planos agora. Recarregue a página.' })
    );
  }
}

/* ---------- wizard ---------- */

function initWizard() {
  const root = document.querySelector('.wizard-main');
  if (!root) return;

  const alertBox = document.querySelector('#alert');
  const reviewBanner = document.querySelector('#review-banner');
  const trialBanner = document.querySelector('#trial-banner');
  const panels = [...document.querySelectorAll('[data-panel]')];
  const progress = [...document.querySelectorAll('.progress li')];
  const planName = document.querySelector('#plan-name');
  const planTagline = document.querySelector('#plan-tagline');
  const planPrice = document.querySelector('#plan-price');
  const sidePlanName = document.querySelector('#side-plan-name');
  const sidePlanTagline = document.querySelector('#side-plan-tagline');
  const summaryAddons = document.querySelector('#summary-addons');
  const sideInstallCount = document.querySelector('#side-install-count');
  const sessionPill = document.querySelector('#session-pill');
  const disconnectBtn = document.querySelector('#disconnect-btn');

  const payBox = document.querySelector('#pay-box');
  const payTitle = document.querySelector('#pay-title');
  const payCopy = document.querySelector('#pay-copy');
  const payButton = document.querySelector('#pay-button');
  const payStatus = document.querySelector('#pay-status');
  const pixArea = document.querySelector('#pix-area');
  const pixKey = document.querySelector('#pix-key');
  const pixOrder = document.querySelector('#pix-order');
  const copyPix = document.querySelector('#copy-pix');
  const copyOrder = document.querySelector('#copy-order');

  const tabCreate = document.querySelector('#tab-create');
  const tabLogin = document.querySelector('#tab-login');
  const formCreate = document.querySelector('#form-create');
  const formLogin = document.querySelector('#form-login');
  const createSubmit = document.querySelector('#create-submit');
  const loginSubmit = document.querySelector('#login-submit');

  const addonsRoot = document.querySelector('#addons-root');
  const prefsSubmit = document.querySelector('#prefs-submit');
  const prefsBack = document.querySelector('#prefs-back');
  const advancedZone = document.querySelector('#advanced-zone');
  const advancedToggle = document.querySelector('#advanced-toggle');
  const advancedNote = document.querySelector('#advanced-note');
  const previewRoot = document.querySelector('#preview-root');
  const previewArea = document.querySelector('#preview-area');
  const successArea = document.querySelector('#success-area');
  const successTitle = document.querySelector('#success-title');
  const successCopy = document.querySelector('#success-copy');
  const successCredentials = document.querySelector('#success-credentials');
  const successEmail = document.querySelector('#success-email');
  const successPassword = document.querySelector('#success-password');
  const successExpires = document.querySelector('#success-expires');
  const trialActions = document.querySelector('#trial-actions');
  const trialCopy = document.querySelector('#trial-copy');
  const trialSubscribe = document.querySelector('#trial-subscribe');
  const trialAdjust = document.querySelector('#trial-adjust');
  const installBtn = document.querySelector('#install-btn');
  const installBack = document.querySelector('#install-back');
  const resultRoot = document.querySelector('#result-root');
  const presetButtons = [...document.querySelectorAll('.preset[data-preset]')];

  const state = {
    plans: [],
    plan: null,
    paymentMode: 'off',
    addons: [],
    configs: {},
    session: null,
    orderId: new URLSearchParams(location.search).get('pedido') || '',
    orderPaid: false,
    checkout: null,
    orderStatus: null,
    orderEmail: '',
    step: 1,
    preview: null,
    preset: 'recomendado',
    showAdvanced: false,
    review: false,
    trial: null,
    trialAccess: null,
    pollTimer: null
  };

  /* ---- basics ---- */

  function goTo(step) {
    state.step = step;
    for (const panel of panels) {
      panel.classList.toggle('hidden', Number(panel.dataset.panel) !== step);
    }
    for (const item of progress) {
      const value = Number(item.dataset.step);
      item.classList.toggle('is-active', value === step);
      item.classList.toggle('is-done', value < step);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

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

  function setBusy(button, busy, label) {
    button.disabled = busy;
    if (label) button.textContent = busy ? label.busy : label.idle;
  }

  function setSession(session) {
    state.session = session;
    if (session) {
      sessionPill.textContent = session.email;
      sessionPill.classList.remove('hidden');
      disconnectBtn.classList.remove('hidden');
    } else {
      sessionPill.textContent = '';
      sessionPill.classList.add('hidden');
      disconnectBtn.classList.add('hidden');
    }
  }

  function formatDate(timestamp) {
    try {
      return new Date(timestamp).toLocaleString('pt-BR', {
        dateStyle: 'short',
        timeStyle: 'short'
      });
    } catch {
      return '';
    }
  }

  function setTrial(trial) {
    state.trial = trial;
    if (!trialBanner) return;

    if (trial?.active) {
      trialBanner.className = 'trial-banner is-ok';
      trialBanner.textContent =
        `Teste grátis ativo até ${formatDate(trial.expiresAt)}. ` +
        'Se você não assinar até lá, a conta será encerrada.';
      return;
    }
    if (trial && trial.status !== 'converted') {
      trialBanner.className = 'trial-banner is-warn';
      trialBanner.textContent =
        'Seu teste grátis terminou. Escolha um plano para continuar com tudo configurado.';
      return;
    }
    trialBanner.className = 'trial-banner hidden';
    trialBanner.textContent = '';
  }

  function setTab(tab) {
    const create = tab === 'create';
    tabCreate.classList.toggle('is-active', create);
    tabLogin.classList.toggle('is-active', !create);
    tabCreate.setAttribute('aria-selected', String(create));
    tabLogin.setAttribute('aria-selected', String(!create));
    formCreate.classList.toggle('hidden', !create);
    formLogin.classList.toggle('hidden', create);
    clearAlert();
  }

  /* ---- plan + addon data ---- */

  function renderPlan() {
    const plan = state.plan;
    planName.textContent = `Plano ${plan.name}`;
    planTagline.textContent = plan.tagline;
    planPrice.textContent = `${plan.price}${plan.periodSuffix}`;
    sidePlanName.textContent = `Plano ${plan.name}`;
    sidePlanTagline.textContent = plan.tagline;

    summaryAddons.replaceChildren(
      ...plan.included.map((item) =>
        el('div', { class: 'summary-item' }, [
          el('span', { class: `dot accent-${item.key}` }),
          item.title,
          el('small', { text: 'incluído' })
        ])
      )
    );
    sideInstallCount.textContent = 'Tudo é aplicado na sua conta em 1 clique.';
  }

  function resetConfigs() {
    state.configs = {};
    for (const addon of state.addons) {
      state.configs[addon.key] = JSON.parse(JSON.stringify(addon.defaults));
    }
  }

  /** Aplica escolhas ja salvas (do servidor ou da propria aba) em cima do padrao. */
  function applyConfigs(source) {
    if (!source || typeof source !== 'object') return false;
    let changed = false;
    for (const addon of state.addons) {
      const saved = source[addon.key];
      if (!saved || typeof saved !== 'object') continue;
      const current = state.configs[addon.key] || {};
      for (const key of Object.keys(current)) {
        if (!(key in saved)) continue;
        const next = saved[key];
        if (JSON.stringify(current[key]) !== JSON.stringify(next)) changed = true;
        current[key] = Array.isArray(next) ? [...next] : next;
      }
    }
    return changed;
  }

  /* ---- payment ---- */

  function stopPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  function setPaidUi(paid) {
    state.orderPaid = paid;
    if (paid) {
      payStatus.textContent = 'Pagamento confirmado';
      payStatus.classList.remove('hidden');
      payButton.classList.add('hidden');
      pixArea.classList.add('hidden');
      payTitle.textContent = 'Pagamento confirmado';
      payCopy.textContent = 'Tudo certo. Agora aplique as preferências.';
    } else {
      payStatus.classList.add('hidden');
      payButton.classList.remove('hidden');
      payButton.disabled = false;
      payButton.textContent = 'Pagar e liberar instalação';
      pixArea.classList.add('hidden');
      payTitle.textContent = 'Pagamento';
      payCopy.textContent = 'Finalize o pagamento para liberar a instalação.';
    }
  }

  function showPix(checkout) {
    payTitle.textContent = 'Pague o Pix para liberar';
    payCopy.textContent = 'Use a chave abaixo. A instalação é liberada depois da confirmação.';
    payStatus.textContent = 'Aguardando pagamento';
    payStatus.classList.remove('hidden');
    payButton.classList.add('hidden');
    if (checkout?.pix?.key) {
      pixKey.textContent = checkout.pix.key;
      pixOrder.textContent = checkout.id || state.orderId || '';
      pixArea.classList.remove('hidden');
    }
    installBtn.disabled = true;
    installBtn.textContent = 'Aguardando pagamento';
    startPolling();
  }

  function renderUsedOrder(order = {}) {
    stopPolling();
    state.orderStatus = 'used';
    state.orderPaid = false;
    state.orderEmail = order.email || state.orderEmail || '';

    payBox.classList.add('hidden');
    previewArea.classList.add('hidden');
    successArea.classList.remove('hidden');
    goTo(3);

    successTitle.textContent = 'Conta já configurada.';
    successCopy.textContent = state.orderEmail
      ? `Este pedido já foi usado e a conta ${state.orderEmail} está com as preferências aplicadas. Entre no app com esse e-mail e a senha que você criou.`
      : 'Este pedido já foi usado e a conta está com as preferências aplicadas. Entre no app com o e-mail e a senha que você criou.';

    successCredentials.classList.add('hidden');
    trialActions.classList.add('hidden');
    resultRoot.replaceChildren(
      el('p', {
        class: 'hint',
        text: 'Se algum addon não aparecer, abra o app e aguarde alguns segundos. A instalação já foi feita nesta conta.'
      })
    );

    sessionStorage.removeItem('stremioOrder');
    sessionStorage.removeItem('stremioConfigs');
  }

  async function checkOrder() {
    if (!state.orderId) return false;
    try {
      const data = await api(`/api/orders/${encodeURIComponent(state.orderId)}`);
      state.orderStatus = data.order.status;
      if (data.order.status === 'paid') {
        stopPolling();
        setPaidUi(true);
        refreshGate();
        return true;
      }
      if (data.order.status === 'used') {
        renderUsedOrder(data.order);
        return false;
      }
      payStatus.textContent = 'Aguardando confirmação do Pix';
      payStatus.classList.remove('hidden');
      return false;
    } catch {
      showAlert('Não encontramos esse pedido. Gere o pagamento de novo.');
      return false;
    }
  }

  function startPolling() {
    stopPolling();
    state.pollTimer = setInterval(async () => {
      const paid = await checkOrder();
      if (paid) stopPolling();
    }, 8000);
  }

  async function createPayment() {
    clearAlert();
    payButton.disabled = true;
    payButton.textContent = 'Gerando...';
    try {
      const data = await api('/api/orders', {
        method: 'POST',
        body: { planId: state.plan.id }
      });
      const checkout = data.checkout;
      state.orderId = checkout.id;
      state.checkout = checkout;
      state.orderPaid = false;
      state.orderStatus = checkout.status;
      sessionStorage.setItem('stremioOrder', JSON.stringify({ planId: state.plan.id, checkout }));
      sessionStorage.setItem('stremioConfigs', JSON.stringify({ planId: state.plan.id, configs: state.configs }));

      const url = new URL(location.href);
      url.searchParams.set('plano', state.plan.id);
      url.searchParams.set('pedido', checkout.id);
      history.replaceState({}, '', url);

      if (checkout.mode === 'mercadopago' && checkout.initPoint) {
        location.href = checkout.initPoint;
        return;
      }

      showPix(checkout);
    } catch (error) {
      showAlert(error.message);
      payButton.disabled = false;
      payButton.textContent = 'Pagar e liberar instalação';
    }
  }

  async function preparePayment() {
    if (state.paymentMode === 'off' || state.trial?.active) {
      payBox.classList.add('hidden');
      installBtn.disabled = false;
      installBtn.textContent = 'Instalar agora';
      return;
    }

    payBox.classList.remove('hidden');

    if (state.orderId) {
      const paid = await checkOrder();
      if (paid) return;
      if (state.orderStatus === 'used') return;
    }

    if (state.checkout?.pix?.key) {
      showPix(state.checkout);
      return;
    }

    setPaidUi(false);
    installBtn.disabled = true;
    installBtn.textContent = 'Aguardando pagamento';
  }

  function refreshGate() {
    if (state.paymentMode === 'off' || state.trial?.active) {
      payBox.classList.add('hidden');
      installBtn.disabled = false;
      installBtn.textContent = 'Instalar agora';
      return;
    }

    payBox.classList.remove('hidden');

    if (state.orderStatus === 'used') {
      payBox.classList.add('hidden');
      installBtn.disabled = true;
      installBtn.textContent = 'Conta já configurada';
      return;
    }

    if (state.orderPaid) {
      setPaidUi(true);
      installBtn.disabled = false;
      installBtn.textContent = 'Instalar agora';
    } else {
      installBtn.disabled = true;
      installBtn.textContent = state.orderStatus === 'used' ? 'Pedido já utilizado' : 'Aguardando pagamento';
    }
  }

  payButton.addEventListener('click', createPayment);

  copyPix.addEventListener('click', async () => {
    const text = pixKey.textContent || '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      copyPix.textContent = 'Copiado';
      setTimeout(() => {
        copyPix.textContent = 'Copiar';
      }, 1600);
    } catch {
      showAlert('Não foi possível copiar. Selecione a chave manualmente.');
    }
  });

  copyOrder.addEventListener('click', async () => {
    const text = pixOrder.textContent || '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      copyOrder.textContent = 'Copiado';
      setTimeout(() => {
        copyOrder.textContent = 'Copiar pedido';
      }, 1600);
    } catch {
      showAlert('Não foi possível copiar. Selecione o código manualmente.');
    }
  });

  /* ---- account forms ---- */

  tabCreate.addEventListener('click', () => setTab('create'));
  tabLogin.addEventListener('click', () => setTab('login'));

  formCreate.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearAlert();

    const email = document.querySelector('#email-create').value.trim();
    const password = document.querySelector('#password-create').value;
    const confirm = document.querySelector('#confirm-create').value;
    const terms = document.querySelector('#terms').checked;
    const privacy = document.querySelector('#privacy').checked;
    const marketing = document.querySelector('#marketing').checked;

    if (!email || !email.includes('@')) {
      return showAlert('Informe um e-mail válido.');
    }
    if (password.length < 6) {
      return showAlert('A senha precisa ter pelo menos 6 caracteres.');
    }
    if (password !== confirm) {
      return showAlert('As senhas não são iguais.');
    }
    if (!terms || !privacy) {
      return showAlert('Marque os termos e a política de privacidade para criar a conta.');
    }

    setBusy(createSubmit, true, { busy: 'Criando conta...', idle: 'Criar conta e continuar' });
    try {
      const data = await api('/api/account/register', {
        method: 'POST',
        body: {
          planId: state.plan.id,
          orderId: state.orderId || undefined,
          email,
          password,
          terms,
          privacy,
          marketing
        }
      });
      document.querySelector('#password-create').value = '';
      document.querySelector('#confirm-create').value = '';
      setSession(data.user);
      setTrial(data.trial || null);
      showAlert(`Conta criada: ${data.user.email}. Agora escolha o que quer assistir.`, 'ok');
      goTo(2);
    } catch (error) {
      if (error.code === 'email_taken') {
        setTab('login');
        document.querySelector('#email-login').value = email;
        showAlert('Esse e-mail já tem uma conta. Entre com a senha dele abaixo.');
      } else {
        showAlert(error.message);
      }
    } finally {
      setBusy(createSubmit, false, { idle: 'Criar conta e continuar' });
    }
  });

  formLogin.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearAlert();

    const email = document.querySelector('#email-login').value.trim();
    const password = document.querySelector('#password-login').value;
    if (!email || !password) return showAlert('Informe e-mail e senha.');

    setBusy(loginSubmit, true, { busy: 'Entrando...', idle: 'Entrar e continuar' });
    try {
      const data = await api('/api/account/login', {
        method: 'POST',
        body: { planId: state.plan.id, orderId: state.orderId || undefined, email, password }
      });
      document.querySelector('#password-login').value = '';
      setSession(data.user);
      setTrial(data.trial || null);
      showAlert(`Conectado como ${data.user.email}.`, 'ok');
      goTo(2);
    } catch (error) {
      showAlert(error.message);
    } finally {
      setBusy(loginSubmit, false, { idle: 'Entrar e continuar' });
    }
  });

  disconnectBtn.addEventListener('click', async () => {
    try {
      await api('/api/session/disconnect', { method: 'POST' });
    } catch {
      /* segue */
    }
    setSession(null);
    setTrial(null);
    goTo(1);
  });

  /* ---- preferences ---- */

  function updateSummaryCount() {
    /* o resumo lateral ja lista os addons do plano */
  }

  function refreshDepends() {
    for (const block of addonsRoot.querySelectorAll('.addon-block')) {
      const addonKey = block.dataset.addon;
      const config = state.configs[addonKey] || {};
      for (const node of block.querySelectorAll('[data-depends-key]')) {
        const key = node.dataset.dependsKey;
        const value = String(config[key]);
        const notList = (node.dataset.dependsNot || '').split(',').filter(Boolean);
        const equalsList = (node.dataset.dependsEquals || '').split(',').filter(Boolean);
        const visible = equalsList.length
          ? equalsList.includes(value)
          : !notList.includes(value);
        node.classList.toggle('hidden', !visible);
      }
    }
    updateSummaryCount();
  }

  function renderField(addon, field) {
    const block = el('div', { class: 'field-block' });

    if (field.type === 'multi') {
      block.append(
        el('div', { class: 'field-top' }, [
          el('span', { class: 'field-label', text: field.label }),
          el('span', { class: 'hint', text: `${state.configs[addon.key][field.key].length} marcados` })
        ])
      );
      if (field.hint) block.append(el('p', { class: 'field-hint', text: field.hint }));

      const chips = el('div', { class: `chips${field.large ? ' is-large' : ''}` });
      for (const option of field.options) {
        const button = el('button', {
          class: `chip${option.image ? ' has-image' : ''}`,
          type: 'button',
          'aria-pressed': 'false'
        });
        button.dataset.value = option.value;
        if (option.image) {
          button.append(
            el('img', {
              src: option.image,
              alt: '',
              loading: 'lazy'
            })
          );
        }
        button.append(el('span', { text: option.label }));
        const sync = () => {
          const selected = state.configs[addon.key][field.key];
          const on = selected.includes(option.value);
          button.classList.toggle('is-on', on);
          button.setAttribute('aria-pressed', String(on));
        };
        button.addEventListener('click', () => {
          const selected = [...state.configs[addon.key][field.key]];
          const index = selected.indexOf(option.value);
          if (index >= 0) {
            if (field.min && selected.length <= field.min) {
              showAlert(`${field.label}: mantenha pelo menos ${field.min} opção marcada.`, 'warn');
              return;
            }
            selected.splice(index, 1);
          } else {
            selected.push(option.value);
            const order = field.options.map((item) => item.value);
            selected.sort((a, b) => order.indexOf(a) - order.indexOf(b));
          }
          state.configs[addon.key][field.key] = selected;
          sync();
          refreshDepends();
          block.querySelector('.hint').textContent = `${selected.length} marcados`;
          markPreset(null);
        });
        sync();
        chips.append(button);
      }
      block.append(chips);

      const tools = el('div', { class: 'chip-tools' });
      const all = el('button', { class: 'chip-tool', type: 'button', text: 'Marcar todos' });
      all.addEventListener('click', () => {
        state.configs[addon.key][field.key] = field.options.map((item) => item.value);
        renderPreferences();
        markPreset(null);
      });
      tools.append(all);

      if (!field.min) {
        const none = el('button', { class: 'chip-tool', type: 'button', text: 'Limpar' });
        none.addEventListener('click', () => {
          state.configs[addon.key][field.key] = [];
          renderPreferences();
          markPreset(null);
        });
        tools.append(none);
      }
      block.append(tools);
      if (field.showWhen) {
        block.dataset.dependsKey = field.showWhen.key;
        if (Array.isArray(field.showWhen.not)) {
          block.dataset.dependsNot = field.showWhen.not.join(',');
        }
        if (Array.isArray(field.showWhen.equals)) {
          block.dataset.dependsEquals = field.showWhen.equals.join(',');
        }
      }
      return block;
    }

    if (field.type === 'select') {
      const selectId = `field-${addon.key}-${field.key}`;
      block.append(
        el('label', { class: 'field-label', for: selectId, text: field.label })
      );
      if (field.hint) block.append(el('p', { class: 'field-hint', text: field.hint }));
      const select = el('select', { class: 'select', id: selectId });
      for (const option of field.options) {
        select.append(el('option', { value: option.value, text: option.label }));
      }
      select.value = state.configs[addon.key][field.key];
      if (field.locked) select.disabled = true;
      select.addEventListener('change', () => {
        state.configs[addon.key][field.key] = select.value;
        refreshDepends();
        markPreset(null);
      });
      block.append(select);
      if (field.showWhen) {
        block.dataset.dependsKey = field.showWhen.key;
        if (Array.isArray(field.showWhen.not)) {
          block.dataset.dependsNot = field.showWhen.not.join(',');
        }
        if (Array.isArray(field.showWhen.equals)) {
          block.dataset.dependsEquals = field.showWhen.equals.join(',');
        }
      }
      return block;
    }

    if (field.type === 'toggle') {
      const row = el('div', { class: 'switch-row' }, [
        el('div', { class: 'switch-copy' }, [
          el('strong', { text: field.label }),
          el('small', { text: field.hint || '' })
        ])
      ]);
      const button = el('button', {
        class: 'switch',
        type: 'button',
        role: 'switch',
        'aria-checked': String(Boolean(state.configs[addon.key][field.key]))
      });
      const sync = () => {
        const on = Boolean(state.configs[addon.key][field.key]);
        button.classList.toggle('is-on', on);
        button.setAttribute('aria-checked', String(on));
      };
      button.addEventListener('click', () => {
        state.configs[addon.key][field.key] = !state.configs[addon.key][field.key];
        sync();
        markPreset(null);
      });
      sync();
      row.append(button);
      block.append(row);
      if (field.showWhen) {
        block.dataset.dependsKey = field.showWhen.key;
        if (Array.isArray(field.showWhen.not)) {
          block.dataset.dependsNot = field.showWhen.not.join(',');
        }
        if (Array.isArray(field.showWhen.equals)) {
          block.dataset.dependsEquals = field.showWhen.equals.join(',');
        }
      }
      return block;
    }

    block.append(el('label', { class: 'field-label', text: field.label }));
    if (field.hint) block.append(el('p', { class: 'field-hint', text: field.hint }));
    const input = el('input', {
      class: 'text-input',
      type: field.type === 'number' ? 'number' : field.secret ? 'password' : 'text',
      placeholder: field.placeholder || '',
      value: state.configs[addon.key][field.key],
      min: field.type === 'number' ? String(field.min ?? 0) : null,
      max: field.type === 'number' && field.max != null ? String(field.max) : null,
      autocomplete: 'off'
    });
    input.addEventListener('input', () => {
      const raw = input.value;
      state.configs[addon.key][field.key] =
        field.type === 'number' ? raw.replace(/[^0-9]/g, '') : raw;
      markPreset(null);
    });
    block.append(input);
    if (field.showWhen) {
      block.dataset.dependsKey = field.showWhen.key;
      if (Array.isArray(field.showWhen.not)) {
        block.dataset.dependsNot = field.showWhen.not.join(',');
      }
      if (Array.isArray(field.showWhen.equals)) {
        block.dataset.dependsEquals = field.showWhen.equals.join(',');
      }
    }
    return block;
  }

  function syncTorrentioFilters() {
    const conteudo = state.configs.conteudo;
    const fontes = state.configs.fontes;
    if (!conteudo || !fontes || !Array.isArray(conteudo.qualities)) return;

    const baseExclude = [
      'brremux',
      'hdrall',
      'dolbyvision',
      'dolbyvisionwithhdr',
      'threed',
      'other',
      'scr',
      'unknown'
    ];
    const qualityMap = {
      '4k': '4k',
      '1080p': '1080p',
      '720p': '720p',
      'sd': '480p',
      'cam': 'cam'
    };
    const selected = conteudo.qualities;
    const extra = Object.entries(qualityMap)
      .filter(([key]) => !selected.includes(key))
      .map(([, value]) => value);

    fontes.exclude = [...new Set([...baseExclude, ...extra])];
    if (!fontes.limit) fontes.limit = '3';
    if (!fontes.language) fontes.language = 'portuguese';
  }

  function renderPreferences() {
    addonsRoot.replaceChildren();
    syncTorrentioFilters();

    for (const addon of state.addons) {
      if (addon.hidden) continue;
      const block = el('section', { class: `addon-block accent-${addon.key}` });
      block.dataset.addon = addon.key;

      block.append(
        el('div', { class: 'addon-head' }, [
          el('div', {}, [
            el('div', { class: 'addon-title' }, [
              el('span', { class: 'dot' }),
              el('span', { text: addon.title })
            ]),
            el('p', { class: 'addon-tagline', text: addon.tagline })
          ])
        ])
      );

      const basicFields = addon.fields.filter((field) => (field.level || 'basic') === 'basic');
      const advancedFields = addon.fields.filter((field) => field.level === 'advanced');

      if (!addon.fields.length) {
        block.append(
          el('p', {
            class: 'field-hint',
            text: addon.key === 'fontes'
              ? 'Já vem pronto. As fontes são escolhidas automaticamente para você.'
              : 'Já vem pronto. Não precisa configurar nada.'
          })
        );
      } else if (!basicFields.length && !state.showAdvanced) {
        block.append(
          el('p', {
            class: 'field-hint',
            text: 'Já vem pronto. As melhores opções são escolhidas para você.'
          })
        );
      }

      for (const field of basicFields) {
        block.append(renderField(addon, field));
      }

      if (state.showAdvanced && advancedFields.length) {
        const advanced = el('div', { class: 'advanced-fields' });
        advanced.append(el('p', { class: 'advanced-title', text: 'Ajustes avançados' }));
        for (const field of advancedFields) {
          advanced.append(renderField(addon, field));
        }
        block.append(advanced);
      }

      if (state.review && addon.key === 'fontes') {
        const reviewFields = addon.fields.filter(
          (field) => field.level === 'hidden' || field.locked === true
        );
        if (reviewFields.length) {
          const review = el('div', { class: 'review-fields' });
          review.append(
            el('p', { class: 'review-title', text: 'Opções disponíveis no Torrentio' })
          );
          review.append(
            el('p', {
              class: 'review-note',
              text: 'Estas opções estão fixas hoje (somente visualização). Diga quais devem aparecer para o cliente final.'
            })
          );
          for (const field of reviewFields) {
            const node = renderField(addon, field);
            node.classList.add('review-field');
            review.append(node);
          }
          block.append(review);
        }
      }

      if (addon.key === 'fontes' && !state.review) {
        block.append(
          el('p', { class: 'field-hint', text: 'As outras opções já vêm prontas.' })
        );
      }

      addonsRoot.append(block);
    }

    const fontesAddon = state.addons.find((addon) => addon.key === 'fontes');
    const languageField = fontesAddon?.fields.find((field) => field.key === 'language');
    if (fontesAddon && languageField) {
      const languageBlock = el('section', {
        class: 'addon-block accent-fontes language-block'
      });
      languageBlock.append(
        el('div', { class: 'addon-head' }, [
          el('div', {}, [
            el('div', { class: 'addon-title' }, [
              el('span', { class: 'dot' }),
              el('span', { text: 'Idioma do áudio' })
            ]),
            el('p', {
              class: 'addon-tagline',
              text: 'Escolha o idioma principal das fontes. O português já vem selecionado — troque se preferir outro.'
            })
          ])
        ])
      );
      languageBlock.append(renderField(fontesAddon, languageField));
      addonsRoot.append(languageBlock);
    }

    const adultAddon = state.addons.find((addon) => addon.key === 'adulto');
    if (adultAddon) {
      if (!state.configs.adulto) state.configs.adulto = { enabled: false };
      const adultBlock = el('section', { class: 'addon-block accent-adulto adult-block' });
      adultBlock.dataset.addon = 'adulto';
      adultBlock.append(
        el('div', { class: 'addon-head' }, [
          el('div', {}, [
            el('div', { class: 'addon-title' }, [
              el('span', { class: 'dot' }),
              el('span', { text: '+18' })
            ]),
            el('p', {
              class: 'addon-tagline',
              text: 'Quer conteúdo adulto? É um addon separado, instalado só se você escolher.'
            })
          ])
        ])
      );
      const adultChips = el('div', { class: 'chips' });
      for (const option of [
        { value: true, label: 'Sim, quero +18' },
        { value: false, label: 'Não, obrigado' }
      ]) {
        const button = el('button', { class: 'chip', type: 'button' });
        button.dataset.value = String(option.value);
        button.append(el('span', { text: option.label }));
        const on = (state.configs.adulto.enabled === true) === option.value;
        button.classList.toggle('is-on', on);
        button.setAttribute('aria-pressed', String(on));
        button.addEventListener('click', () => {
          state.configs.adulto.enabled = option.value;
          for (const node of adultChips.querySelectorAll('.chip')) {
            node.classList.remove('is-on');
            node.setAttribute('aria-pressed', 'false');
          }
          button.classList.add('is-on');
          button.setAttribute('aria-pressed', 'true');
        });
        adultChips.append(button);
      }
      adultBlock.append(adultChips);
      adultBlock.append(
        el('p', {
          class: 'field-hint',
          text: 'Conteúdo adulto, apenas para maiores de 18 anos.'
        })
      );
      addonsRoot.append(adultBlock);
    }

    const hasAdvanced = state.addons.some((addon) =>
      !addon.hidden && addon.fields.some((field) => field.level === 'advanced')
    );
    advancedZone.classList.toggle('hidden', !hasAdvanced);
    advancedToggle.textContent = state.showAdvanced
      ? 'Ocultar ajustes avançados'
      : 'Mostrar ajustes avançados';
    advancedToggle.setAttribute('aria-expanded', String(state.showAdvanced));
    advancedNote.textContent = state.showAdvanced
      ? 'Ajustes finos de reprodução. Feche quando terminar.'
      : 'O padrão recomendado já funciona bem. Mexa aqui só se souber o que está fazendo.';

    refreshDepends();
  }

  function markPreset(name) {
    state.preset = name;
    for (const button of presetButtons) {
      button.classList.toggle('is-on', button.dataset.preset === name);
    }
  }

  function applyPreset(name) {
    const keepLanguage = state.configs.fontes?.language;
    if (name === 'recomendado') {
      resetConfigs();
    } else if (name === 'qualidade') {
      resetConfigs();
      if (state.configs.conteudo) {
        state.configs.conteudo.qualities = ['4k', '1080p'];
        state.configs.conteudo.audio = ['dublado', 'legendado'];
      }
    } else if (name === 'leve') {
      resetConfigs();
      if (state.configs.conteudo) {
        state.configs.conteudo.qualities = ['1080p', '720p', 'sd'];
      }
    }
    if (keepLanguage && state.configs.fontes) {
      state.configs.fontes.language = keepLanguage;
    }
    renderPreferences();
    markPreset(name);
  }

  for (const button of presetButtons) {
    button.addEventListener('click', () => applyPreset(button.dataset.preset));
  }

  advancedToggle.addEventListener('click', () => {
    state.showAdvanced = !state.showAdvanced;
    renderPreferences();
  });

  prefsBack.addEventListener('click', () => goTo(1));

  prefsSubmit.addEventListener('click', async () => {
    clearAlert();
    prefsSubmit.disabled = true;
    prefsSubmit.textContent = 'Validando...';
    try {
      syncTorrentioFilters();
      sessionStorage.setItem(
        'stremioConfigs',
        JSON.stringify({ planId: state.plan.id, configs: state.configs })
      );
      const data = await api('/api/preview', {
        method: 'POST',
        body: { planId: state.plan.id, configs: state.configs }
      });
      state.preview = data.addons;
      renderPreview();
      goTo(3);
      await preparePayment();
    } catch (error) {
      showAlert(error.message);
    } finally {
      prefsSubmit.disabled = false;
      prefsSubmit.textContent = 'Revisar instalação';
    }
  });

  function renderPreview() {
    previewRoot.replaceChildren(
      ...state.preview.map((addon) =>
        el('div', { class: `preview-item accent-${addon.key}` }, [
          el('span', { class: 'dot' }),
          el('div', { class: 'preview-copy' }, [
            el('strong', { text: addon.title }),
            el('small', { text: 'Configuração pronta' })
          ]),
          el('span', { class: 'preview-status', text: 'Pronto' })
        ])
      )
    );
    clearAlert();
  }

  installBack.addEventListener('click', () => goTo(2));

  trialAdjust.addEventListener('click', () => {
    successArea.classList.add('hidden');
    previewArea.classList.remove('hidden');
    goTo(2);
  });

  trialCopy.addEventListener('click', async () => {
    if (!state.trialAccess?.password) return;
    const text = [
      `E-mail: ${state.trialAccess.email}`,
      `Senha: ${state.trialAccess.password}`,
      `Teste até: ${formatDate(state.trialAccess.expiresAt)}`
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      trialCopy.textContent = 'Copiado';
      setTimeout(() => {
        trialCopy.textContent = 'Copiar acesso';
      }, 1800);
    } catch {
      showAlert('Não foi possível copiar. Selecione os dados na tela.', 'warn');
    }
  });

  trialSubscribe.addEventListener('click', () => {
    successArea.classList.add('hidden');
    previewArea.classList.remove('hidden');
    goTo(3);
    payBox.classList.remove('hidden');
    setPaidUi(false);
    installBtn.disabled = true;
    installBtn.textContent = 'Aguardando pagamento';
    payBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  installBtn.addEventListener('click', async () => {
    clearAlert();

    if (state.paymentMode !== 'off' && !state.orderPaid && !state.trial?.active) {
      showAlert('O pagamento ainda não foi confirmado.');
      await preparePayment();
      return;
    }

    installBtn.disabled = true;
    installBtn.textContent = 'Instalando...';
    try {
      const data = await api('/api/install', {
        method: 'POST',
        body: {
          planId: state.plan.id,
          orderId: state.orderId,
          configs: state.configs
        }
      });
      renderInstallResult(data);
    } catch (error) {
      if (error.status === 401) {
        setSession(null);
        setTab('login');
        showAlert('Sua sessão expirou. Entre na conta de novo para instalar.');
        goTo(1);
      } else if (error.code === 'trial_expired') {
        setTrial({ ...(state.trial || {}), active: false, status: 'expired' });
        state.orderPaid = false;
        showAlert(
          'Seu teste grátis terminou. Escolha um plano para continuar.',
          'warn'
        );
        payBox.classList.remove('hidden');
        setPaidUi(false);
        installBtn.disabled = true;
        installBtn.textContent = 'Aguardando pagamento';
      } else if (error.code === 'payment_required') {
        state.orderPaid = false;
        showAlert('O pagamento ainda não foi confirmado.');
        await preparePayment();
      } else {
        showAlert(error.message);
      }
    } finally {
      refreshGate();
    }
  });

  function renderInstallResult(data) {
    const isTrial = data.trial?.active === true;

    previewArea.classList.add('hidden');
    successArea.classList.remove('hidden');
    stopPolling();

    if (isTrial) {
      setTrial(data.trial);
      successTitle.textContent = 'Teste grátis ativo.';
      successCopy.textContent =
        `Conta ${data.account?.email || ''} pronta. Seu teste vai até ${formatDate(data.trial.expiresAt)}. ` +
        'Guarde os dados abaixo para entrar no app.';
      state.trialAccess = {
        email: data.account?.email || '',
        password: data.trialPassword || '',
        expiresAt: data.trial.expiresAt
      };
      successCredentials.classList.remove('hidden');
      successEmail.textContent = state.trialAccess.email;
      successPassword.textContent =
        state.trialAccess.password || 'Senha não disponível';
      successExpires.textContent = formatDate(data.trial.expiresAt);
      trialCopy.classList.toggle('hidden', !state.trialAccess.password);
      trialActions.classList.remove('hidden');
      trialSubscribe.classList.toggle('hidden', state.paymentMode === 'off');
    } else {
      setSession(null);
      state.trialAccess = null;
      state.orderStatus = 'used';
      state.orderEmail = data.account?.email || state.orderEmail;
      successCredentials.classList.add('hidden');
      trialActions.classList.add('hidden');
      sessionStorage.removeItem('stremioOrder');
      sessionStorage.removeItem('stremioConfigs');
      successTitle.textContent = 'Tudo instalado.';
      if (data.account?.email) {
        successCopy.textContent =
          `Conta ${data.account.email} pronta. Suas preferências já estão aplicadas. Guarde o e-mail e a senha e entre no app.`;
      }
    }

    const parts = [];
    const listFor = (title, items, kind, label) => {
      if (!items?.length) return;
      parts.push(
        el('div', { class: kind ? `is-${kind}` : '' }, [
          el('h3', { text: title }),
          el('ul', {}, items.map((item) =>
            el('li', { text: label ? label(item) : item.title })
          ))
        ])
      );
    };

    listFor('Aplicados agora', data.added, null, (item) => item.title);
    listFor('Atualizados', data.updated, null, (item) => item.title);
    listFor('Removidos', data.removed, 'warn', (item) => item.title);
    listFor('Já estavam configurados', data.skipped, null, (item) => item.title);

    parts.push(
      el('p', {
        class: 'hint',
        text: 'Tudo certo. Abra o app e entre com a conta para começar a assistir.'
      })
    );

    resultRoot.replaceChildren(...parts);

    const url = new URL(location.href);
    url.searchParams.delete('pedido');
    history.replaceState({}, '', url);
  }

  /* ---- start ---- */

  async function start() {
    const params = new URLSearchParams(location.search);
    const planId = params.get('plano') || 'mensal';

    try {
      const plansData = await api('/api/plans');
      state.plans = plansData.plans || [];
      state.plan = state.plans.find((plan) => plan.id === planId) || state.plans[0];
      if (!state.plan) throw new Error('Nenhum plano configurado.');

      const reviewParam = params.get('revisar') === '1' ? '&revisar=1' : '';
      const addonData = await api(
        `/api/addons?plano=${encodeURIComponent(state.plan.id)}${reviewParam}`
      );
      state.paymentMode = addonData.paymentMode || 'off';
      state.review = addonData.review === true;
      state.addons = addonData.addons || [];
      reviewBanner.classList.toggle('hidden', !state.review);
      resetConfigs();

      const savedConfigs = sessionStorage.getItem('stremioConfigs');
      if (savedConfigs) {
        try {
          const parsed = JSON.parse(savedConfigs);
          if (parsed.planId === state.plan.id && parsed.configs) {
            applyConfigs(parsed.configs);
          }
        } catch {
          /* preferências antigas inválidas: ignora */
        }
      }

      const savedOrder = sessionStorage.getItem('stremioOrder');
      if (savedOrder) {
        try {
          const parsed = JSON.parse(savedOrder);
          if (parsed.planId === state.plan.id && parsed.checkout?.id) {
            state.orderId = parsed.checkout.id;
            state.checkout = parsed.checkout;
          }
        } catch {
          /* pedido antigo inválido: ignora */
        }
      }
      if (params.get('pedido')) state.orderId = params.get('pedido');

      renderPlan();
      renderPreferences();
      markPreset('recomendado');

      if (state.orderId && state.paymentMode !== 'off') {
        await checkOrder();
      }

      const session = await api('/api/session');
      setTrial(session.trial || null);
      if (session.connected && session.configs) {
        // Sem rascunho nesta aba, o configurador abre como a pessoa deixou.
        const hasDraft = Boolean(sessionStorage.getItem('stremioConfigs'));
        if (!hasDraft && applyConfigs(session.configs)) renderPreferences();
      }
      if (state.orderStatus === 'used') {
        setSession(session.connected ? session.user : null);
        renderUsedOrder({ email: state.orderEmail });
      } else if (session.connected) {
        setSession(session.user);
        goTo(2);
      } else {
        setSession(null);
        setTab('create');
        goTo(1);
      }

      refreshGate();
    } catch (error) {
      showAlert(error.message || 'Não foi possível carregar a configuração.');
      planName.textContent = 'Erro ao carregar';
      planTagline.textContent = 'Recarregue a página.';
    }
  }

  start();
}

/* ---------- admin ---------- */

function initAdmin() {
  const tokenInput = document.querySelector('#admin-token');
  if (!tokenInput) return;

  const alertBox = document.querySelector('#admin-alert');
  const save = document.querySelector('#admin-save');
  const refreshAll = document.querySelector('#admin-refresh');
  const updatedAt = document.querySelector('#admin-updated');
  const statsRoot = document.querySelector('#stats-root');
  const backupBtn = document.querySelector('#backup-db');
  const ordersRoot = document.querySelector('#orders-root');
  const ordersSummary = document.querySelector('#orders-summary');
  const ordersHistory = document.querySelector('#orders-history');
  const orderInput = document.querySelector('#order-id');
  const confirmBtn = document.querySelector('#admin-confirm');
  const trialsRefresh = document.querySelector('#trials-refresh');
  const trialsRoot = document.querySelector('#trials-root');
  const subsRefresh = document.querySelector('#subs-refresh');
  const subsRoot = document.querySelector('#subs-root');
  const subsSummary = document.querySelector('#subs-summary');
  const healthRefresh = document.querySelector('#health-refresh');
  const healthRoot = document.querySelector('#health-root');
  const reapplyPreview = document.querySelector('#reapply-preview');
  const reapplyRun = document.querySelector('#reapply-run');
  const reapplyResult = document.querySelector('#reapply-result');
  const frostUrl = document.querySelector('#frost-url');
  const frostSave = document.querySelector('#frost-save');
  const frostTest = document.querySelector('#frost-test');
  const frostResult = document.querySelector('#frost-result');
  const frostStatus = document.querySelector('#frost-status');
  const logoutBtn = document.querySelector('#admin-logout');

  tokenInput.value = sessionStorage.getItem('adminToken') || '';

  function showAdminAlert(message, ok = false) {
    alertBox.textContent = message;
    alertBox.classList.remove('hidden', 'is-ok');
    if (ok) alertBox.classList.add('is-ok');
  }

  function token() {
    return tokenInput.value.trim();
  }

  async function adminFetch(path, options = {}) {
    const response = await fetch(path, {
      ...options,
      headers: {
        'x-admin-token': token(),
        ...(options.headers || {})
      }
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error || 'Falhou');
    return data;
  }

  function formatAdminDate(timestamp) {
    if (!timestamp) return '—';
    try {
      return new Date(timestamp).toLocaleString('pt-BR', {
        dateStyle: 'short',
        timeStyle: 'short'
      });
    } catch {
      return '—';
    }
  }

  function periodLabel(months) {
    if (!months) return '';
    if (months === 1) return 'renova a cada mês';
    return `renova a cada ${months} meses`;
  }

  async function copyAdminText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.append(area);
      area.select();
      const copied = document.execCommand('copy');
      area.remove();
      return copied;
    }
  }

  /* ---------- visao geral ---------- */

  function statCard({ label, value, hint, tone }) {
    return el('div', { class: `stat-card${tone ? ` is-${tone}` : ''}` }, [
      el('span', { class: 'stat-label', text: label }),
      el('strong', { class: 'stat-value', text: String(value) }),
      hint ? el('span', { class: 'stat-hint', text: hint }) : null
    ]);
  }

  function renderOverview(data) {
    if (!statsRoot) return;
    const subs = data.subscriptions || {};
    const trials = data.trials || {};
    const orders = data.orders || {};

    statsRoot.replaceChildren(
      statCard({
        label: 'Assinaturas ativas',
        value: subs.active ?? 0,
        hint: `${subs.expiring ?? 0} vencem em 7 dias`,
        tone: 'good'
      }),
      statCard({
        label: 'Suspensas',
        value: subs.suspended ?? 0,
        hint: 'sem acesso até renovar',
        tone: subs.suspended ? 'bad' : null
      }),
      statCard({
        label: 'Pix aguardando',
        value: orders.pending ?? 0,
        hint: orders.pending ? 'confirme abaixo' : 'nada pendente',
        tone: orders.pending ? 'warn' : 'good'
      }),
      statCard({
        label: 'Testes ativos',
        value: trials.active ?? 0,
        hint: 'janela de 48h',
        tone: null
      }),
      statCard({
        label: 'Testes convertidos',
        value: trials.converted ?? 0,
        hint: 'viraram assinatura',
        tone: 'good'
      }),
      statCard({
        label: 'Instalações',
        value: data.installs ?? 0,
        hint: 'total histórico',
        tone: null
      })
    );
  }

  async function loadStats() {
    try {
      const data = await adminFetch('/api/admin/stats');
      renderOverview(data);
    } catch (error) {
      statsRoot.replaceChildren(
        el('p', { class: 'muted', text: error.message })
      );
    }
  }

  /* ---------- pedidos ---------- */

  function orderStatusLabel(status) {
    return (
      {
        pending: 'Aguardando Pix',
        paid: 'Pago',
        used: 'Aplicado',
        canceled: 'Cancelado'
      }[status] || status
    );
  }

  function orderStatusClass(status) {
    if (status === 'pending') return 'is-expiring';
    if (status === 'paid') return 'is-converted';
    if (status === 'used') return 'is-active';
    return 'is-deleted';
  }

  function orderRow(order, { confirmable = false } = {}) {
    const email = order.email || 'sem e-mail no pedido';
    const info = el('div', { class: 'trial-info' }, [
      el('strong', { text: email }),
      el('small', {
        text:
          `${order.planName} · ${money(order.amountCents)}` +
          ` · criado em ${formatAdminDate(order.createdAt)}` +
          (order.paidAt ? ` · pago em ${formatAdminDate(order.paidAt)}` : '')
      }),
      el('small', { class: 'order-id', text: order.id })
    ]);

    const status = el('span', {
      class: `trial-status ${orderStatusClass(order.status)}`,
      text: orderStatusLabel(order.status)
    });

    const actions = el('div', { class: 'trial-actions' });
    const copy = el('button', {
      class: 'btn btn-small btn-ghost',
      type: 'button',
      text: 'Copiar ID'
    });
    copy.addEventListener('click', async () => {
      const copied = await copyAdminText(order.id);
      showAdminAlert(
        copied ? 'ID do pedido copiado.' : 'Não foi possível copiar.',
        copied
      );
    });
    actions.append(copy);

    if (confirmable) {
      const ok = el('button', {
        class: 'btn btn-small btn-primary',
        type: 'button',
        text: 'Confirmar Pix'
      });
      ok.addEventListener('click', async () => {
        if (!confirm(`Confirmar o Pix de ${email} (${money(order.amountCents)})?`)) {
          return;
        }
        ok.disabled = true;
        ok.textContent = 'Confirmando...';
        try {
          await adminFetch(
            `/api/admin/orders/${encodeURIComponent(order.id)}/confirm`,
            { method: 'POST' }
          );
          showAdminAlert(
            `Pedido confirmado. A assinatura de ${email} está ativa.`,
            true
          );
          await loadAll();
        } catch (error) {
          showAdminAlert(error.message);
          ok.disabled = false;
          ok.textContent = 'Confirmar Pix';
        }
      });
      actions.append(ok);
    }

    return el('div', { class: 'trial-row' }, [info, status, actions]);
  }

  function renderOrders(orders) {
    const pending = orders.filter((order) => order.status === 'pending');
    const done = orders.filter((order) => order.status !== 'pending');

    if (ordersSummary) {
      ordersSummary.textContent =
        `${pending.length} aguardando · ${done.length} concluído(s)`;
    }

    if (!pending.length) {
      ordersRoot.replaceChildren(
        el('p', { class: 'muted', text: 'Nenhum Pix aguardando confirmação.' })
      );
    } else {
      pending.sort((a, b) => a.createdAt - b.createdAt);
      ordersRoot.replaceChildren(
        ...pending.map((order) => orderRow(order, { confirmable: true }))
      );
    }

    const recent = done.slice(0, 30);
    if (!recent.length) {
      ordersHistory.replaceChildren(
        el('p', { class: 'muted', text: 'Nenhum pedido concluído ainda.' })
      );
    } else {
      ordersHistory.replaceChildren(...recent.map((order) => orderRow(order)));
    }
  }

  async function loadOrders() {
    if (!ordersRoot) return;
    try {
      const data = await adminFetch('/api/admin/orders');
      renderOrders(data.orders || []);
    } catch (error) {
      ordersRoot.replaceChildren(
        el('p', { class: 'muted', text: error.message })
      );
    }
  }

  async function manualConfirm() {
    const orderId = orderInput.value.trim();
    if (!orderId) return showAdminAlert('Informe o ID do pedido.');
    confirmBtn.disabled = true;
    try {
      const data = await adminFetch(
        `/api/admin/orders/${encodeURIComponent(orderId)}/confirm`,
        { method: 'POST' }
      );
      showAdminAlert(`Pedido confirmado: ${data.order.id}.`, true);
      orderInput.value = '';
      await loadAll();
    } catch (error) {
      showAdminAlert(error.message);
    } finally {
      confirmBtn.disabled = false;
    }
  }

  /* ---------- assinaturas ---------- */

  const renewPlans = [
    { id: 'mensal', name: 'Mensal', months: 1 },
    { id: 'anual', name: 'Anual', months: 12 }
  ];

  function subscriptionStatusLabel(subscription) {
    if (subscription.status === 'suspended') return 'Suspenso';
    if (subscription.status === 'expired') return 'Vencido';
    if (subscription.daysLeft <= 0) return 'Vence hoje';
    if (subscription.daysLeft === 1) return 'Vence amanhã';
    if (subscription.daysLeft <= 7) return `Vence em ${subscription.daysLeft} dias`;
    return 'Ativo';
  }

  function subscriptionStatusClass(subscription) {
    if (subscription.status === 'suspended') return 'is-suspended';
    if (subscription.status === 'expired') return 'is-expired';
    if (subscription.daysLeft <= 7) return 'is-expiring';
    return 'is-active';
  }

  function renewalMessage(subscription) {
    const date = new Date(subscription.expiresAt).toLocaleDateString('pt-BR');
    const price = subscription.priceCents ? money(subscription.priceCents) : '';
    const plan = subscription.planName || subscription.planId;
    const period =
      subscription.periodMonths === 12
        ? ' (12 meses)'
        : subscription.periodMonths === 1
          ? ' (1 mês)'
          : subscription.periodMonths
            ? ` (${subscription.periodMonths} meses)`
            : '';
    const planText = price
      ? `o plano ${plan} por ${price}${period}`
      : `o plano ${plan}`;

    if (
      subscription.status === 'suspended' ||
      subscription.status === 'expired' ||
      subscription.daysLeft <= 0
    ) {
      return `Oi! Seu acesso Prime Flix venceu em ${date}. Para voltar a assistir em todas as telas, é só renovar ${planText}. Me responda aqui que eu envio o Pix.`;
    }

    const when =
      subscription.daysLeft === 1 ? 'amanhã' : `em ${subscription.daysLeft} dias`;
    return `Oi! Seu acesso Prime Flix vence ${when} (${date}). Para continuar assistindo em todas as telas, renove ${planText}. Me responda aqui que eu envio o Pix.`;
  }

  async function subscriptionAction(subscription, action, body = null) {
    return adminFetch(
      `/api/admin/subscriptions/${encodeURIComponent(subscription.email)}/${action}`,
      {
        method: 'POST',
        headers: body ? { 'content-type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined
      }
    );
  }

  function renderSubscriptions(subscriptions) {
    const active = subscriptions.filter((item) => item.status === 'active');
    const expiring = active.filter((item) => item.daysLeft <= 7);
    const suspended = subscriptions.filter(
      (item) => item.status === 'suspended' || item.status === 'expired'
    );

    if (subsSummary) {
      subsSummary.textContent = subscriptions.length
        ? `${active.length} ativa(s) · ${expiring.length} vencendo em 7 dias · ${suspended.length} suspensa(s)`
        : '';
    }

    if (!subscriptions.length) {
      subsRoot.replaceChildren(
        el('p', {
          class: 'muted',
          text: 'Nenhuma assinatura ainda. Ela aparece aqui quando um pedido pago é instalado.'
        })
      );
      return;
    }

    subsRoot.replaceChildren(
      ...subscriptions.map((subscription) => {
        const info = el('div', { class: 'trial-info' }, [
          el('strong', { text: subscription.email }),
          el('small', {
            text:
              `Plano ${subscription.planName}` +
              ` · ${periodLabel(subscription.periodMonths)}` +
              ` · vence em ${formatAdminDate(subscription.expiresAt)}` +
              (subscription.hasAccount
                ? ' · conta conectada'
                : ' · conta ainda não conectada')
          }),
          el('small', {
            text:
              `Último pagamento: ${formatAdminDate(subscription.lastPaymentAt)}` +
              (subscription.lastOrderId
                ? ` · pedido ${subscription.lastOrderId}`
                : '')
          }),
          subscription.lastError
            ? el('small', { class: 'trial-error', text: subscription.lastError })
            : null
        ]);

        const status = el('span', {
          class: `trial-status ${subscriptionStatusClass(subscription)}`,
          text: subscriptionStatusLabel(subscription)
        });

        const actions = el('div', { class: 'trial-actions' });

        const copy = el('button', {
          class: 'btn btn-small btn-ghost',
          type: 'button',
          text: 'Copiar aviso'
        });
        copy.addEventListener('click', async () => {
          const copied = await copyAdminText(renewalMessage(subscription));
          showAdminAlert(
            copied
              ? `Aviso de ${subscription.email} copiado. Cole no WhatsApp.`
              : 'Não foi possível copiar o aviso.',
            copied
          );
        });
        actions.append(copy);

        const planSelect = el(
          'select',
          {
            class: 'select renew-select',
            'aria-label': `Plano para renovar ${subscription.email}`
          },
          renewPlans.map((plan) => el('option', { value: plan.id, text: plan.name }))
        );
        planSelect.value = renewPlans.some(
          (plan) => plan.id === subscription.planId
        )
          ? subscription.planId
          : 'anual';
        actions.append(planSelect);

        const renew = el('button', {
          class: 'btn btn-small btn-primary',
          type: 'button',
          text: 'Renovar'
        });
        renew.addEventListener('click', async () => {
          const planId = planSelect.value;
          const plan =
            renewPlans.find((item) => item.id === planId) || renewPlans[1];
          if (
            !confirm(
              `Renovar ${subscription.email} no plano ${plan.name}? ` +
                `Isso soma ${plan.months} ${plan.months === 1 ? 'mês' : 'meses'} ` +
                'ao vencimento atual.'
            )
          ) {
            return;
          }
          renew.disabled = true;
          planSelect.disabled = true;
          renew.textContent = 'Renovando...';
          try {
            await subscriptionAction(subscription, 'renew', { planId });
            showAdminAlert(
              `Assinatura de ${subscription.email} renovada por ${plan.months} ${plan.months === 1 ? 'mês' : 'meses'}.`,
              true
            );
            await loadAll();
          } catch (error) {
            showAdminAlert(error.message);
            renew.disabled = false;
            planSelect.disabled = false;
            renew.textContent = 'Renovar';
          }
        });
        actions.append(renew);

        if (subscription.status === 'active') {
          const suspend = el('button', {
            class: 'btn btn-small btn-ghost',
            type: 'button',
            text: 'Suspender'
          });
          suspend.addEventListener('click', async () => {
            if (!confirm(`Suspender o acesso de ${subscription.email} agora?`)) {
              return;
            }
            suspend.disabled = true;
            suspend.textContent = 'Suspendendo...';
            try {
              await subscriptionAction(subscription, 'suspend');
              showAdminAlert(`Acesso de ${subscription.email} suspenso.`, true);
              await loadAll();
            } catch (error) {
              showAdminAlert(error.message);
              suspend.disabled = false;
              suspend.textContent = 'Suspender';
            }
          });
          actions.append(suspend);
        }

        return el('div', { class: 'trial-row' }, [info, status, actions]);
      })
    );
  }

  async function loadSubscriptions() {
    if (!subsRoot) return;
    try {
      const data = await adminFetch('/api/admin/subscriptions');
      renderSubscriptions(data.subscriptions || []);
    } catch (error) {
      subsRoot.replaceChildren(
        el('p', { class: 'muted', text: error.message })
      );
    }
  }

  /* ---------- saude dos addons ---------- */

  function healthStateLabel(addon) {
    return (
      {
        online: 'No ar',
        wobbly: 'Instável',
        down: 'Fora do ar',
        unknown: 'Sem checagem'
      }[addon.state] || addon.state
    );
  }

  function healthStateClass(addon) {
    if (addon.state === 'online') return 'is-active';
    if (addon.state === 'down') return 'is-suspended';
    if (addon.state === 'wobbly') return 'is-expiring';
    return 'is-expired';
  }

  function renderHealth(addons) {
    if (!healthRoot) return;
    if (!addons.length) {
      healthRoot.replaceChildren(
        el('p', { class: 'muted', text: 'Nenhum addon monitorado.' })
      );
      return;
    }

    healthRoot.replaceChildren(
      ...addons.map((addon) => {
        const fresh =
          addon.versionChangedAt && Date.now() - addon.versionChangedAt < 24 * 60 * 60 * 1000;
        const versionNote = !addon.version
          ? 'versão não informada pelo addon'
          : fresh
            ? `atualizada em ${formatAdminDate(addon.versionChangedAt)}${
                addon.previousVersion ? ` · antes v${addon.previousVersion}` : ''
              }`
            : addon.versionChangedAt
              ? `sem mudança desde ${formatAdminDate(addon.versionChangedAt)}`
              : 'primeira leitura';

        const details = [
          el('strong', { text: addon.name || addon.title }),
          addon.name && addon.name !== addon.title
            ? el('small', { class: 'addon-role', text: `no site: ${addon.title}` })
            : null,
          el('small', { class: `addon-version${fresh ? ' is-fresh' : ''}` }, [
            el('b', { text: addon.version ? `v${addon.version}` : 'v?' }),
            el('span', { text: versionNote })
          ]),
          el('details', { class: 'addon-url-box' }, [
            el('summary', { text: 'ver endereço' }),
            el('code', { text: addon.url })
          ]),
          el('small', {
            text:
              (addon.latencyMs !== null
                ? `Resposta: ${addon.latencyMs} ms`
                : 'Sem resposta') +
              ` · checado em ${formatAdminDate(addon.checkedAt)}`
          }),
          addon.lastOkAt
            ? el('small', {
                text: `Última vez no ar: ${formatAdminDate(addon.lastOkAt)}`
              })
            : null,
          addon.error
            ? el('small', { class: 'trial-error', text: addon.error })
            : null
        ].filter(Boolean);

        return el('div', { class: 'trial-row' }, [
          el('div', { class: 'trial-info' }, details),
          el('span', {
            class: `trial-status ${healthStateClass(addon)}`,
            text: healthStateLabel(addon)
          })
        ]);
      })
    );
  }

  async function loadHealth({ runCheck = false } = {}) {
    if (!healthRoot) return;
    healthRoot.replaceChildren(
      el('p', {
        class: 'muted',
        text: runCheck ? 'Testando addons...' : 'Carregando...'
      })
    );
    try {
      const data = await adminFetch(
        runCheck ? '/api/admin/addons/health/check' : '/api/admin/addons/health',
        { method: runCheck ? 'POST' : 'GET' }
      );
      renderHealth(data.addons || []);
      if (runCheck) showAdminAlert('Addons verificados.', true);
    } catch (error) {
      healthRoot.replaceChildren(
        el('p', { class: 'muted', text: error.message })
      );
    }
  }

  /* ---------- frost ---------- */

  function renderFrost(status) {
    if (frostStatus) {
      frostStatus.textContent = status?.configured
        ? `ativo · ${status.host} · ${status.code}`
        : 'não configurado';
    }
    if (!frostResult) return;
    frostResult.replaceChildren(
      el('p', {
        class: 'muted',
        text: status?.configured
          ? `Link salvo (${status.host}). O cliente recebe um endereço do Prime Flix e nunca vê esse link.`
          : 'Nenhum link salvo ainda. Cole o link do FrostStream acima e salve.'
      })
    );
  }

  async function loadFrost() {
    if (!frostResult) return;
    try {
      renderFrost(await adminFetch('/api/admin/frost'));
    } catch (error) {
      if (frostStatus) frostStatus.textContent = error.message;
    }
  }

  /* ---------- reaplicar addons ---------- */

  function reapplyRow(item, text, extra = null, swaps = []) {
    return el('div', { class: 'trial-row' }, [
      el(
        'div',
        { class: 'trial-info' },
        [
          el('strong', { text: item.email }),
          el('small', { text }),
          ...swaps.map((swap) =>
            el('code', {
              class: 'swap-line',
              text: `${swap.key}: ${swap.from}  →  ${swap.to}`
            })
          ),
          extra ? el('small', { class: 'trial-error', text: extra }) : null
        ].filter(Boolean)
      )
    ]);
  }

  function renderReapply(report, run) {
    if (!reapplyResult) return;
    const mode = document.querySelector('#reapply-mode');
    if (mode) mode.textContent = report.auto ? 'automático' : 'manual';

    const parts = [
      `${report.subscriptions ?? report.total} assinatura(s)`,
      `${report.trials ?? 0} teste(s)`,
      `${report.updated.length} ${run ? 'atualizada(s)' : 'mudariam'}`,
      `${report.unchanged.length} sem mudança`,
      `${report.skipped.length} sem chave`,
      `${report.failed.length} falha(s)`
    ];

    const rows = [
      el('p', { class: 'muted', text: parts.join(' · ') }),
      report.urls?.length
        ? el('details', { class: 'addon-url-box' }, [
            el('summary', { text: 'endereços que o site usa hoje' }),
            ...report.urls.map((url) => el('code', { text: url }))
          ])
        : null,
      ...report.updated.map((item) => {
        const removidos = item.removed?.length
          ? ` · removidos: ${item.removed.map((entry) => entry.title).join(', ')}`
          : '';
        const instalados = item.added?.length
          ? ` · instalados: ${item.added.map((entry) => entry.title).join(', ')}`
          : '';
        const pendentes = item.pending?.length
          ? ` · fora do ar agora: ${item.pending.map((entry) => entry.title).join(', ')}`
          : '';
        const ordem = item.reordered ? ' · ordem ajustada' : '';
        return reapplyRow(
          item,
          `${item.changed} mudança(s) ${run ? 'aplicadas' : 'previstas'} · ${item.addons} addon(s) no fim${item.trial ? ' · teste' : ''}${instalados}${removidos}${pendentes}${ordem}`,
          null,
          item.swaps || []
        );
      }),
      ...report.skipped.map((item) => reapplyRow(item, `pulado: ${item.reason}`)),
      ...report.failed.map((item) => reapplyRow(item, 'não deu para reaplicar', item.error))
    ].filter(Boolean);

    if (!report.updated.length && !report.failed.length) {
      rows.push(
        el('p', {
          class: 'muted',
          text: 'Nada a fazer agora — e isso é o normal. O botão age quando o endereço de um addon muda ou quando sobra WatchHub e addon de legenda para limpar.'
        })
      );
    }

    reapplyResult.replaceChildren(...rows);
  }

  async function loadReapply({ run = false } = {}) {
    if (!reapplyResult) return;
    if (run && !window.confirm('Atualizar os addons de todos os clientes agora?')) {
      return;
    }

    reapplyResult.replaceChildren(
      el('p', { class: 'muted', text: run ? 'Atualizando clientes...' : 'Calculando...' })
    );

    try {
      const data = await adminFetch('/api/admin/reapply', {
        method: run ? 'POST' : 'GET'
      });
      renderReapply(data, run);
      if (run) showAdminAlert('Clientes atualizados.', true);
    } catch (error) {
      reapplyResult.replaceChildren(el('p', { class: 'muted', text: error.message }));
    }
  }

  /* ---------- testes ---------- */
  function trialStatusLabel(status) {
    return (
      {
        active: 'Ativo',
        converted: 'Convertido',
        expired: 'Expirado',
        deleted: 'Encerrado'
      }[status] || status
    );
  }

  async function setTrialDemo(trial, state, button) {
    const rotulo = button.textContent;
    button.disabled = true;
    button.textContent = 'Aplicando...';
    try {
      const data = await adminFetch(`/api/admin/trials/${encodeURIComponent(trial.id)}/demo`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ state })
      });
      showAdminAlert(
        state === 'off'
          ? `Simulação desligada para ${trial.email}.`
          : state === 'auto'
            ? `Simulação ligada por ${data.minutes} min. Entre no Stremio e abra um filme para ver o aviso.`
            : `Simulação aplicada em ${trial.email}. Entre na conta para ver a tela.`,
        true
      );
      await loadAll();
    } catch (error) {
      showAdminAlert(error.message);
      button.disabled = false;
      button.textContent = rotulo;
    }
  }

  function renderTrials(trials) {
    if (!trials.length) {
      trialsRoot.replaceChildren(
        el('p', { class: 'muted', text: 'Nenhum teste ainda.' })
      );
      return;
    }

    trialsRoot.replaceChildren(
      ...trials.map((trial) => {
        const status = el('span', {
          class: `trial-status is-${trial.status}`,
          text: trialStatusLabel(trial.status)
        });

        const info = el('div', { class: 'trial-info' }, [
          el('strong', { text: trial.email }),
          el('small', {
            text:
              `Plano ${trial.planId} · criado em ${formatAdminDate(trial.createdAt)}` +
              ` · vale até ${formatAdminDate(trial.expiresAt)}` +
              (trial.demo ? ' · simulação' : '')
          }),
          trial.lastError
            ? el('small', { class: 'trial-error', text: trial.lastError })
            : null
        ]);

        const actions = el('div', { class: 'trial-actions' });

        if (trial.demo) {
          const off = el('button', {
            class: 'btn btn-small',
            type: 'button',
            text: 'Desligar simulação'
          });
          off.addEventListener('click', () => setTrialDemo(trial, 'off', off));
          actions.append(off);
        } else if (trial.status === 'active') {
          const auto = el('button', {
            class: 'btn btn-small',
            type: 'button',
            text: 'Simular vencimento (5 min)'
          });
          auto.addEventListener('click', () => setTrialDemo(trial, 'auto', auto));

          const expired = el('button', {
            class: 'btn btn-small btn-ghost',
            type: 'button',
            text: 'Simular vencido agora'
          });
          expired.addEventListener('click', () =>
            setTrialDemo(trial, 'expired', expired)
          );

          actions.append(auto, expired);
        }

        if (trial.status === 'active' || trial.status === 'expired') {
          const del = el('button', {
            class: 'btn btn-small btn-ghost',
            type: 'button',
            text: 'Encerrar conta'
          });
          del.addEventListener('click', async () => {
            if (!confirm(`Encerrar a conta de ${trial.email}?`)) return;
            del.disabled = true;
            del.textContent = 'Encerrando...';
            try {
              await adminFetch(
                `/api/admin/trials/${encodeURIComponent(trial.id)}/delete`,
                { method: 'POST' }
              );
              showAdminAlert(`Conta de ${trial.email} encerrada.`, true);
              await loadAll();
            } catch (error) {
              showAdminAlert(error.message);
              del.disabled = false;
              del.textContent = 'Encerrar conta';
            }
          });
          actions.append(del);
        }

        return el('div', { class: 'trial-row' }, [info, status, actions]);
      })
    );
  }

  async function loadTrials() {
    if (!trialsRoot) return;
    try {
      const data = await adminFetch('/api/admin/trials');
      renderTrials(data.trials || []);
    } catch (error) {
      trialsRoot.replaceChildren(
        el('p', { class: 'muted', text: error.message })
      );
    }
  }

  /* ---------- geral ---------- */

  async function loadAll({ announce = false } = {}) {
    if (!token()) {
      showAdminAlert('Cole o token de admin para carregar o painel.');
      return;
    }
    refreshAll.disabled = true;
    refreshAll.textContent = 'Atualizando...';
    try {
      await Promise.allSettled([
        loadStats(),
        loadOrders(),
        loadSubscriptions(),
        loadTrials(),
        loadHealth(),
        loadFrost(),
        loadReapply({ run: false })
      ]);
      if (updatedAt) {
        updatedAt.textContent =
          'Atualizado às ' +
          new Date().toLocaleTimeString('pt-BR', {
            hour: '2-digit',
            minute: '2-digit'
          });
      }
      if (announce) showAdminAlert('Painel atualizado.', true);
    } finally {
      refreshAll.disabled = false;
      refreshAll.textContent = 'Atualizar tudo';
    }
  }

  backupBtn?.addEventListener('click', async () => {
    backupBtn.disabled = true;
    const label = backupBtn.textContent;
    backupBtn.textContent = 'Preparando backup...';
    try {
      const response = await fetch('/api/admin/backup', {
        headers: { 'x-admin-token': token() }
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || 'Não foi possível gerar o backup.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `primeflix-${new Date().toISOString().slice(0, 10)}.db`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      showAdminAlert('Backup do banco baixado.', true);
    } catch (error) {
      showAdminAlert(error.message);
    } finally {
      backupBtn.disabled = false;
      backupBtn.textContent = label;
    }
  });

  save.addEventListener('click', () => {
    sessionStorage.setItem('adminToken', token());
    showAdminAlert('Token salvo nesta aba.', true);
    loadAll();
  });

  refreshAll.addEventListener('click', () => loadAll({ announce: true }));
  trialsRefresh?.addEventListener('click', loadTrials);
  subsRefresh?.addEventListener('click', loadSubscriptions);
  healthRefresh?.addEventListener('click', () => loadHealth({ runCheck: true }));
  frostTest?.addEventListener('click', async () => {
    await loadFrost();
    showAdminAlert('Status do FrostStream atualizado.', true);
  });
  frostSave?.addEventListener('click', async () => {
    const url = (frostUrl?.value || '').trim();
    if (!url) {
      showAdminAlert('Cole o link do FrostStream (o que termina em /manifest.json).');
      return;
    }
    frostSave.disabled = true;
    const label = frostSave.textContent;
    frostSave.textContent = 'Salvando...';
    try {
      const data = await adminFetch('/api/admin/frost', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url })
      });
      renderFrost(data.status);
      if (frostResult && data.name) {
        frostResult.append(
          el('p', {
            class: 'muted',
            text: `Respondeu como "${data.name}" · recursos: ${(data.resources || []).join(', ')}`
          })
        );
      }
      if (frostUrl) frostUrl.value = '';
      showAdminAlert('Link do FrostStream salvo e testado.', true);
    } catch (error) {
      showAdminAlert(error.message);
    } finally {
      frostSave.disabled = false;
      frostSave.textContent = label;
    }
  });
  reapplyPreview?.addEventListener('click', () => loadReapply({ run: false }));
  reapplyRun?.addEventListener('click', () => loadReapply({ run: true }));
  logoutBtn?.addEventListener('click', async () => {
    try {
      await fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {
      /* segue para o reload */
    }
    sessionStorage.removeItem('adminToken');
    location.reload();
  });
  confirmBtn.addEventListener('click', manualConfirm);

  if (token()) loadAll();
}

initLanding();
initWizard();
initAdmin();
