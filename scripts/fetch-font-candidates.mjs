// Baixa fontes candidatas para o titulo, para comparar lado a lado.
import fs from 'node:fs';
import path from 'node:path';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

const families = [
  'Outfit:wght@700;800',
  'Manrope:wght@700;800',
  'Space+Grotesk:wght@700',
  'Archivo:wght@700;800',
  'Instrument+Sans:wght@700',
  'Anton'
];

const outDir = path.resolve('public/assets/fonts');
fs.mkdirSync(outDir, { recursive: true });

const url = `https://fonts.googleapis.com/css2?${families
  .map((f) => `family=${f}`)
  .join('&')}&display=swap`;

const css = await fetch(url, { headers: { 'user-agent': UA } }).then((r) => r.text());

const result = [];
const seen = new Set();

for (const block of css.split('@font-face').slice(1)) {
  const family = /font-family: '([^']+)'/.exec(block)?.[1];
  const weight = /font-weight: (\d+)/.exec(block)?.[1];
  const src = /src: url\((https:[^)]+\.woff2)\)/.exec(block)?.[1];
  const range = /unicode-range: ([^;]+);/.exec(block)?.[1] || '';
  if (!family || !weight || !src) continue;
  if (!range.includes('U+0000')) continue;

  const slug = `${family.replace(/\s+/g, '')}-${weight}.woff2`;
  if (seen.has(slug)) continue;
  seen.add(slug);

  fs.writeFileSync(path.join(outDir, slug), Buffer.from(await fetch(src).then((r) => r.arrayBuffer())));
  result.push({ family, weight, slug });
  console.log(`${slug} ok`);
}

fs.writeFileSync(path.join(outDir, 'candidatas.json'), JSON.stringify(result, null, 2));
console.log(`total ${result.length}`);
