import { config } from './config.js';
import https from 'node:https';
import { Resolver } from 'node:dns/promises';

export class StremioError extends Error {
  constructor(message, code = 'stremio_error') {
    super(message);
    this.name = 'StremioError';
    this.code = code;
  }
}

async function callApi(operation, payload) {
  let response;
  try {
    response = await fetch(`${config.stremioApi}/${operation}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000)
    });
  } catch {
    throw new StremioError(
      'Não foi possível conectar agora. Tente de novo em instantes.',
      'network'
    );
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    throw new StremioError('O servidor respondeu em um formato inesperado.', 'bad_response');
  }

  if (data && data.error) {
    const code = mapErrorCode(data.error);
    const friendly = {
      invalid_email: 'E-mail inválido. Confira e tente de novo.',
      email_taken: 'Já existe uma conta com esse e-mail.',
      bad_password: 'Senha incorreta. Confira e tente de novo.'
    };
    throw new StremioError(friendly[code] || data.error.message, code);
  }
  if (!response.ok) {
    throw new StremioError(`O servidor respondeu ${response.status}.`, 'http_error');
  }
  return data ? data.result : null;
}

function mapErrorCode(error) {
  const message = String(error.message || '').toLowerCase();
  if (error.code === 26) return 'invalid_email';
  if (message.includes('already') || message.includes('exists')) return 'email_taken';
  if (message.includes('password') || message.includes('passphrase')) return 'bad_password';
  if (message.includes('email')) return 'invalid_email';
  return 'stremio_error';
}

/** Cria a conta. Retorna { authKey, user }. A senha não é persistida. */
export async function register({ email, password, marketing = false }) {
  const result = await callApi('register', {
    email,
    password,
    gdpr_consent: {
      tos: true,
      privacy: true,
      marketing: Boolean(marketing),
      from: 'web'
    }
  });
  if (!result?.authKey) {
    throw new StremioError(
      'A conta foi criada, mas o servidor não devolveu a chave de acesso. Tente entrar.',
      'no_authkey'
    );
  }
  return { authKey: result.authKey, user: result.user || { email } };
}

/** Entra na conta. Retorna { authKey, user }. */
export async function login(email, password) {
  const result = await callApi('login', { email, password });
  if (!result?.authKey) {
    throw new StremioError('Login aceito, mas nenhuma chave foi devolvida.', 'no_authkey');
  }
  return { authKey: result.authKey, user: result.user || { email } };
}

export async function getAddonCollection(authKey) {
  const result = await callApi('addonCollectionGet', { authKey, update: true });
  return { addons: Array.isArray(result?.addons) ? result.addons : [] };
}

export async function setAddonCollection(authKey, addons) {
  return (await callApi('addonCollectionSet', { authKey, addons })) ?? {};
}

/**
 * Pede a exclusao da conta. A Stremio trata como solicitacao (prazo legal),
 * entao o encerramento do teste tambem limpa os addons e derruba a sessao.
 */
export async function requestAccountDeletion(authKey) {
  return (await callApi('deleteAccount', { authKey })) ?? {};
}

/** Invalida a chave de acesso atual (a pessoa pode entrar de novo com a senha). */
export async function logout(authKey) {
  return (await callApi('logout', { authKey })) ?? {};
}

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

/**
 * Alguns provedores deixam o DNS local preso em cache negativo para dominios
 * de addon. Quando o getaddrinfo falha com ENOTFOUND, resolvemos por DNS
 * publico e refazemos a requisicao TLS mantendo o mesmo host/SNI.
 */
function publicDnsLookup() {
  const resolver = new Resolver();
  resolver.setServers(['1.1.1.1', '8.8.8.8']);
  return (hostname, options, callback) => {
    resolver
      .resolve4(hostname)
      .then((addresses) => {
        if (options?.all) {
          callback(null, addresses.map((address) => ({ address, family: 4 })));
          return;
        }
        callback(null, addresses[0], 4);
      })
      .catch((error) => callback(error));
  };
}

function requestJson(parsed, headers, timeout) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      parsed,
      { method: 'GET', headers, lookup: publicDnsLookup(), timeout },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          const next = new URL(res.headers.location, parsed);
          requestJson(next, headers, timeout).then(resolve, reject);
          return;
        }
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            text: Buffer.concat(chunks).toString('utf8')
          })
        );
      }
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

/** Busca o manifest e valida o mínimo que o Stremio exige. */
export async function fetchManifest(url, { timeout = 15000 } = {}) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new StremioError('URL de addon inválida.', 'bad_url');
  }
  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    throw new StremioError('URL de addon inválida.', 'bad_url');
  }

  const headers = {
    accept: 'application/json',
    'user-agent': 'Stremio/1.6.14'
  };

  let bodyText;
  try {
    const response = await fetch(parsed, {
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(timeout)
    });
    if (!response.ok) {
      throw new StremioError(`O addon respondeu ${response.status}.`, 'http_error');
    }
    bodyText = await response.text();
  } catch (error) {
    if (error instanceof StremioError) throw error;
    if (error?.cause?.code !== 'ENOTFOUND') {
      throw new StremioError('O addon não respondeu a tempo.', 'timeout');
    }
    try {
      const fallback = await requestJson(parsed, headers, timeout);
      if (fallback.status < 200 || fallback.status >= 300) {
        throw new StremioError(`O addon respondeu ${fallback.status}.`, 'http_error');
      }
      bodyText = fallback.text;
    } catch (fallbackError) {
      if (fallbackError instanceof StremioError) throw fallbackError;
      throw new StremioError('O addon não respondeu a tempo.', 'timeout');
    }
  }

  let manifest;
  try {
    manifest = JSON.parse(bodyText);
  } catch {
    throw new StremioError('O addon retornou um manifest inválido.', 'bad_manifest');
  }

  if (!manifest || typeof manifest.id !== 'string' || typeof manifest.name !== 'string') {
    throw new StremioError('Manifest sem id ou nome.', 'bad_manifest');
  }
  if (!Array.isArray(manifest.resources)) {
    throw new StremioError('Manifest sem lista de resources.', 'bad_manifest');
  }
  return manifest;
}
