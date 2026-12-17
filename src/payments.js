import crypto from 'node:crypto';
import { config } from './config.js';
import { formatMoney, findPlan, findLegacyPlan } from './plans.js';
import {
  createPixCharge,
  createCardSubscription,
  cancelPreapproval,
  getPayment,
  getPreapproval,
  getAuthorizedPayment,
  mercadoPagoReady
} from './mp.js';
import * as store from './db.js';

export function paymentMode() {
  return config.paymentMode;
}

/** Cria o pedido e inicia o checkout conforme o modo configurado. */
export async function createCheckout(plan, email = null) {
  const id = crypto.randomUUID();

  if (config.paymentMode === 'off') {
    store.createOrder({
      id,
      planId: plan.id,
      amountCents: plan.priceCents,
      status: 'paid',
      provider: 'off',
      email
    });
    return { id, status: 'paid', mode: 'off' };
  }

  if (config.paymentMode === 'manual') {
    if (!config.pix.key) {
      throw new Error('Pagamento manual sem PIX_KEY configurada.');
    }
    store.createOrder({
      id,
      planId: plan.id,
      amountCents: plan.priceCents,
      status: 'pending',
      provider: 'manual',
      email
    });
    return {
      id,
      status: 'pending',
      mode: 'manual',
      pix: {
        key: config.pix.key,
        name: config.pix.name,
        city: config.pix.city,
        amount: formatMoney(plan.priceCents)
      },
      note: 'Pague o Pix e aguarde a confirmação. A página atualiza sozinha.'
    };
  }

  if (config.paymentMode === 'mercadopago') {
    if (!mercadoPagoReady()) {
      throw new Error('Pagamento online ainda não está configurado.');
    }

    store.createOrder({
      id,
      planId: plan.id,
      amountCents: plan.priceCents,
      status: 'pending',
      provider: 'mercadopago',
      email
    });

    return {
      id,
      status: 'pending',
      mode: 'mercadopago',
      methods: ['pix', 'card'],
      amountCents: plan.priceCents,
      amount: formatMoney(plan.priceCents),
      email: email || null
    };
  }

  throw new Error('Modo de pagamento inválido.');
}

function planOf(order) {
  return findPlan(order.plan_id) || findLegacyPlan(order.plan_id);
}

function pendingOrder(orderId) {
  const order = store.getOrder(orderId);
  if (!order) {
    const error = new Error('Pedido não encontrado.');
    error.code = 'order_not_found';
    throw error;
  }
  if (order.status === 'paid' || order.status === 'used') {
    const error = new Error('Este pedido já está pago.');
    error.code = 'order_paid';
    throw error;
  }
  if (!order.email) {
    const error = new Error('Crie a conta antes de pagar: o e-mail é o que libera o acesso.');
    error.code = 'email_required';
    throw error;
  }
  return order;
}

/** Gera (ou reaproveita) o Pix de um pedido. */
export async function createPixForOrder(orderId, { cpf = null } = {}) {
  const order = pendingOrder(orderId);
  const plan = planOf(order);
  if (!plan) throw new Error('Plano não encontrado.');

  // Pix ja gerado e ainda valido: devolve o mesmo, para nao criar dois.
  if (order.pix_code && order.pix_expires_at && order.pix_expires_at > Date.now() + 30_000) {
    return {
      orderId: order.id,
      reused: true,
      pix: {
        code: order.pix_code,
        image: order.pix_image,
        expiresAt: order.pix_expires_at,
        status: 'pending'
      }
    };
  }

  const pix = await createPixCharge({ order, plan, email: order.email, cpf });
  store.setOrderMethod(order.id, 'pix');
  store.setOrderPix(order.id, {
    code: pix.code,
    image: pix.image,
    expiresAt: pix.expiresAt,
    providerRef: pix.paymentId
  });

  return { orderId: order.id, reused: false, pix };
}

/** Cria a assinatura no cartao e devolve o link do checkout. */
export async function createCardForOrder(orderId) {
  const order = pendingOrder(orderId);
  const plan = planOf(order);
  if (!plan) throw new Error('Plano não encontrado.');

  const assinatura = await createCardSubscription({ order, plan, email: order.email });
  if (!assinatura.initPoint) {
    throw new Error('O Mercado Pago não devolveu o link do cartão.');
  }

  store.setOrderMethod(order.id, 'card');
  if (assinatura.preapprovalId) {
    store.setProviderRef(order.id, assinatura.preapprovalId);
  }

  return {
    orderId: order.id,
    preapprovalId: assinatura.preapprovalId,
    initPoint: assinatura.initPoint
  };
}

/** O pedido libera a criação da conta? */
export function isOrderPaid(orderId, planId) {
  if (config.paymentMode === 'off') return true;
  const order = store.getOrder(orderId);
  return Boolean(
    order && order.plan_id === planId && (order.status === 'paid')
  );
}

export function consumeOrder(orderId) {
  if (config.paymentMode === 'off') return;
  store.markOrderUsed(orderId);
}

/** Confirma um pagamento avulso (Pix) ou a primeira cobrança de uma assinatura. */
export async function syncMercadoPagoPayment(paymentId) {
  const payment = await getPayment(paymentId);
  const orderId = payment?.external_reference ? String(payment.external_reference) : null;
  const status = payment?.status || 'unknown';

  if (!orderId) return { orderId: null, status };

  if (status === 'approved') {
    if (store.getOrder(orderId)) {
      store.markOrderPaid(orderId, String(payment.id));
    }
    return {
      orderId,
      status: 'paid',
      preapprovalId: payment?.preapproval_id ? String(payment.preapproval_id) : null
    };
  }

  return { orderId, status };
}

/**
 * Uma cobranca da assinatura (a primeira ou as seguintes).
 * Nao grava nada: o servidor decide o que fazer com o resultado.
 */
export async function syncAuthorizedPayment(authorizedId) {
  const autorizado = await getAuthorizedPayment(authorizedId);
  const preapprovalId = autorizado?.preapproval_id ? String(autorizado.preapproval_id) : null;

  let email = null;
  let planId = null;
  let firstOrderId = null;

  if (preapprovalId) {
    try {
      const pre = await getPreapproval(preapprovalId);
      email = pre?.payer_email ? String(pre.payer_email).toLowerCase() : null;
      firstOrderId = pre?.external_reference ? String(pre.external_reference) : null;
      const firstOrder = firstOrderId ? store.getOrder(firstOrderId) : null;
      planId = firstOrder?.plan_id || null;
      if (!email && firstOrder?.email) email = firstOrder.email;
    } catch (error) {
      console.error('[mp] preapproval', preapprovalId, error?.message || error);
    }
  }

  if (!planId && email) {
    planId = store.getSubscriptionByEmail(email)?.plan_id || null;
  }
  if (!planId) planId = 'mensal';

  const valor = autorizado?.transaction_amount ?? autorizado?.payment?.transaction_amount ?? null;
  const amountCents = valor != null ? Math.round(Number(valor) * 100) : null;

  return {
    authorizedId: String(authorizedId),
    status: autorizado?.status || 'unknown',
    preapprovalId,
    email,
    planId,
    amountCents,
    paymentId: autorizado?.payment?.id ? String(autorizado.payment.id) : null
  };
}

/** Estado atual da assinatura no Mercado Pago (authorized, paused, cancelled...). */
export async function syncPreapproval(preapprovalId) {
  const pre = await getPreapproval(preapprovalId);
  return {
    preapprovalId: String(preapprovalId),
    status: pre?.status || 'unknown',
    email: pre?.payer_email ? String(pre.payer_email).toLowerCase() : null,
    orderId: pre?.external_reference ? String(pre.external_reference) : null
  };
}

/** Cancela a cobranca recorrente de um assinante. */
export async function cancelSubscriptionForEmail(email) {
  const assinatura = store.getSubscriptionByEmail(email);
  if (!assinatura?.mp_preapproval_id) return { canceled: false };

  await cancelPreapproval(assinatura.mp_preapproval_id);
  store.setSubscriptionPreapproval(email, {
    preapprovalId: assinatura.mp_preapproval_id,
    status: 'cancelled',
    autoRenew: false
  });
  return { canceled: true };
}

/** Valida a assinatura do webhook (quando MP_WEBHOOK_SECRET está configurado). */
export function verifyMercadoPagoSignature(req, dataId) {
  if (!config.mpWebhookSecret) return true;

  const signature = req.headers['x-signature'];
  const requestId = req.headers['x-request-id'];
  if (typeof signature !== 'string' || typeof requestId !== 'string') return false;

  const parts = Object.fromEntries(
    signature.split(',').map((part) => {
      const [key, value] = part.split('=');
      return [key?.trim(), value?.trim()];
    })
  );
  if (!parts.ts || !parts.v1) return false;

  const manifest = `id:${dataId};request-id:${requestId};ts:${parts.ts};`;
  const expected = crypto
    .createHmac('sha256', config.mpWebhookSecret)
    .update(manifest)
    .digest('hex');

  const received = Buffer.from(parts.v1, 'hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  if (received.length !== expectedBuffer.length) return false;
  return crypto.timingSafeEqual(received, expectedBuffer);
}

export function orderSummary(orderId) {
  const order = store.getOrder(orderId);
  if (!order) return null;
  return {
    id: order.id,
    planId: order.plan_id,
    status: order.status,
    email: order.email || null,
    amountCents: order.amount_cents,
    amount: formatMoney(order.amount_cents),
    method: order.method || null,
    pixExpiresAt: order.pix_expires_at || null
  };
}
