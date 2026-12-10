import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnv(path.join(root, '.env'));

const dataDir = process.env.DATA_DIR
  ? path.resolve(String(process.env.DATA_DIR).trim())
  : path.join(root, '.data');
fs.mkdirSync(dataDir, { recursive: true });

function resolveSecret() {
  if (process.env.APP_SECRET && process.env.APP_SECRET.length >= 16) {
    return process.env.APP_SECRET;
  }
  const keyFile = path.join(dataDir, 'secret.key');
  if (fs.existsSync(keyFile)) return fs.readFileSync(keyFile, 'utf8').trim();
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(keyFile, generated, { mode: 0o600 });
  return generated;
}

const port = Number(process.env.PORT || 3000);
const paymentMode = ['off', 'manual', 'mercadopago'].includes(process.env.PAYMENT_MODE)
  ? process.env.PAYMENT_MODE
  : 'off';
const trialMinutesRaw = process.env.TRIAL_MINUTES;
const trialMinutesValue = Number(trialMinutesRaw);
const trialHours = Number(process.env.TRIAL_HOURS || 48);
const trialMinutes =
  trialMinutesRaw && Number.isFinite(trialMinutesValue) && trialMinutesValue >= 1 && trialMinutesValue <= 10080
    ? Math.floor(trialMinutesValue)
    : Number.isFinite(trialHours) && trialHours >= 1 && trialHours <= 168
      ? Math.floor(trialHours * 60)
      : 48 * 60;
const trialPlan = process.env.TRIAL_PLAN || 'mensal';

export const config = {
  root,
  dataDir,
  port,
  publicUrl: (process.env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/$/, ''),
  stremioApi: (process.env.STREMIO_API || 'https://api.strem.io/api').replace(/\/$/, ''),
  secret: resolveSecret(),
  // 24h: quem cria o teste e vai configurar no dia seguinte ainda encontra a sessao.
  sessionMinutes: 1440,
  paymentMode,
  mpAccessToken: process.env.MP_ACCESS_TOKEN || '',
  mpWebhookSecret: process.env.MP_WEBHOOK_SECRET || '',
  pix: {
    key: process.env.PIX_KEY || '',
    name: process.env.PIX_NAME || '',
    city: process.env.PIX_CITY || ''
  },
  adminToken: process.env.ADMIN_TOKEN || '',
  telegram: {
    botToken: process.env.TELEGRAM_BOT_TOKEN || '',
    chatId: process.env.TELEGRAM_CHAT_ID || ''
  },
  renewal: {
    enabled: process.env.RENEWAL_ENABLED !== 'false',
    days: (() => {
      const value = Number(process.env.RENEWAL_DAYS || 7);
      return Number.isFinite(value) && value >= 1 && value <= 60 ? Math.floor(value) : 7;
    })()
  },
  trial: {
    enabled: process.env.TRIAL_ENABLED !== 'false',
    minutes: trialMinutes,
    planId: trialPlan
  }
};

export const isHttps = config.publicUrl.startsWith('https://');
