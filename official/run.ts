import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from '../src/checks.ts';
import { countries, currencies, units } from '../src/codes.ts';
import { blankForm, type Form } from '../src/model.ts';
import { schemes } from '../src/schemes.ts';
import { toXml } from '../src/xml.ts';
import { fixtures } from '../test/support/fixtures.ts';
import { sampleForms, sampleWild } from '../test/support/generate.ts';

const here = dirname(fileURLToPath(import.meta.url));
const files = ['Dockerfile', 'pom.xml', 'validate.sh', 'oracle.py', 'lists.pl'];
const hash = createHash('sha256');
for (const name of files) {
  hash.update(readFileSync(join(here, name)));
}
const image = `ublmint-official:${hash.digest('hex').slice(0, 12)}`;
const [count = '300', seed = '1'] = process.argv.slice(2);

function docker(args: string[], input?: string, allowFailure = false): string {
  const result = spawnSync('docker', args, {
    encoding: 'utf8',
    input,
    maxBuffer: 1 << 28,
    timeout: 900_000,
  });
  if (result.status !== 0 && !allowFailure) {
    throw new Error(`docker ${args.join(' ')} failed: ${result.stderr}`);
  }
  return result.stdout;
}

function ensureImage(): void {
  const found = spawnSync('docker', ['image', 'inspect', image], { encoding: 'utf8' });
  if (found.status !== 0) {
    execFileSync(
      'docker',
      ['build', '--memory', '2g', '--cpu-quota', '100000', '-q', '-t', image, here],
      { stdio: 'inherit' },
    );
  }
}

function ready(form: Form): string {
  const outcome = check(form);
  if (outcome.status !== 'ready') {
    throw new Error(`fixture is not ready: ${JSON.stringify(outcome)}`);
  }
  return toXml(outcome.form);
}

const work = mkdtempSync(join(tmpdir(), 'umpty-ublmint-'));
try {
  const forms = [
    ...fixtures(),
    ...(await sampleForms(Number(count), Number(seed))),
    ...(await sampleWild(Number(count), Number(seed) + 1000)),
  ];
  let made = 0;
  const refused = new Map<string, number>();
  forms.forEach((form, index) => {
    const outcome = check(form);
    if (outcome.status === 'ready') {
      made += 1;
      writeFileSync(join(work, `f${index}.xml`), toXml(outcome.form));
      writeFileSync(join(work, `f${index}.json`), JSON.stringify(outcome.form));
    } else if (outcome.status === 'fix') {
      for (const issue of outcome.issues) {
        refused.set(issue.rule, (refused.get(issue.rule) ?? 0) + 1);
      }
    }
  });
  const base = fixtures()[0];
  if (base === undefined) {
    throw new Error('no fixtures');
  }
  const good = ready(base);
  const canaries: Record<string, { xml: string; fails: string[] }> = {
    'c-tax-off': {
      xml: good.replace(
        /(<cbc:TaxAmount currencyID="EUR">)(\d+)\.(\d\d)/,
        (_all, open: string, whole: string, cents: string) =>
          `${open}${whole}.${String((Number(cents) + 1) % 100).padStart(2, '0')}`,
      ),
      fails: ['cen'],
    },
    'c-no-reference': {
      xml: good.replace(/<cbc:BuyerReference>.*<\/cbc:BuyerReference>\n\s*/, ''),
      fails: ['peppol-3.0.22', 'peppol-3.1.0'],
    },
    'c-order': {
      xml: good.replace(
        /(<cbc:IssueDate>.*<\/cbc:IssueDate>)(\s*)(<cbc:DueDate>.*<\/cbc:DueDate>)/,
        '$3$2$1',
      ),
      fails: ['xsd'],
    },
    'c-scheme': {
      xml: good.replace(/schemeID="\d+"/, 'schemeID="9999"'),
      fails: ['peppol-3.0.22', 'peppol-3.1.0'],
    },
  };
  for (const [name, canary] of Object.entries(canaries)) {
    if (canary.xml === good) {
      throw new Error(`canary ${name} changed nothing`);
    }
    writeFileSync(join(work, `${name}.xml`), canary.xml);
  }
  const exempt = fixtures()[2];
  if (exempt === undefined) {
    throw new Error('no exempt fixture');
  }
  const oracleBad = ready(exempt).replaceAll('960.00', '960.01');
  writeFileSync(join(work, 'f90001.xml'), oracleBad);
  writeFileSync(join(work, 'f90001.json'), JSON.stringify(exempt));

  ensureImage();
  const lists = new Map(
    docker([
      'run',
      '--rm',
      '--cpus',
      '1',
      '--memory',
      '512m',
      '--pids-limit',
      '64',
      '--entrypoint',
      'perl',
      image,
      '/usr/local/bin/lists.pl',
    ])
      .split('\n')
      .filter(Boolean)
      .map((row) => {
        const [name = '', codes = ''] = row.split('\t');
        return [name, new Set(codes.split(' ').filter(Boolean))] as const;
      }),
  );
  const offered: [string, string[]][] = [
    ['currency', [...currencies]],
    ['country', countries.map((entry) => entry.code)],
    ['unit', units.map((entry) => entry.code)],
    ['registration', schemes.filter((entry) => entry.registration).map((entry) => entry.code)],
    ['address-3.0.22', schemes.map((entry) => entry.code)],
    ['address-3.1.0', schemes.map((entry) => entry.code)],
  ];
  const problemsEarly: string[] = [];
  for (const [name, codes] of offered) {
    const known = lists.get(name);
    if (known === undefined || known.size < 10) {
      problemsEarly.push(`the official list ${name} could not be read`);
    } else {
      problemsEarly.push(
        ...codes
          .filter((code) => !known.has(code))
          .map((code) => `${code} is offered but is not in the official list ${name}`),
      );
    }
  }
  const id = docker([
    'create',
    '--cpus',
    '1',
    '--memory',
    '2g',
    '--pids-limit',
    '256',
    image,
    '/in',
  ]).trim();
  let output = '';
  try {
    docker(['cp', `${work}/.`, `${id}:/in`]);
    output = docker(['start', '-a', id], undefined, true);
  } finally {
    docker(['rm', '-f', id]);
  }
  const rows = output
    .split('\n')
    .filter(Boolean)
    .map((row): [string, string, string, string] => {
      const [name = '', layer = '', status = '', detail = ''] = row.split('\t');
      return [name, layer, status, detail];
    });
  const layers = ['xsd', 'cen', 'peppol-3.0.22', 'peppol-3.1.0', 'oracle'];
  const problems: string[] = [...problemsEarly];
  const summary = new Map<string, number>();
  const examples = new Map<string, string>();
  for (const [name, layer, status, detail] of rows) {
    const canaryName = name.replace(/\.xml$/, '');
    const canary = canaries[canaryName];
    if (name === 'f90001.xml' || name === 'f90001') {
      if (layer === 'oracle' && status === 'pass') {
        problems.push('the oracle accepted a line that is a cent off');
      }
      if (layer !== 'oracle' && status !== 'pass') {
        problems.push(`${name} ${layer} ${status} ${detail}`);
      }
    } else if (canary !== undefined) {
      const expected = canary.fails.includes(layer);
      if (expected && status === 'pass') {
        problems.push(`canary ${canaryName} was not caught by ${layer}`);
      }
    } else if (status !== 'pass') {
      for (const id of new Set(detail.split(' ').filter(Boolean))) {
        const key = `${layer} ${status} ${id}`;
        summary.set(key, (summary.get(key) ?? 0) + 1);
        examples.set(key, name);
      }
      problems.push(`${name} ${layer} ${status}`);
    }
  }
  for (const layer of layers) {
    const seen = rows.filter(
      ([name, l]) => l === layer && /^f\d+/.test(name) && !name.startsWith('f90001'),
    ).length;
    if (seen !== made) {
      problems.push(`layer ${layer} reported ${seen} of ${made} files`);
    }
  }
  console.log(
    `forms ${forms.length}, made ${made}, refused ${forms.length - made}; refusals ${[...refused.entries()].map(([rule, n]) => `${rule}:${n}`).join(' ')}`,
  );
  if (problems.length > 0) {
    console.log(
      [...summary.entries()]
        .map(([key, n]) => `${key}: ${n} (e.g. ${examples.get(key)})`)
        .join('\n'),
    );
    console.log(problems.slice(0, 20).join('\n'));
    process.exitCode = 1;
  } else {
    console.log(
      `all ${made} invoices pass ${layers.join(', ')}; ${Object.keys(canaries).length} canaries caught; the cent-off canary caught by the oracle`,
    );
  }
  mkdirSync(join(work, 'keep'), { recursive: true });
  void readFileSync;
} finally {
  rmSync(work, { recursive: true, force: true });
}
void blankForm;
