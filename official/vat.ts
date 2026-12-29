import { schemes } from '../src/schemes.ts';

const page = 'https://en.wikipedia.org/wiki/VAT_identification_number';
const response = await fetch(page);
if (!response.ok) {
  throw new Error(`${page}: ${response.status}`);
}
const html = await response.text();
const text = html
  .replace(/<[^>]+>/g, ' ')
  .replace(/&#160;|&nbsp;/g, ' ')
  .replace(/&#39;|&apos;/g, "'")
  .replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ');
const missing: string[] = [];
let checked = 0;
for (const scheme of schemes) {
  const at = scheme.source.indexOf('): ');
  if (!scheme.source.startsWith(page) || at < 0) {
    continue;
  }
  for (const quote of scheme.source.slice(at + 3).split(' / ')) {
    checked += 1;
    if (!text.includes(quote.replace(/\s+/g, ' '))) {
      missing.push(`${scheme.code}: ${quote}`);
    }
  }
}
console.log(`${checked} quotes looked for on ${page}`);
if (missing.length > 0) {
  console.log(`not found:\n${missing.join('\n')}`);
  process.exitCode = 1;
}
