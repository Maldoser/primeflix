// Baixa as fontes do Google e guarda em public/assets/fonts para servir local.
import fs from 'node:fs';
import path from 'node:path';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

const url =
  'https://fonts.googleapis.com/css2?family=Sora:wght@600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap';

const outDir = path.resolve('public/assets/fonts');
fs.mkdirSync(outDir, { recursive: true });

const css = await fetch(url, { headers: { 'user-agent': UA } }).then((r) => r.text());

const blocks = css.split('@font-face').slice(1);
const faces = [];

for (const block of blocks) {
  const family = /font-family: '([^']+)'/.exec(block)?.[1];
  const weight = /font-weight: (\d+)/.exec(block)?.[1];
  const src = /src: url\((https:[^)]+\.woff2)\)/.exec(block)?.[1];
  const range = /unicode-range: ([^;]+);/.exec(block)?.[1] || '';

  if (!family || !weight || !src) continue;
  // só o subset latino (cobre o português)
  if (!range.includes('U+0000')) continue;

  const slug = `${family.replace(/\s+/g, '')}-${weight}.woff2`;
  const target = path.join(outDir, slug);
  const buffer = Buffer.from(await fetch(src).then((r) => r.arrayBuffer()));
  fs.writeFileSync(target, buffer);
  faces.push({ family, weight, slug, kb: Math.round(buffer.length / 1024) });
  console.log(`${slug} ${faces[faces.length - 1].kb} KB`);
}

fs.writeFileSync(
  path.join(outDir, 'faces.json'),
  JSON.stringify(faces, null, 2)
);
console.log(`prontas: ${faces.length}`);
