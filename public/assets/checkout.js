/* Prime Flix - checkout compartilhado (configurar e renovar).
 *
 * Dois modos:
 *  - manual: chave Pix fixa, confirmacao pelo painel (como era antes);
 *  - mercadopago: Pix com QR gerado na hora ou assinatura no cartao.
 */

const POLL_MS = 5000;

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    headers: options.body ? { 'content-type': 'application/json' } : undefined,
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.error || 'Não foi possível falar com o servidor.');
  }
  return data;
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === 'text') node.textContent = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key === 'class') node.className = value;
    else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else node.setAttribute(key, value);
  }
  for (const child of [].concat(children)) {
    if (child != null) node.append(child);
  }
  return node;
}

function formatarPreco(cents) {
  return (Number(cents || 0) / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  });
}

function mmss(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function iconePix() {
  return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3.5 8 7.5 12 11.5 16 7.5 12 3.5Z"/><path d="M12 12.5 8 16.5 12 20.5 16 16.5 12 12.5Z"/><path d="M3.5 12 7.5 8 11.5 12 7.5 16 3.5 12Z"/><path d="M12.5 12 16.5 8 20.5 12 16.5 16 12.5 12Z"/></svg>';
}

function iconeCartao() {
  return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="5" width="19" height="14" rx="3"/><path d="M2.5 9.5h19"/><path d="M6 14.5h4"/></svg>';
}

/**
 * Monta o checkout dentro do elemento `box`.
 */
export function initCheckout({
  box,
  mode = 'manual',
  plan = null,
  manualPix = null,
  createOrder,
  statusUrl,
  onPaid = () => {},
  onPending = () => {},
  alert = () => {}
}) {
  if (!box) return null;

  const ctx = { plan, manualPix, mode };
  const estado = { orderId: null, timer: null, expiraEm: null };

  const metodos = box.querySelector('#pay-methods');
  const areaPix = box.querySelector('#pix-area');
  const qrImagem = box.querySelector('#pix-image');
  const codigoPix = box.querySelector('#pix-code');
  const copiarPix = box.querySelector('#copy-pix');
  const status = box.querySelector('#pay-status');
  const botaoVoltar = box.querySelector('#pix-back');
  const dicaPix = box.querySelector('#pix-hint');

  function pararPolling() {
    if (estado.timer) clearInterval(estado.timer);
    estado.timer = null;
  }

  function mostrarStatus(texto) {
    if (!status) return;
    if (!texto) {
      status.classList.add('hidden');
      return;
    }
    status.textContent = texto;
    status.classList.remove('hidden');
  }

  function moeda() {
    return formatarPreco(ctx.plan?.priceCents || 0);
  }

  function periodoLabel() {
    const sufixo = ctx.plan?.periodSuffix || '';
    if (sufixo === '/mês') return 'todo mês';
    if (sufixo === '/ano') return 'todo ano';
    return 'a cada ciclo';
  }

  function renderMetodos() {
    if (!metodos) return;
    metodos.replaceChildren(
      el('strong', { id: 'pay-title', text: 'Como você quer pagar?' }),
      el('p', {
        id: 'pay-copy',
        class: 'panel-sub',
        text: 'Os dois liberam a instalação na hora. Escolha o que for mais fácil.'
      }),
      el('div', { class: 'pay-options' }, [
        el('button', { class: 'pay-option', type: 'button', onclick: () => escolherPix() }, [
          el('span', { class: 'pay-option-icon', 'aria-hidden': 'true', html: iconePix() }),
          el('span', { class: 'pay-option-copy' }, [
            el('strong', { text: 'Pix' }),
            el('small', { text: 'QR Code na hora. Você paga quando quiser renovar.' })
          ]),
          el('span', { class: 'pay-option-amount', text: moeda() })
        ]),
        el('button', { class: 'pay-option', type: 'button', onclick: () => escolherCartao() }, [
          el('span', { class: 'pay-option-icon', 'aria-hidden': 'true', html: iconeCartao() }),
          el('span', { class: 'pay-option-copy' }, [
            el('strong', { text: 'Cartão' }),
            el('small', { text: `Renova sozinho ${periodoLabel()}. Cancele quando quiser.` })
          ]),
          el('span', {
            class: 'pay-option-amount',
            text: `${moeda()}${ctx.plan?.periodSuffix || ''}`
          })
        ])
      ])
    );
  }

  async function garantirPedido() {
    if (estado.orderId) return estado.orderId;
    const id = await createOrder();
    estado.orderId = id;
    return id;
  }

  function atualizarDica() {
    if (!dicaPix) return;
    if (!estado.expiraEm) {
      dicaPix.textContent =
        'Depois de pagar, a confirmação chega sozinha. Esta página atualiza a cada 5 segundos.';
      return;
    }
    const resta = estado.expiraEm - Date.now();
    dicaPix.textContent =
      resta > 0
        ? `O QR Code vale por ${mmss(resta)}. Depois de pagar, a confirmação chega sozinha.`
        : 'Este QR Code venceu. Gere um novo para pagar.';
  }

  function mostrarPix(pix) {
    if (metodos) metodos.classList.add('hidden');
    if (areaPix) areaPix.classList.remove('hidden');

    if (qrImagem) {
      if (pix?.image) {
        qrImagem.src = `data:image/png;base64,${pix.image}`;
        qrImagem.classList.remove('hidden');
      } else {
        qrImagem.classList.add('hidden');
      }
    }

    if (codigoPix) codigoPix.textContent = pix?.code || '';
    if (copiarPix) copiarPix.classList.toggle('hidden', !pix?.code);

    estado.expiraEm = pix?.expiresAt || null;
    mostrarStatus('Aguardando o Pix');
    atualizarDica();
    pararPolling();
    estado.timer = setInterval(async () => {
      atualizarDica();
      await checar();
    }, POLL_MS);
  }

  async function escolherPix() {
    try {
      mostrarStatus('Gerando o QR Code...');
      const id = await garantirPedido();
      const data = await requestJson(`/api/orders/${encodeURIComponent(id)}/pix`, {
        method: 'POST',
        body: {}
      });
      if (data?.order?.status === 'paid' || data?.order?.status === 'used') {
        await concluir();
        return;
      }
      mostrarPix(data?.pix || {});
    } catch (error) {
      mostrarStatus('');
      alert(error.message);
    }
  }

  async function escolherCartao() {
    try {
      mostrarStatus('Abrindo o cartão...');
      const id = await garantirPedido();
      const data = await requestJson(`/api/orders/${encodeURIComponent(id)}/card`, {
        method: 'POST'
      });
      if (data?.initPoint) {
        location.href = data.initPoint;
        return;
      }
      throw new Error('O Mercado Pago não devolveu o link do cartão.');
    } catch (error) {
      mostrarStatus('');
      alert(error.message);
    }
  }

  async function checar() {
    if (!estado.orderId) return false;
    try {
      const data = await requestJson(statusUrl(estado.orderId));
      const pedido = data?.order;
      if (!pedido) return false;
      if (pedido.status === 'paid' || pedido.status === 'used') {
        await concluir();
        return true;
      }
      onPending(pedido);
      return false;
    } catch {
      return false;
    }
  }

  async function concluir() {
    pararPolling();
    mostrarStatus('Pagamento confirmado');
    if (areaPix) areaPix.classList.add('hidden');
    if (metodos) metodos.classList.add('hidden');
    const titulo = box.querySelector('#pay-title');
    const copia = box.querySelector('#pay-copy');
    if (titulo) titulo.textContent = 'Pagamento confirmado';
    if (copia) copia.textContent = 'Tudo certo. Agora aplique as preferências.';
    await onPaid();
  }

  function abrirManual() {
    if (metodos) metodos.classList.add('hidden');
    if (areaPix) areaPix.classList.remove('hidden');

    if (qrImagem) {
      if (ctx.manualPix?.image) {
        qrImagem.src = ctx.manualPix.image;
        qrImagem.classList.remove('hidden');
      } else {
        qrImagem.classList.add('hidden');
      }
    }

    if (codigoPix) codigoPix.textContent = ctx.manualPix?.key || '';
    if (copiarPix) copiarPix.classList.toggle('hidden', !ctx.manualPix?.key);
    if (dicaPix) {
      dicaPix.textContent =
        'Pague o Pix e aguarde a confirmação. Esta página atualiza sozinha.';
    }
    mostrarStatus('Aguardando pagamento');
  }

  copiarPix?.addEventListener('click', async () => {
    const texto = codigoPix?.textContent || '';
    if (!texto) return;
    try {
      await navigator.clipboard.writeText(texto);
      copiarPix.textContent = 'Copiado';
      setTimeout(() => {
        copiarPix.textContent = 'Copiar';
      }, 1800);
    } catch {
      alert('Não foi possível copiar. Selecione o código na tela.');
    }
  });

  botaoVoltar?.addEventListener('click', () => {
    pararPolling();
    if (areaPix) areaPix.classList.add('hidden');
    if (metodos) metodos.classList.remove('hidden');
    mostrarStatus('');
  });

  function abrir() {
    box.classList.remove('hidden');
    if (metodos) metodos.classList.remove('hidden');
    if (areaPix) areaPix.classList.add('hidden');
    mostrarStatus('');
    if (ctx.mode === 'manual') abrirManual();
    else renderMetodos();
  }

  /** Volta de um pedido existente (recarregou a pagina, voltou do cartao). */
  async function retomar(orderId, { aguardandoCartao = false } = {}) {
    estado.orderId = orderId;
    box.classList.remove('hidden');
    if (aguardandoCartao && metodos) metodos.classList.add('hidden');
    if (aguardandoCartao && areaPix) areaPix.classList.add('hidden');
    if (aguardandoCartao) mostrarStatus('Confirmando o cartão...');

    const pago = await checar();
    if (pago) return true;

    pararPolling();
    estado.timer = setInterval(() => checar(), POLL_MS);
    return false;
  }

  return {
    abrir,
    retomar,
    checar,
    parar: pararPolling,
    setContext({ plan: novoPlano = null, manualPix: novoPix = null, mode: novoModo = null } = {}) {
      if (novoPlano) ctx.plan = novoPlano;
      if (novoPix) ctx.manualPix = novoPix;
      if (novoModo) ctx.mode = novoModo;
    },
    get orderId() {
      return estado.orderId;
    },
    set orderId(id) {
      estado.orderId = id;
    }
  };
}
