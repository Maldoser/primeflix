import crypto from 'node:crypto';
import { config } from './config.js';
import { formatMoney } from './plans.js';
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
    if (!config.mpAccessToken) {
      throw new Error('Mercado Pago sem MP_ACCESS_TOKEN configurado.');
    }

    store.createOrder({
      id,
      planId: plan.id,
      amountCents: plan.priceCents,
      status: 'pending',
      provider: 'mercadopago',
      email
    });

    const body = {
      items: [
        {
          id: plan.id,
          title: `Prime Flix - ${plan.name}`,
          description: plan.tagline,
          quantity: 1,
          currency_id: 'BRL',
          unit_price: plan.priceCents / 100
        }
      ],
      external_reference: id,
      statement_descriptor: 'STREMIO FACIL',
      back_urls: {
        success: `${config.publicUrl}/configurar?plano=${plan.id}&pedido=${id}`,
        pending: `${config.publicUrl}/configurar?plano=${plan.id}&pedido=${id}`,
        failure: `${config.publicUrl}/configurar?plano=${plan.id}&pedido=${id}`
      },
      auto_return: 'approved',
      notification_url: `${config.publicUrl}/api/webhooks/mercadopago`
    };

    const response = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.mpAccessToken}`
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000)
    });

    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.init_point) {
      const message = data?.message || 'O Mercado Pago recusou o checkout.';
      throw new Error(message);
    }

    return {
      id,
      status: 'pending',
      mode: 'mercadopago',
      initPoint: data.init_point,
      sandboxInitPoint: data.sandbox_init_point ?? null
    };
  }

  throw new Error('Modo de pagamento inválido.');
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

/** Consulta o pagamento no Mercado Pago e marca o pedido como pago. */
export async function syncMercadoPagoPayment(paymentId) {
  if (!config.mpAccessToken) throw new Error('Mercado Pago sem token.');

  const response = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
    headers: { authorization: `Bearer ${config.mpAccessToken}` },
    signal: AbortSignal.timeout(20000)
  });
  const payment = await response.json().catch(() => null);

  if (!response.ok || !payment) {
    throw new Error('Não foi possível consultar o pagamento.');
  }

  if (payment.status === 'approved' && payment.external_reference) {
    store.markOrderPaid(payment.external_reference, String(payment.id));
    return { orderId: payment.external_reference, status: 'paid' };
  }

  return { orderId: payment.external_reference ?? null, status: payment.status ?? 'unknown' };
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
    amount: formatMoney(order.amount_cents)
  };
}
