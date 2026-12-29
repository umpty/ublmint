import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const version = process.argv[2] ?? '3.1.0';
const address = `https://raw.githubusercontent.com/OpenPeppol/peppol-bis-invoice-3/${version}/structure/codelist/eas.xml`;
const response = await fetch(address);
if (!response.ok) {
  throw new Error(`${address}: ${response.status}`);
}
const xml = await response.text();
const codes = [...xml.matchAll(/<Id>(\w+)<\/Id>\s*<Name>([\s\S]*?)<\/Name>/g)].map(
  ([, code = '', name = '']) => ({
    code,
    name: name.replace(/\s+/g, ' ').replace(/^"|"$/g, '').trim(),
  }),
);
if (codes.length < 50) {
  throw new Error(`only ${codes.length} codes in ${address}`);
}
const target = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'eas.ts');
const rows = codes
  .map(({ code, name }) => `  { code: '${code}', name: ${JSON.stringify(name)} },`)
  .join('\n');
writeFileSync(
  target,
  `/** Electronic address schemes of Peppol BIS Billing ${version}. Made by official/eas.ts, never by hand. */\nexport const easVersion = '${version}';\n\nexport const eas: readonly { readonly code: string; readonly name: string }[] = [\n${rows}\n];\n`,
);
console.log(`${codes.length} schemes of Peppol BIS Billing ${version} written`);
