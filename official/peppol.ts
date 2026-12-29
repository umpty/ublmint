import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const version = process.argv[2] ?? '9.8';
const address = `https://docs.peppol.eu/edelivery/codelists/v${version}/Peppol%20Code%20Lists%20-%20Participant%20identifier%20schemes%20v${version}.json`;
const response = await fetch(address);
if (!response.ok) {
  throw new Error(`${address}: ${response.status}`);
}
const data: unknown = await response.json();
if (
  typeof data !== 'object' ||
  data === null ||
  !('values' in data) ||
  !Array.isArray(data.values)
) {
  throw new Error('the list has no values');
}

type Row = {
  code: string;
  country: string;
  state: string;
  rule: string | undefined;
  examples: string[];
};

const rows: Row[] = data.values.map((entry: Record<string, unknown>): Row => {
  const text = (key: string): string => (typeof entry[key] === 'string' ? entry[key] : '');
  const rule = /RegEx:\s*(?:RegEx:\s*)?(\S+)/.exec(text('validation-rules'))?.[1];
  const examples = text('examples')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  return { code: text('iso6523'), country: text('country'), state: text('state'), rule, examples };
});
if (rows.length < 50) {
  throw new Error(`only ${rows.length} schemes in ${address}`);
}
const body = rows
  .map(
    (row) =>
      `  { code: '${row.code}', country: '${row.country}', state: '${row.state}', rule: ${row.rule === undefined ? 'undefined' : JSON.stringify(row.rule)}, examples: ${JSON.stringify(row.examples)} },`,
  )
  .join('\n');
const target = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'peppol.ts');
writeFileSync(
  target,
  `/** Participant identifier schemes of the Peppol code lists v${version}: the form (RegEx) and the examples as the list gives them. Made by official/peppol.ts, never by hand. */\nexport const peppolSource = '${address}';\nexport const peppolVersion = '${version}';\n\nexport type Listed = {\n  readonly code: string;\n  readonly country: string;\n  readonly state: string;\n  readonly rule: string | undefined;\n  readonly examples: readonly string[];\n};\n\nexport const peppol: readonly Listed[] = [\n${body}\n];\n`,
);
console.log(`${rows.length} schemes of the Peppol code lists v${version} written`);
