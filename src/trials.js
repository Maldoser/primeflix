import crypto from 'node:crypto';
import { config } from './config.js';
import { encrypt, decrypt } from './crypto.js';
import {
  register,
  setAddonCollection,
  requestAccountDeletion,
  logout
} from './stremio.js';
import * as store from './db.js';
import { findPlan } from './plans.js';

export class TrialError extends Error {
  constructor(message, code = 'trial_error') {
    super(message);
    this.name = 'TrialError';
    this.code = code;
  }
}

export function trialDurationLabel(minutes) {
  const total = Math.max(1, Math.round(Number(minutes) || 0));
  // Ate 48h o rotulo em horas e mais claro para o cliente (ex.: "48 horas").
  if (total % 1440 === 0 && total >= 4320) {
    const days = total / 1440;
    return `${days} ${days === 1 ? 'dia' : 'dias'}`;
  }
  if (total % 60 === 0) {
    const hours = total / 60;
    return `${hours} ${hours === 1 ? 'hora' : 'horas'}`;
  }
  return `${total} ${total === 1 ? 'minuto' : 'minutos'}`;
}

export function trialConfig() {
  return {
    enabled: config.trial.enabled,
    minutes: config.trial.minutes,
    label: trialDurationLabel(config.trial.minutes),
    planId: findPlan(config.trial.planId) ? config.trial.planId : 'mensal'
  };
}

/**
 * Senha simples de digitar na TV.
 *
 * Antes era "Sf!" + 14 caracteres aleatorios. Segura, mas impossivel de
 * digitar no controle remoto. Agora e palavra + palavra + 3 numeros, tudo
 * minusculo e sem acento: "gatosol482".
 *
 * O ganho de seguranca da senha antiga nao pagava o custo de ninguem conseguir
 * entrar na TV.
 */
const PALAVRAS = [
  'casa', 'gato', 'bola', 'uva', 'ceu', 'sol', 'mar', 'lua', 'rio', 'mel',
  'pao', 'sopa', 'dedo', 'fogo', 'fada', 'mago', 'pato', 'sapo', 'urso',
  'vaca', 'leao', 'trem', 'bolo', 'mesa', 'cama', 'copo', 'neve', 'flor',
  'doce', 'riso', 'azul', 'amor', 'vida', 'luta', 'muro', 'teto', 'vela',
  'rosa', 'roxo', 'duna', 'mapa', 'mito', 'gema', 'cais', 'cabo', 'lima',
  'teia', 'bico', 'gelo', 'kiwi'
];

function palavraAleatoria(exceto = '') {
  for (;;) {
    const palavra = PALAVRAS[crypto.randomInt(PALAVRAS.length)];
    if (palavra !== exceto) return palavra;
  }
}

/** Senha legivel: duas palavras + dois numeros. Ex.: gatobola48 */
export function generatePassword() {
  const primeira = palavraAleatoria();
  const segunda = palavraAleatoria(primeira);
  return `${primeira}${segunda}${crypto.randomInt(10, 100)}`;
}

export async function createTrialAccount({ email, marketing = false }) {
  const info = trialConfig();
  if (!info.enabled) {
    throw new TrialError('O teste grátis está desativado.', 'trial_disabled');
  }
  if (store.getTrialByEmail(email)) {
    throw new TrialError('Este e-mail já usou o teste grátis.', 'trial_used');
  }

  const password = generatePassword();
  const { authKey, user } = await register({ email, password, marketing });

  let trial;
  try {
    trial = store.createTrial({
      id: crypto.randomUUID(),
      email: user.email || email,
      planId: info.planId,
      authKeyEncrypted: encrypt(authKey),
      passwordEncrypted: encrypt(password),
      expiresAt: Date.now() + info.minutes * 60 * 1000
    });
  } catch (error) {
    await logout(authKey).catch(() => {});
    throw error;
  }

  return { trial, authKey, password, user };
}

/**
 * Encerra o teste: limpa os addons, pede a exclusao e derruba a sessao.
 * A Stremio pode segurar a exclusao por obrigacao legal, mas o conteudo
 * configurado e a sessao sao cortados na hora.
 */
async function terminateTrial(trial) {
  const authKey = decrypt(trial.auth_key_encrypted);
  const result = {
    addonsCleared: false,
    deletionRequested: false,
    loggedOut: false,
    errors: []
  };

  try {
    await setAddonCollection(authKey, []);
    result.addonsCleared = true;
  } catch (error) {
    result.errors.push(`addons: ${error?.message || error}`);
  }

  try {
    await requestAccountDeletion(authKey);
    result.deletionRequested = true;
  } catch (error) {
    result.errors.push(`exclusão: ${error?.message || error}`);
  }

  try {
    await logout(authKey);
    result.loggedOut = true;
  } catch (error) {
    result.errors.push(`sessão: ${error?.message || error}`);
  }

  return result;
}

export async function deleteTrialNow(trial) {
  const result = await terminateTrial(trial);
  if (result.addonsCleared || result.deletionRequested || result.loggedOut) {
    store.markTrialDeleted(trial.id);
    return { ok: true, ...result };
  }
  store.markTrialDeleteFailed(trial.id, result.errors.join(' | '));
  return { ok: false, ...result };
}

export async function cleanupExpiredTrials() {
  const trials = store.listTrialsToDelete();
  for (const trial of trials) {
    // Quem virou assinante nunca perde a conta, mesmo que o teste ja tenha vencido.
    if (store.getSubscriptionByEmail(trial.email)) {
      store.markTrialConverted(trial.email);
      console.log(
        `[teste] mantido como assinante: ${trial.email} (teste vencido, assinatura ativa)`
      );
      continue;
    }
    try {
      const result = await deleteTrialNow(trial);
      if (result.ok) {
        console.log(
          `[teste] conta encerrada: ${trial.email} ` +
          `(addons: ${result.addonsCleared}, exclusão: ${result.deletionRequested}, sessão: ${result.loggedOut})`
        );
      } else {
        console.error(
          `[teste] falha ao encerrar ${trial.email}: ${result.errors.join(' | ')}`
        );
      }
    } catch (error) {
      store.markTrialDeleteFailed(trial.id, error?.message || 'erro');
      console.error(`[teste] falha ao encerrar ${trial.email}:`, error?.message || error);
    }
  }
  return trials.length;
}

export function publicTrial(trial) {
  if (!trial) return null;

  // Modo conferencia: mostra a tela de teste vencendo/vencido sem tocar na data real.
  const demo = trial.status === 'active' ? demoTrialState(trial) : null;
  const expiresAt =
    demo?.state === 'expired'
      ? (demo.stageAt || Date.now()) - 30 * 60 * 1000
      : demo
        ? (demo.stageAt || Date.now()) + 2 * 60 * 60 * 1000
        : trial.expires_at;
  const status = demo?.state === 'expired' ? 'expired' : trial.status;

  return {
    id: trial.id,
    planId: trial.plan_id,
    status,
    expiresAt,
    active: status === 'active' && expiresAt > Date.now(),
    demo: demo?.state || null,
    demoAuto: Boolean(demo?.stageAt)
  };
}

/**
 * Estado simulado do teste.
 * - "expiring": mostra faltando pouco
 * - "expired": mostra vencido
 * - auto: comeca expirando e vira vencido no horario marcado (stageAt)
 */
export function demoTrialState(trial) {
  if (!trial?.email_key) return null;
  const raw = store.getTrialDemoState(trial.email_key);
  if (!raw) return null;
  if (raw === 'expiring' || raw === 'expired') return { state: raw, stageAt: 0 };

  try {
    const parsed = JSON.parse(raw);
    if (parsed?.mode === 'auto') {
      const stageAt = Number(parsed.stageAt) || 0;
      return {
        state: Date.now() >= stageAt ? 'expired' : 'expiring',
        stageAt
      };
    }
    if (parsed?.state === 'expiring' || parsed?.state === 'expired') {
      return { state: parsed.state, stageAt: 0 };
    }
  } catch {
    return null;
  }
  return null;
}

/** Senha gerada no cadastro do teste, somente para a sessao dona da conta. */
export function trialPassword(trial) {
  if (!trial?.password_encrypted) return null;
  try {
    return decrypt(trial.password_encrypted);
  } catch (error) {
    console.error('[teste] senha:', error?.message || error);
    return null;
  }
}
