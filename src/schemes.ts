import { peppol, peppolVersion } from './peppol.ts';

export type Scheme = {
  readonly code: string;
  readonly label: string;
  readonly form: string;
  readonly pattern: RegExp;
  readonly registration: boolean;
  /** Marks that belong to the number and stay when it is tidied. */
  readonly keep: string;
  /** A number of this kind is never changed in case. */
  readonly exact: boolean;
  readonly source: string;
  readonly examples: readonly string[];
};

const list = `Peppol code lists v${peppolVersion}, participant identifier schemes`;
const vatPage = 'https://en.wikipedia.org/wiki/VAT_identification_number (read 2026-12-29)';

function listed(code: string): { pattern: RegExp; examples: readonly string[] } {
  const found = peppol.find((entry) => entry.code === code);
  if (found?.rule === undefined || found.state !== 'active') {
    throw new Error(`the list has no active form for ${code}`);
  }
  return { pattern: new RegExp(`^(?:${found.rule})$`), examples: found.examples };
}

type Own = {
  code: string;
  label: string;
  form: string;
  registration?: boolean;
  keep?: string;
  exact?: boolean;
};

/** A scheme whose form is the RegEx of the official list. */
function official(own: Own, extra: readonly string[] = []): Scheme {
  const found = listed(own.code);
  return {
    code: own.code,
    label: own.label,
    form: own.form,
    pattern: found.pattern,
    registration: own.registration ?? true,
    keep: own.keep ?? '',
    exact: own.exact ?? false,
    source: `${list}, RegEx of ${own.code}`,
    examples: [...found.examples.filter((example) => found.pattern.test(example)), ...extra],
  };
}

/** A scheme whose form is not in the list as a RegEx: the source says where it is from. */
function described(own: Own, pattern: RegExp, source: string, examples: readonly string[]): Scheme {
  return {
    code: own.code,
    label: own.label,
    form: own.form,
    pattern,
    registration: own.registration ?? false,
    keep: own.keep ?? '',
    exact: own.exact ?? false,
    source,
    examples,
  };
}

function vat(
  code: string,
  label: string,
  form: string,
  pattern: RegExp,
  quote: string,
  examples: readonly string[],
): Scheme {
  return described({ code, label, form }, pattern, `${vatPage}: ${quote}`, examples);
}

/** Schemes the page offers, each with the form its number has to take and where that form is from. */
export const schemes: readonly Scheme[] = [
  official({ code: '0088', label: 'GLN', form: '13 digits, the last one a check digit' }, [
    '4012345000009',
  ]),
  official({ code: '0060', label: 'DUNS', form: '9 digits' }),
  official({ code: '0106', label: 'KvK number', form: '8 digits' }),
  official({ code: '0190', label: 'OIN', form: '20 digits' }),
  described(
    { code: '9944', label: 'Dutch VAT number', form: 'NL, 9 digits, B, 2 digits' },
    /^NL\d{9}B\d{2}$/,
    'Peppol BIS Billing 3.1.0, rule PEPPOL-COMMON-R056-1: NL[0-9]{9}B[0-9]{2}',
    ['NL123456789B01', 'NL999999999B01'],
  ),
  official(
    { code: '0208', label: 'Belgian enterprise number', form: '10 digits, starts with 0 or 1' },
    ['0123456749'],
  ),
  described(
    { code: '9925', label: 'Belgian VAT number', form: 'BE, then 10 digits, starts with 0 or 1' },
    /^BE[01]\d{9}$/,
    'Peppol BIS Billing 3.1.0, rule PEPPOL-COMMON-R062: BE[01][0-9]{9}',
    ['BE0123456749'],
  ),
  vat('9930', 'German VAT number', 'DE, 9 digits', /^DE\d{9}$/, "'DE' + 9 digits", ['DE999999999']),
  official(
    {
      code: '0204',
      label: 'Leitweg-ID',
      form: 'numbers, then a dash, a part with letters, a dash and 2 digits',
      keep: '-',
    },
    ['04011000-1234512345-06', '991-01234-77'],
  ),
  official({ code: '0009', label: 'SIRET', form: '14 digits' }),
  official({ code: '0002', label: 'SIREN', form: '9 digits' }),
  described(
    {
      code: '0225',
      label: 'French electronic address',
      form: 'SIREN, 9 digits, then nothing or a mark and a suffix',
      registration: true,
      keep: '-_.',
      exact: true,
    },
    /^\d{9}(?:[_.-][A-Za-z0-9_.-]{1,120})?$/,
    `${list}, 0225: the list allows letters, digits and the marks _ - . up to 130; the first nine are the SIREN (asked for by the review of 2026-12-29, not from a French source)`,
    ['123456789', '123456789_COMPTA', '123456789_12345678900012'],
  ),
  vat(
    '9957',
    'French VAT number',
    'FR, 2 characters, 9 digits',
    /^FR[0-9A-Z]{2}\d{9}$/,
    "'FR' + 2 digits (as validation key ) + 9 digits (as SIREN), the first and/or the second value can also be a character",
    ['FR12784301772', 'FRXX999999999'],
  ),
  vat('9914', 'Austrian VAT number', 'ATU, 8 digits', /^ATU\d{8}$/, "'AT' + 'U' + 8 digits", [
    'ATU12345678',
  ]),
  official(
    { code: '9910', label: 'Hungarian VAT number', form: 'HU, 8 digits', registration: false },
    ['HU12345678'],
  ),
  vat(
    '9920',
    'Spanish tax number',
    'ES, a letter, digits and a letter',
    /^ES(?:[A-Z]\d{8}|[A-Z]\d{7}[A-Z]|\d{8}[A-Z])$/,
    "'ES'+letter+8 digits or 'ES'+letter+7 digits+letter",
    ['ESX9999999R', 'ES12345678Z'],
  ),
  vat('9926', 'Bulgarian VAT number', 'BG, 9 or 10 digits', /^BG\d{9,10}$/, 'BG 9–10 digits', [
    'BG999999999',
    'BG1234567890',
  ]),
  vat('9928', 'Cypriot VAT number', 'CY, 9 characters', /^CY[0-9A-Z]{9}$/, "'CY' + 9 characters", [
    'CY99999999L',
  ]),
  vat('9929', 'Czech VAT number', 'CZ, 8 to 10 digits', /^CZ\d{8,10}$/, "'CZ' + 8-10 digits", [
    'CZ12345678',
    'CZ1234567890',
  ]),
  vat('9931', 'Estonian VAT number', 'EE, 9 digits', /^EE\d{9}$/, 'EE 9 digits', ['EE123456789']),
  vat(
    '9932',
    'British VAT number',
    'GB, 9 or 12 digits',
    /^GB(?:\d{9}|\d{12})$/,
    'standard: 9 digits (block of 3, block of 4, block of 2 – e.g. GB999 9999 73) branch traders: 12 digits',
    ['GB999999973', 'GB999999973123'],
  ),
  vat(
    '9934',
    'Croatian VAT number',
    'HR, 11 digits',
    /^HR\d{11}$/,
    "'HR' + 11 digits, e.g. HR12345678901",
    ['HR12345678901'],
  ),
  vat(
    '9935',
    'Irish VAT number',
    'IE, 7 digits and 1 or 2 letters',
    /^IE(?:\d{7}[A-Z]{1,2}|\d[A-Z+*]\d{5}[A-Z])$/,
    "'IE' + 7 digits and one letter, e.g. IE1234567T / 'IE' + 7 digits and two letters, e.g. IE1234567FA",
    ['IE1234567T', 'IE1234567FA'],
  ),
  vat(
    '9937',
    'Lithuanian VAT number',
    'LT, 9 or 12 digits',
    /^LT(?:\d{9}|\d{12})$/,
    'LT 9 or 12 digits',
    ['LT123456789', 'LT123456789012'],
  ),
  described(
    { code: '9938', label: 'Luxembourg VAT number', form: 'LU, 8 digits' },
    /^LU\d{8}$/,
    'Peppol BIS Billing 3.1.0, rule PEPPOL-COMMON-R058: LU[0-9]{8} with the check of the last two digits',
    ['LU12345613'],
  ),
  vat('9939', 'Latvian VAT number', 'LV, 11 digits', /^LV\d{11}$/, 'LV 11 digits', [
    'LV12345678901',
  ]),
  vat('9943', 'Maltese VAT number', 'MT, 8 digits', /^MT\d{8}$/, 'MT 8 digits', ['MT12345678']),
  vat(
    '9945',
    'Polish VAT number',
    'PL, 10 digits',
    /^PL\d{10}$/,
    'PL 10 digits, the last one is a check digit',
    ['PL1234567890'],
  ),
  vat(
    '9946',
    'Portuguese VAT number',
    'PT, 9 digits',
    /^PT\d{9}$/,
    'PT 9 digits; the last digit is the check digit',
    ['PT123456789'],
  ),
  vat('9947', 'Romanian VAT number', 'RO, 2 to 10 digits', /^RO\d{2,10}$/, "'RO' + 2 - 10 digits", [
    'RO12',
    'RO1234567890',
  ]),
  vat(
    '9949',
    'Slovenian VAT number',
    'SI, 8 digits',
    /^SI\d{8}$/,
    "'SI'+8 digits, last one is a check digit",
    ['SI99999999'],
  ),
  official({
    code: '0191',
    label: 'Estonian company code',
    form: '8 digits, starts with 1, 7, 8 or 9',
  }),
  described(
    {
      code: '0216',
      label: 'Finnish OVT code',
      form: '0037, the 8 digits of the business ID, then up to 5 letters or digits',
      registration: true,
    },
    /^0037\d{8}[0-9A-Z]{0,5}$/,
    `${list}, 0216: structure 0037NNNNNNNNXXXXX, prefix 0037, the business ID without a hyphen, an optional suffix of up to five characters; capital letters and digits`,
    ['003704944842TST01', '003704944842'],
  ),
  official(
    {
      code: '0007',
      label: 'Swedish organisation number',
      form: '10 digits, the last one a check digit',
    },
    ['2120000787'],
  ),
  official({ code: '0184', label: 'Danish CVR number', form: '8 digits, the first not 0' }, [
    '12345678',
  ]),
  official(
    {
      code: '0192',
      label: 'Norwegian organisation number',
      form: '9 digits, the last one a check digit',
    },
    ['745707327'],
  ),
];

/** Which schemes belong to a country, the first one is the one an ordinary company uses. */
export const nationalSchemes: Readonly<Record<string, readonly string[]>> = {
  NL: ['0106', '9944', '0190'],
  BE: ['0208', '9925'],
  DE: ['9930', '0204'],
  FR: ['0225', '0009', '0002', '9957'],
  SE: ['0007'],
  DK: ['0184'],
  NO: ['0192'],
  AT: ['9914'],
  HU: ['9910'],
  ES: ['9920'],
  BG: ['9926'],
  CY: ['9928'],
  CZ: ['9929'],
  EE: ['0191', '9931'],
  GB: ['9932'],
  HR: ['9934'],
  IE: ['9935'],
  LT: ['9937'],
  LU: ['9938'],
  LV: ['9939'],
  MT: ['9943'],
  PL: ['9945'],
  PT: ['9946'],
  RO: ['9947'],
  SI: ['9949'],
  FI: ['0216'],
};

function prefixOf(scheme: Scheme): string {
  return /^[A-Z]+/.exec(scheme.form)?.[0] ?? '';
}

/** Which scheme a VAT number of a country belongs to, by the two letters in front of it. */
const byVatPrefix: Readonly<Record<string, string>> = Object.fromEntries(
  schemes
    .filter((entry) => entry.code.startsWith('99'))
    .map((entry) => [prefixOf(entry).slice(0, 2), entry.code]),
);

export function schemeOf(code: string): Scheme | undefined {
  return schemes.find((entry) => entry.code === code);
}

/** The schemes of a country first, then the rest. */
export function schemesFor(country: string): readonly Scheme[] {
  const own = (nationalSchemes[country] ?? []).flatMap((code) => schemeOf(code) ?? []);
  return [...own, ...schemes.filter((entry) => !own.includes(entry))];
}

/** Without spaces and slashes, and without the marks that a number does not have. Capitals unless the scheme is exact. */
function tidyNumber(text: string, keep: string, exact: boolean): string {
  const marks = new Set(keep);
  const kept = [...text.replace(/[\s/]/g, '')].filter(
    (char) => /[0-9A-Za-z]/.test(char) || marks.has(char),
  );
  const joined = kept.join('');
  return exact ? joined : joined.toUpperCase();
}

/** An address as a customer sends it, scheme and number with a colon between. */
export function splitPrefixed(text: string): { scheme: string; id: string } | undefined {
  const found = /^\s*(\d{4})\s*:\s*(.+)$/.exec(text);
  const code = found?.[1] ?? '';
  return found === null || schemeOf(code) === undefined
    ? undefined
    : { scheme: code, id: found[2] ?? '' };
}

/** An identifier of a scheme as people write it, in the form that the scheme wants. A VAT number is never made into another kind of address. */
export function tidyIdentifier(scheme: string, text: string): string {
  const known = schemeOf(scheme);
  const tidy = tidyNumber(
    text,
    known?.code === '9935' ? '+*' : (known?.keep ?? ''),
    known?.exact ?? false,
  );
  if (scheme === '0208') {
    return tidy.replace(/^BE/, '');
  }
  if (scheme === '0216') {
    const business = /^(\d{7})-(\d)$/.exec(text.trim());
    return business === null ? tidy : `0037${business[1]}${business[2]}`;
  }
  if (known?.code.startsWith('99') && /^\d/.test(tidy)) {
    return `${prefixOf(known)}${tidy}`;
  }
  return tidy;
}

/** A VAT number as people write it. A number without a country gets the country of the address. */
export function tidyVat(text: string, country: string): string {
  const tidy = tidyNumber(text, '+*', false);
  return /^\d/.test(tidy) && /^[A-Z]{2}$/.test(country) && country !== 'GR'
    ? `${country === 'AT' ? 'ATU' : country}${tidy}`
    : tidy;
}

/** The address that a VAT number is, under the scheme of its own country. */
export function addressFromVat(number: string): { scheme: string; id: string } | undefined {
  const code = byVatPrefix[number.slice(0, 2)];
  return code !== undefined && schemeOf(code)?.pattern.test(number) === true
    ? { scheme: code, id: number }
    : undefined;
}

/** The scheme whose form a VAT number of a country has to take, when the list or a public description gives one. */
export function vatFormOf(number: string): Scheme | undefined {
  const code = byVatPrefix[number.slice(0, 2)];
  return code === undefined ? undefined : schemeOf(code);
}

/** The country that a type of address belongs to, or nothing for a type that belongs to nobody (GLN, DUNS). */
export function countryOfScheme(code: string): string | undefined {
  return Object.entries(nationalSchemes).find(([, codes]) => codes.includes(code))?.[0];
}
