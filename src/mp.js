import { config } from './config.js';

/**
 * Cliente do Mercado Pago.
 *
 * Duas cobrancas convivem:
 *  - Pix avulso (pagamento unico por periodo);
 *  - Assinatura no cartao (preapproval), que cobra sozinha a cada ciclo.
 *
 * Todo valor em centavos entra aqui e vira decimal com duas casas.
 */

const API = 'https://api.mercadopago.com';
const TIMEOUT_MS = 25_000;

function reais(cents) {
  return Number((Number(cents || 0) / 100).toFixed(2));
}

function hasToken() {
  return Boolean(config.mpAccessToken);
}

async function request(path, { method = 'GET', body = null, idempotencyKey = null } = {}) {
  if (!hasToken()) throw new Error('Mercado Pago sem MP_ACCESS_TOKEN configurado.');

  const headers = { authorization: `Bearer ${config.mpAccessToken}` };
  if (body) headers['content-type'] = 'application/json';
  if (idempotencyKey) headers['x-idempotency-key'] = String(idempotencyKey).slice(0, 64);

  let response;
  try {
    response = await fetch(`${API}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch {
    throw new Error('O Mercado Pago não respondeu. Tente de novo em instantes.');
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detalhe =
      data?.cause?.[0]?.description ||
      data?.message ||
      data?.error ||
      `O Mercado Pago respondeu ${response.status}.`;
    const error = new Error(detalhe);
    error.status = response.status;
    error.details = data;
    throw error;
  }
  return data;
}

export const mercadoPagoReady = hasToken;

/** Pix: devolve o copia e cola, o QR em base64 e quando expira. */
export async function createPixCharge({ order, plan, email, cpf = null }) {
  const expira = new Date(Date.now() + 30 * 60 * 1000);

  const body = {
    transaction_amount: reais(plan.priceCents),
    description: `Prime Flix - ${plan.name}`,
    payment_method_id: 'pix',
    external_reference: order.id,
    notification_url: `${config.publicUrl}/api/webhooks/mercadopago`,
    date_of_expiration: expira.toISOString().replace('Z', '-03:00'),
    payer: { email }
  };

  if (cpf) {
    body.payer.identification = { type: 'CPF', number: cpf };
  }

  const payment = await request('/v1/payments', {
    method: 'POST',
    body,
    idempotencyKey: order.id
  });

  const dados = payment?.point_of_interaction?.transaction_data || {};

  return {
    paymentId: payment?.id ? String(payment.id) : null,
    status: payment?.status || 'pending',
    code: dados.qr_code || null,
    image: dados.qr_code_base64 || null,
    ticketUrl: dados.ticket_url || null,
    expiresAt: payment?.date_of_expiration
      ? Date.parse(payment.date_of_expiration)
      : expira.getTime()
  };
}

/** Cartao: cria a assinatura e devolve o link do checkout do Mercado Pago. */
export async function createCardSubscription({ order, plan, email }) {
  const body = {
    reason: `Prime Flix - ${plan.name}`,
    external_reference: order.id,
    payer_email: email,
    back_url: `${config.publicUrl}/configurar?plano=${plan.id}&pedido=${order.id}&cartao=1`,
    notification_url: `${config.publicUrl}/api/webhooks/mercadopago`,
    status: 'pending',
    auto_recurring: {
      frequency: plan.periodMonths || 1,
      frequency_type: 'months',
      transaction_amount: reais(plan.priceCents),
      currency_id: 'BRL'
    }
  };

  const preapproval = await request('/preapproval', {
    method: 'POST',
    body,
    idempotencyKey: `sub-${order.id}`
  });

  return {
    preapprovalId: preapproval?.id ? String(preapproval.id) : null,
    status: preapproval?.status || 'pending',
    initPoint: preapproval?.init_point || null
  };
}

export async function getPayment(paymentId) {
  return await request(`/v1/payments/${encodeURIComponent(paymentId)}`);
}

export async function getPreapproval(preapprovalId) {
  return await request(`/preapproval/${encodeURIComponent(preapprovalId)}`);
}

export async function getAuthorizedPayment(authorizedId) {
  return await request(`/authorized_payments/${encodeURIComponent(authorizedId)}`);
}

export async function cancelPreapproval(preapprovalId) {
  return await request(`/preapproval/${encodeURIComponent(preapprovalId)}`, {
    method: 'PUT',
    body: { status: 'cancelled' }
  });
}
