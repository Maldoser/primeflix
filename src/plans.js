/**
 * Planos da loja.
 * Os dois planos tem o mesmo acesso; muda so o ciclo de cobranca.
 * Troque nome, preco e o que cada um inclui aqui.
 * Os addons precisam existir em src/catalog.js.
 */

import { addonCatalog } from './catalog.js';

const fullFeatures = [
  'Filmes, séries, novelas e lançamentos dublados e legendados',
  '100 canais de TV ao vivo, inclusive Globo, Band, HBO e ESPN',
  'Catálogos da Netflix, Globo e outros serviços',
  'Você escolhe os catálogos: anime, +18, filmes antigos e mais',
  'Mais opções de fontes para filmes e séries',
  'Conta Prime Flix criada na hora',
  'Tudo configurado em 1 clique',
  'Vários aparelhos e pessoas na mesma conta',
  'Aviso de renovação dentro do app',
  'Funciona no celular, TV e PC'
];

export const plans = [
  {
    id: 'mensal',
    name: 'Mensal',
    tagline: 'Acesso completo, cobrado mês a mês. Cancele quando quiser.',
    priceCents: 1790,
    compareAtCents: null,
    highlight: false,
    periodMonths: 1,
    periodSuffix: '/mês',
    billingNote: 'Cobrança mensal. Cancele quando quiser.',
    addons: ['frost', 'conteudo', 'fontes', 'catalogos', 'adulto', 'adulto2'],
    features: fullFeatures
  },
  {
    id: 'anual',
    name: 'Anual',
    tagline: 'Doze meses de acesso completo. Renova a cada 12 meses.',
    priceCents: 14990,
    compareAtCents: 21480,
    highlight: true,
    periodMonths: 12,
    periodSuffix: '/ano',
    billingNote: 'R$ 149,90 por 12 meses. Renova a cada 12 meses. Equivale a R$ 12,49/mês.',
    addons: ['frost', 'conteudo', 'fontes', 'catalogos', 'adulto', 'adulto2'],
    features: fullFeatures
  }
];

/**
 * Planos que nao sao mais vendidos, mas continuam validos para quem ja assinou.
 * Mantem o painel e a renovacao funcionando sem rebaixar o acesso.
 */
const legacyPlans = [
  {
    id: 'trimestral',
    name: 'Trimestral (antigo)',
    tagline: 'Plano trimestral legado.',
    priceCents: 4490,
    compareAtCents: 5370,
    highlight: false,
    periodMonths: 3,
    periodSuffix: '/trimestre',
    billingNote: 'Plano antigo, mantido para assinaturas existentes.',
    addons: ['frost', 'conteudo', 'fontes', 'catalogos', 'adulto', 'adulto2'],
    features: fullFeatures
  }
];

export function findPlan(id) {
  return plans.find((plan) => plan.id === id) ?? null;
}

/**
 * Benefícios que aparecem na vitrine junto aos addons do plano.
 * Nao entram na instalacao: sao apenas a lista comercial exibida ao cliente.
 */
const extraBenefits = [
  { key: 'anime', title: 'Anime e adulto', accent: '#f472b6' }
];

function planIncluded(plan) {
  const included = plan.addons
    .filter((key) => addonCatalog[key] && key !== 'adulto' && key !== 'adulto2')
    .map((key) => ({
      key,
      title: addonCatalog[key].title,
      accent: addonCatalog[key].accent
    }));

  for (const extra of extraBenefits) {
    const anchor = included.findIndex((item) => item.key === 'conteudo');
    included.splice(anchor >= 0 ? anchor + 1 : included.length, 0, extra);
  }

  return included;
}

export function findLegacyPlan(id) {
  return legacyPlans.find((plan) => plan.id === id) ?? null;
}

export function publicPlans() {
  return plans.map((plan) => {
    const pricePerMonthCents = Math.round(plan.priceCents / plan.periodMonths);
    return {
      id: plan.id,
      name: plan.name,
      tagline: plan.tagline,
      priceCents: plan.priceCents,
      compareAtCents: plan.compareAtCents,
      price: formatMoney(plan.priceCents),
      compareAt: plan.compareAtCents ? formatMoney(plan.compareAtCents) : null,
      periodMonths: plan.periodMonths,
      periodSuffix: plan.periodSuffix,
      billingNote: plan.billingNote,
      pricePerMonth: formatMoney(pricePerMonthCents),
      savings: plan.compareAtCents
        ? formatMoney(plan.compareAtCents - plan.priceCents)
        : null,
      highlight: plan.highlight,
      included: planIncluded(plan),
      features: plan.features
    };
  });
}

/**
 * Preco em reais, no formato brasileiro (R$ 17,90).
 *
 * Nao usa Intl: o Node do servidor roda com ICU reduzido e o pt-BR cai para
 * en-US, entregando "R$17.90" para o cliente. Aqui o formato e literal.
 */
export function formatMoney(cents) {
  const valor = Math.round(Number(cents) || 0);
  const sinal = valor < 0 ? '-' : '';
  const total = Math.abs(valor);
  const reais = Math.floor(total / 100);
  const centavos = String(total % 100).padStart(2, '0');
  const inteiro = String(reais).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sinal}R$ ${inteiro},${centavos}`;
}
