/**
 * Catalogo de addons e das opcoes que o cliente escolhe.
 *
 * As opcoes abaixo espelham as paginas de configuracao de cada addon:
 * - FenixFlix: /configure (qualidades, audio, catalogos)
 * - Torrentio: base fixa definida pelo dono; so o idioma base muda por cliente
 * - FrostStream: entra por um proxy do site, com token por cliente
 *
 * Para adicionar um addon novo, crie uma entrada aqui com build() e fields.
 */

import { config } from './config.js';
import { frostToken, frostSecondaryLanguages } from './frost.js';

const fenixQualities = [
  { value: '4k', label: '4K' },
  { value: '1080p', label: '1080p' },
  { value: '720p', label: '720p' },
  { value: 'sd', label: '480p' },
  { value: 'cam', label: 'CAM/TS' }
];

const fenixAudio = [
  { value: 'dublado', label: 'Dublado' },
  { value: 'legendado', label: 'Legendado' }
];

const fenixCatalogs = [
  { value: 'populares_movie', label: 'Filmes populares' },
  { value: 'populares_series', label: 'Séries populares' },
  { value: 'recentes_movie', label: 'Filmes recentes' },
  { value: 'recentes_series', label: 'Séries recentes' },
  { value: 'episodios_novos', label: 'Novos episódios' }
];

const torrentioLanguages = [
  ['japanese', 'Japonês'],
  ['russian', 'Russo'],
  ['italian', 'Italiano'],
  ['portuguese', 'Português'],
  ['spanish', 'Espanhol'],
  ['latino', 'Latino'],
  ['korean', 'Coreano'],
  ['chinese', 'Chinês'],
  ['taiwanese', 'Taiwanês'],
  ['french', 'Francês'],
  ['german', 'Alemão'],
  ['dutch', 'Holandês'],
  ['hindi', 'Hindi'],
  ['telugu', 'Telugu'],
  ['tamil', 'Tamil'],
  ['polish', 'Polonês'],
  ['lithuanian', 'Lituano'],
  ['latvian', 'Letão'],
  ['estonian', 'Estônio'],
  ['czech', 'Tcheco'],
  ['slovakian', 'Eslovaco'],
  ['slovenian', 'Esloveno'],
  ['hungarian', 'Húngaro'],
  ['romanian', 'Romeno'],
  ['bulgarian', 'Búlgaro'],
  ['serbian', 'Sérvio'],
  ['croatian', 'Croata'],
  ['ukrainian', 'Ucraniano'],
  ['greek', 'Grego'],
  ['danish', 'Dinamarquês'],
  ['finnish', 'Finlandês'],
  ['swedish', 'Sueco'],
  ['norwegian', 'Norueguês'],
  ['turkish', 'Turco'],
  ['arabic', 'Árabe'],
  ['persian', 'Persa'],
  ['hebrew', 'Hebraico'],
  ['vietnamese', 'Vietnamita'],
  ['indonesian', 'Indonésio'],
  ['malay', 'Malaio'],
  ['thai', 'Tailandês']
].map(([value, label]) => ({ value, label }));

const torrentioLanguageOptions = [
  { value: 'portuguese', label: 'Português' },
  { value: 'english', label: 'Inglês' },
  ...torrentioLanguages.filter((item) => item.value !== 'portuguese')
];

const torrentioProviders = [
  ['yts', 'YTS'],
  ['eztv', 'EZTV'],
  ['rarbg', 'RARBG'],
  ['1337x', '1337x'],
  ['ext', 'EXT'],
  ['thepiratebay', 'ThePirateBay'],
  ['kickasstorrents', 'KickassTorrents'],
  ['torrentgalaxy', 'TorrentGalaxy'],
  ['uindex', 'UIndex'],
  ['knaben', 'Knaben'],
  ['magnetdl', 'MagnetDL'],
  ['horriblesubs', 'HorribleSubs'],
  ['nyaasi', 'NyaaSi'],
  ['animetosho', 'AnimeTosho'],
  ['tokyotosho', 'TokyoTosho'],
  ['anidex', 'AniDex'],
  ['nekobt', 'nekoBT'],
  ['rutor', 'Rutor'],
  ['rutracker', 'Rutracker'],
  ['comando', 'Comando'],
  ['bludv', 'BluDV'],
  ['micoleaodublado', 'MicoLeaoDublado'],
  ['torrent9', 'Torrent9'],
  ['ilcorsaronero', 'ilCorSaRoNeRo'],
  ['mejortorrent', 'MejorTorrent'],
  ['wolfmax4k', 'Wolfmax4k'],
  ['cinecalidad', 'Cinecalidad'],
  ['besttorrents', 'BestTorrents']
].map(([value, label]) => ({ value, label }));

const torrentioExclude = [
  ['brremux', 'BluRay REMUX'],
  ['hdrall', 'HDR / Dolby Vision'],
  ['dolbyvision', 'Dolby Vision'],
  ['dolbyvisionwithhdr', 'Dolby Vision + HDR'],
  ['threed', '3D'],
  ['nonthreed', 'Não 3D'],
  ['4k', '4K'],
  ['1080p', '1080p'],
  ['720p', '720p'],
  ['480p', '480p'],
  ['other', 'Outros (DVDRip/HDRip)'],
  ['scr', 'Screener'],
  ['cam', 'CAM'],
  ['unknown', 'Desconhecida']
].map(([value, label]) => ({ value, label }));

const torrentioSort = [
  { value: 'quality', label: 'Qualidade, depois seeders' },
  { value: 'qualitysize', label: 'Qualidade, depois tamanho' },
  { value: 'seeders', label: 'Mais seeders' },
  { value: 'size', label: 'Menor tamanho' }
];

const debridProviders = [
  ['realdebrid', 'RealDebrid'],
  ['premiumize', 'Premiumize'],
  ['alldebrid', 'AllDebrid'],
  ['debridlink', 'DebridLink'],
  ['easydebrid', 'EasyDebrid'],
  ['offcloud', 'Offcloud'],
  ['torbox', 'TorBox'],
  ['putio', 'Put.io'],
  ['highway', 'HighWay']
].map(([value, label]) => ({ value, label }));

const debridOptions = [
  { value: 'nodownloadlinks', label: 'Não mostrar links de download' },
  { value: 'nocatalog', label: 'Não mostrar catálogo do debrid' }
];

const streamingProviders = [
  { value: 'nfx', label: 'Netflix', image: '/assets/catalogs/netflix.webp' },
  { value: 'gop', label: 'Globoplay', image: '/assets/catalogs/globo.webp' },
  { value: 'dnp', label: 'Disney+', image: '/assets/catalogs/disney.webp' },
  { value: 'hbm', label: 'HBO Max', image: '/assets/catalogs/hbo.webp' },
  { value: 'amp', label: 'Prime Video', image: '/assets/catalogs/prime.webp' },
  { value: 'atp', label: 'Apple TV+', image: '/assets/catalogs/apple.webp' },
  { value: 'pmp', label: 'Paramount+', image: '/assets/catalogs/paramount.webp' },
  { value: 'nfk', label: 'Netflix Kids', image: '/assets/catalogs/netflixkids.webp' },
  { value: 'cru', label: 'Crunchyroll', image: '/assets/catalogs/crunchyroll.webp' },
  { value: 'clv', label: 'Clarovideo', image: '/assets/catalogs/claro.webp' },
  { value: 'mgl', label: 'MagellanTV', image: '/assets/catalogs/magellan.webp' },
  { value: 'cts', label: 'Curiosity Stream', image: '/assets/catalogs/curiositystream.webp' },
  { value: 'mbi', label: 'Mubi', image: '/assets/catalogs/mubi.webp' }
];

const streamingDefault = ['nfx', 'gop', 'dnp', 'hbm', 'amp', 'atp'];

function joinList(values) {
  return values.join(',');
}

function pickAllowed(values, allowed) {
  const set = new Set(allowed);
  return values.filter((value) => set.has(value));
}

const frostLanguages = frostSecondaryLanguages;

export const addonCatalog = {
  conteudo: {
    key: 'conteudo',
    title: 'Filmes, séries e lançamentos',
    tagline: 'Dublado e legendado, nas qualidades que você escolher.',
    accent: '#ff7a2f',
    fields: [
      {
        key: 'qualities',
        label: 'Qualidade de vídeo',
        hint: 'Aparecem só as resoluções marcadas.',
        type: 'multi',
        options: fenixQualities,
        default: ['4k', '1080p', '720p', 'sd'],
        min: 1,
        level: 'basic'
      },
      {
        key: 'audio',
        label: 'Áudio',
        hint: 'Pode marcar os dois.',
        type: 'multi',
        options: fenixAudio,
        default: ['dublado', 'legendado'],
        min: 1,
        level: 'basic'
      },
      {
        key: 'catalogs',
        label: 'Catálogos na tela inicial',
        hint: 'As fileiras que aparecem na tela inicial.',
        type: 'multi',
        options: fenixCatalogs,
        default: fenixCatalogs.map((item) => item.value),
        level: 'basic'
      },
      {
        key: 'fallback',
        label: 'Fonte reserva',
        hint: 'Se a fonte principal falhar, tenta outra automaticamente.',
        type: 'toggle',
        default: true,
        level: 'hidden'
      },
      {
        key: 'precise',
        label: 'Resolução exata',
        hint: 'Entrega só a qualidade marcada, sem substituta.',
        type: 'toggle',
        default: false,
        level: 'advanced'
      },
      {
        key: 'showSize',
        label: 'Mostrar tamanho do arquivo',
        hint: 'Exibe o tamanho ao lado de cada fonte.',
        type: 'toggle',
        default: false,
        level: 'advanced'
      }
    ],
    build(input) {
      const qualities = pickAllowed(input.qualities, fenixQualities.map((i) => i.value));
      const audio = pickAllowed(input.audio, fenixAudio.map((i) => i.value));
      const catalogs = pickAllowed(input.catalogs, fenixCatalogs.map((i) => i.value));

      const parts = [
        `qualities=${joinList(qualities.length ? qualities : ['1080p'])}`,
        `audio=${joinList(audio.length ? audio : ['dublado', 'legendado'])}`,
        `catalogs=${catalogs.length ? joinList(catalogs) : 'none'}`
      ];
      if (input.precise) parts.push('qualidade_certa=1');
      if (input.showSize) parts.push('show_size=1');
      parts.push(`fallback=${input.fallback ? 1 : 0}`);

      return `https://fenixflix.fenixhub.online/${parts.join('%7C')}/manifest.json`;
    }
  },

  catalogos: {
    key: 'catalogos',
    title: 'Catálogos de streaming',
    tagline: 'Netflix, Globo e outros serviços na sua tela inicial.',
    accent: '#e11d48',
    fields: [
      {
        key: 'providers',
        label: 'Serviços na tela inicial',
        hint: 'Marque os serviços que você quer ver nas fileiras da tela inicial.',
        type: 'multi',
        options: streamingProviders,
        default: streamingDefault,
        min: 1,
        level: 'basic'
      }
    ],
    build(input) {
      const providers = pickAllowed(
        input.providers,
        streamingProviders.map((item) => item.value)
      );
      const selected = providers.length ? providers : streamingDefault;

      // Formato do configurador do addon: providers:rpdbKey:pais:timestamp:top10Global:top10Pais:codigoPais
      const payload = [selected.join(','), '', 'BR', '1', '0', '0', ''].join(':');
      const encoded = Buffer.from(payload, 'utf8').toString('base64');
      return `https://7a82163c306e-stremio-netflix-catalog-addon.baby-beamup.club/${encodeURIComponent(encoded)}/manifest.json`;
    }
  },

  frost: {
    key: 'frost',
    title: 'TV ao vivo',
    tagline: 'Mais de 100 canais: Globo, Band, HBO, ESPN e mais. E fontes extras para filmes e séries.',
    accent: '#4f8bff',
    fields: [
      {
        key: 'idiomaPrincipal',
        label: 'Idioma principal',
        hint: 'Português entra sempre. As fontes de outros idiomas ficam de fora.',
        type: 'select',
        options: [{ value: 'pt', label: 'Português' }],
        default: 'pt',
        locked: true,
        level: 'basic'
      },
      {
        key: 'idiomaSecundario',
        label: 'Idioma secundário',
        hint: 'Quer ver também outro idioma? Escolha aqui. Só português é o padrão.',
        type: 'select',
        options: frostLanguages,
        default: 'none',
        level: 'basic'
      }
    ],
    build(input, context = {}) {
      const email = context.email || 'preview@primeflix.local';
      const secundario = frostLanguages.some((item) => item.value === input.idiomaSecundario)
        ? input.idiomaSecundario
        : 'none';
      return `${config.publicUrl}/addon/frost/${frostToken(email)}/pt-${secundario}/manifest.json`;
    }
  },

  adulto: {
    key: 'adulto',
    title: '+18',
    tagline: 'Conteúdo adulto opcional. Só instala se você escolher.',
    accent: '#ff4f8b',
    hidden: true,
    fields: [
      {
        key: 'enabled',
        label: 'Conteúdo +18',
        hint: 'Addon adulto separado, com fontes próprias.',
        type: 'toggle',
        default: false,
        level: 'basic'
      }
    ],
    build(_input, context = {}) {
      const email = context.email || 'preview@primeflix.local';
      return `${config.publicUrl}/addon/adult/${frostToken(email)}/manifest.json`;
    }
  },

  fontes: {
    key: 'fontes',
    title: 'Fontes extras',
    tagline: 'Mais opções de fontes para filmes e séries.',
    accent: '#8b7cff',
    hidden: true,
    fields: [
      {
        key: 'providers',
        label: 'Provedores',
        hint: 'Deixe todos marcados para a maior variedade de fontes.',
        type: 'multi',
        options: torrentioProviders,
        default: torrentioProviders.map((item) => item.value),
        min: 1,
        large: true,
        level: 'advanced'
      },
      {
        key: 'sort',
        label: 'Ordenar resultados',
        type: 'select',
        options: torrentioSort,
        default: 'quality',
        level: 'advanced'
      },
      {
        key: 'limit',
        label: 'Máximo de resultados',
        hint: 'Quantos resultados por qualidade.',
        type: 'number',
        default: '3',
        min: 1,
        max: 999,
        placeholder: 'ex: 3',
        level: 'basic'
      },
      {
        key: 'language',
        label: 'Idioma',
        hint: 'As fontes nesse idioma aparecem primeiro. O inglês sempre aparece.',
        type: 'select',
        options: torrentioLanguageOptions,
        default: 'portuguese',
        level: 'basic'
      },
      {
        key: 'exclude',
        label: 'Excluir resoluções',
        hint: 'Marque o que não quer ver.',
        type: 'multi',
        options: torrentioExclude,
        default: [
          'brremux',
          'hdrall',
          'dolbyvision',
          'dolbyvisionwithhdr',
          'threed',
          'other',
          'scr',
          'cam',
          'unknown'
        ],
        large: true,
        level: 'advanced'
      },
      {
        key: 'minSeeders',
        label: 'Mínimo de seeders',
        hint: 'Só aparece fonte com pelo menos essa quantidade. Vazio = sem filtro.',
        type: 'number',
        default: '',
        min: 0,
        max: 9999,
        placeholder: 'ex: 3',
        showWhen: { key: 'debrid', equals: ['none'] },
        level: 'hidden',
        locked: true
      },
      {
        key: 'sizeFilter',
        label: 'Tamanho máximo',
        hint: 'Ex: 5GB ou 800MB. Pode usar vírgula para filme e série.',
        type: 'text',
        default: '',
        placeholder: 'ex: 5GB, 800MB',
        maxLength: 40,
        level: 'hidden',
        locked: true
      },
      {
        key: 'debrid',
        label: 'Serviço Debrid',
        hint: 'Opcional. Acelera e evita travar em torrents grandes.',
        type: 'select',
        options: [{ value: 'none', label: 'Nenhum' }, ...debridProviders],
        default: 'none',
        level: 'hidden',
        locked: true
      },
      {
        key: 'debridKey',
        label: 'Chave Debrid',
        hint: 'Fica só na configuração do cliente.',
        type: 'text',
        default: '',
        placeholder: 'sua api key',
        secret: true,
        maxLength: 200,
        showWhen: { key: 'debrid', not: ['none', 'putio'] },
        level: 'hidden',
        locked: true
      },
      {
        key: 'putioClientId',
        label: 'Put.io Client ID',
        hint: 'O Client ID do aplicativo Put.io.',
        type: 'text',
        default: '',
        placeholder: 'client id',
        maxLength: 200,
        showWhen: { key: 'debrid', equals: ['putio'] },
        level: 'hidden',
        locked: true
      },
      {
        key: 'putioToken',
        label: 'Put.io Token',
        hint: 'Token da conta Put.io.',
        type: 'text',
        default: '',
        placeholder: 'token',
        secret: true,
        maxLength: 500,
        showWhen: { key: 'debrid', equals: ['putio'] },
        level: 'hidden',
        locked: true
      },
      {
        key: 'debridOptions',
        label: 'Opções Debrid',
        type: 'multi',
        options: debridOptions,
        default: [],
        showWhen: { key: 'debrid', not: ['none'] },
        level: 'hidden',
        locked: true
      }
    ],
    build(input) {
      const providers = pickAllowed(input.providers, torrentioProviders.map((i) => i.value));
      const allProviders = torrentioProviders.map((i) => i.value);
      const exclude = pickAllowed(input.exclude, torrentioExclude.map((i) => i.value));
      const language = torrentioLanguageOptions.some((item) => item.value === input.language)
        ? input.language
        : 'portuguese';
      const debrid = debridProviders.some((item) => item.value === input.debrid)
        ? input.debrid
        : 'none';
      const debridOptionsSelected = pickAllowed(
        input.debridOptions ?? [],
        debridOptions.map((i) => i.value)
      );

      const parts = [];
      if (providers.length && providers.length < allProviders.length) {
        parts.push(`providers=${joinList(providers)}`);
      }
      if (input.sort && input.sort !== 'quality') parts.push(`sort=${input.sort}`);
      if (language && language !== 'english') parts.push(`language=${language}`);
      if (exclude.length) parts.push(`qualityfilter=${joinList(exclude)}`);
      const limit = input.limit === '' || input.limit == null
        ? 3
        : Math.max(1, Number(input.limit) || 3);
      parts.push(`limit=${limit}`);
      if (debrid === 'none' && input.minSeeders !== '' && input.minSeeders != null) {
        parts.push(`minseeders=${Number(input.minSeeders)}`);
      }
      if (input.sizeFilter) parts.push(`sizefilter=${encodeURIComponent(input.sizeFilter)}`);
      if (debrid !== 'none' && debridOptionsSelected.length) {
        parts.push(`debridoptions=${joinList(debridOptionsSelected)}`);
      }

      let path = parts.join('|');
      if (debrid === 'putio') {
        const clientId = String(input.putioClientId ?? '').trim();
        const token = String(input.putioToken ?? '').trim();
        if (clientId && token) {
          path += `|putio=${encodeURIComponent(clientId)}@${encodeURIComponent(token)}`;
        }
      } else if (debrid !== 'none' && input.debridKey) {
        path += `|${debrid}=${encodeURIComponent(input.debridKey)}`;
      }

      return `https://torrentio.strem.fun/${path}/manifest.json`;
    }
  }
};

export const addonKeys = Object.keys(addonCatalog);

export function defaultConfigFor(key) {
  const addon = addonCatalog[key];
  if (!addon) return {};
  return Object.fromEntries(
    addon.fields.map((field) => [
      field.key,
      Array.isArray(field.default) ? [...field.default] : field.default
    ])
  );
}

export function defaultConfigsFor(keys) {
  return Object.fromEntries(keys.map((key) => [key, defaultConfigFor(key)]));
}

export function sanitizeConfig(key, raw) {
  const addon = addonCatalog[key];
  const input = raw && typeof raw === 'object' ? raw : {};
  const clean = {};

  for (const field of addon.fields) {
    const locked = field.locked === true || field.level === 'hidden';
    if (locked) {
      clean[field.key] = Array.isArray(field.default)
        ? [...field.default]
        : field.default;
      continue;
    }
    const value = input[field.key];

    if (field.type === 'multi') {
      const allowed = field.options.map((option) => option.value);
      const selected = Array.isArray(value)
        ? pickAllowed(value.filter((item) => typeof item === 'string'), allowed)
        : [...field.default];
      clean[field.key] =
        field.min && selected.length < field.min ? [...field.default] : selected;
      continue;
    }

    if (field.type === 'select') {
      const allowed = field.options.map((option) => option.value);
      clean[field.key] = allowed.includes(value) ? value : field.default;
      continue;
    }

    if (field.type === 'toggle') {
      clean[field.key] = typeof value === 'boolean' ? value : field.default;
      continue;
    }

    if (field.type === 'number') {
      if (value === '' || value == null) {
        clean[field.key] = '';
        continue;
      }
      const parsed = Number(value);
      const min = field.min ?? 0;
      const max = field.max ?? Number.MAX_SAFE_INTEGER;
      clean[field.key] = Number.isFinite(parsed) && parsed >= min
        ? Math.min(Math.floor(parsed), max)
        : field.default;
      continue;
    }

    if (field.type === 'text') {
      const textValue = typeof value === 'string' ? value.trim() : '';
      clean[field.key] = textValue.slice(0, field.maxLength ?? 200) || field.default;
      continue;
    }
  }

  return clean;
}

/** Limpa as escolhas de todos os addons antes de guardar no banco. */
export function sanitizeConfigs(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const clean = {};
  for (const key of addonKeys) {
    clean[key] = sanitizeConfig(key, input[key]);
  }
  return clean;
}

/** Monta a definicao interna de um grupo: rotulo generico e a URL final do manifest. */
export function buildAddon(key, rawConfig, context = {}) {
  const addon = addonCatalog[key];
  if (!addon) throw new Error(`grupo desconhecido: ${key}`);
  const config = sanitizeConfig(key, rawConfig);
  return {
    key,
    title: addon.title,
    tagline: addon.tagline,
    accent: addon.accent,
    manifestUrl: addon.build(config, context)
  };
}

/** Schema enviado para o navegador, sem nomes, sites ou URLs internas. */
export function publicAddonSchema(keys, options = {}) {
  const includeHidden = options.includeHidden === true;
  return keys.map((key) => {
    const addon = addonCatalog[key];
    const fields = includeHidden
      ? addon.fields
      : addon.fields.filter(
          (field) => field.level !== 'hidden' && field.locked !== true
        );
    const defaults = Object.fromEntries(
      fields.map((field) => [
        field.key,
        Array.isArray(field.default) ? [...field.default] : field.default
      ])
    );
    return {
      key,
      title: addon.title,
      tagline: addon.tagline,
      accent: addon.accent,
      hidden: addon.hidden === true,
      fields,
      defaults
    };
  });
}
