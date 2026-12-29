export type Scheme = {
  readonly code: string;
  readonly label: string;
  readonly form: string;
  readonly pattern: RegExp;
  readonly registration: boolean;
  readonly keep?: string;
};

function vat(code: string, label: string, form: string, pattern: RegExp): Scheme {
  return { code, label, form, pattern, registration: false };
}

/** Schemes the page offers, each with the form its number has to take. The codes are checked against the official list in the tests. */
export const schemes: readonly Scheme[] = [
  {
    code: '0088',
    label: 'GLN',
    form: '13 digits, the last one a check digit',
    pattern: /^\d{13}$/,
    registration: true,
  },
  { code: '0060', label: 'DUNS', form: '9 digits', pattern: /^\d{9}$/, registration: true },
  { code: '0106', label: 'KvK number', form: '8 digits', pattern: /^\d{8}$/, registration: true },
  { code: '0190', label: 'OIN', form: '20 digits', pattern: /^\d{20}$/, registration: true },
  vat('9944', 'Dutch VAT number', 'NL, 9 digits, B, 2 digits', /^NL\d{9}B\d{2}$/),
  {
    code: '0208',
    label: 'Belgian enterprise number',
    form: '10 digits, starts with 0 or 1',
    pattern: /^[01]\d{9}$/,
    registration: true,
  },
  vat('9925', 'Belgian VAT number', 'BE, then 10 digits, starts with 0 or 1', /^BE[01]\d{9}$/),
  vat('9930', 'German VAT number', 'DE, 9 digits', /^DE\d{9}$/),
  {
    code: '0204',
    label: 'Leitweg-ID',
    form: 'digits and letters with dashes, as the government gave it',
    pattern: /^[0-9A-Z]{2,12}(-[0-9A-Z]{1,30}){0,2}$/,
    registration: true,
    keep: '-',
  },
  { code: '0009', label: 'SIRET', form: '14 digits', pattern: /^\d{14}$/, registration: true },
  { code: '0002', label: 'SIREN', form: '9 digits', pattern: /^\d{9}$/, registration: true },
  {
    code: '0225',
    label: 'French electronic address',
    form: 'letters, digits and dashes',
    pattern: /^[0-9A-Z][0-9A-Z-]{2,60}$/,
    registration: true,
    keep: '-',
  },
  vat('9957', 'French VAT number', 'FR, 2 characters, 9 digits', /^FR[0-9A-Z]{2}\d{9}$/),
  vat('9914', 'Austrian VAT number', 'ATU, 8 digits', /^ATU\d{8}$/),
  vat('9910', 'Hungarian VAT number', 'HU, 8 digits', /^HU\d{8}$/),
  vat('9920', 'Spanish tax number', 'ES, 9 characters', /^ES[0-9A-Z]{9}$/),
  vat('9926', 'Bulgarian VAT number', 'BG, 9 or 10 digits', /^BG\d{9,10}$/),
  vat('9928', 'Cypriot VAT number', 'CY, 8 digits, a letter', /^CY\d{8}[A-Z]$/),
  vat('9929', 'Czech VAT number', 'CZ, 8 to 10 digits', /^CZ\d{8,10}$/),
  vat('9931', 'Estonian VAT number', 'EE, 9 digits', /^EE\d{9}$/),
  vat('9932', 'British VAT number', 'GB, 9 or 12 digits', /^GB(\d{9}|\d{12})$/),
  vat('9934', 'Croatian VAT number', 'HR, 11 digits', /^HR\d{11}$/),
  vat('9935', 'Irish VAT number', 'IE, 8 or 9 characters', /^IE[0-9A-Z+*]{8,9}$/),
  vat('9937', 'Lithuanian VAT number', 'LT, 9 or 12 digits', /^LT(\d{9}|\d{12})$/),
  vat('9938', 'Luxembourg VAT number', 'LU, 8 digits', /^LU\d{8}$/),
  vat('9939', 'Latvian VAT number', 'LV, 11 digits', /^LV\d{11}$/),
  vat('9943', 'Maltese VAT number', 'MT, 8 digits', /^MT\d{8}$/),
  vat('9945', 'Polish VAT number', 'PL, 10 digits', /^PL\d{10}$/),
  vat('9946', 'Portuguese VAT number', 'PT, 9 digits', /^PT\d{9}$/),
  vat('9947', 'Romanian VAT number', 'RO, 2 to 10 digits', /^RO\d{2,10}$/),
  vat('9949', 'Slovenian VAT number', 'SI, 8 digits', /^SI\d{8}$/),
  {
    code: '0191',
    label: 'Estonian company code',
    form: '8 digits',
    pattern: /^\d{8}$/,
    registration: true,
  },
  {
    code: '0216',
    label: 'Finnish OVT code',
    form: '8 to 20 digits and letters',
    pattern: /^[0-9A-Z]{8,20}$/,
    registration: true,
  },
];

/** Which schemes belong to a country, the first one is the usual one. */
export const nationalSchemes: Readonly<Record<string, readonly string[]>> = {
  NL: ['0106', '9944', '0190'],
  BE: ['0208', '9925'],
  DE: ['0204', '9930'],
  FR: ['0225', '0009', '0002', '9957'],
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

/** Capitals, and no spaces, dots, slashes or dashes. A scheme can keep its dashes. */
function tidyNumber(text: string, dashes: boolean): string {
  return text.toUpperCase().replace(dashes ? /[\s./]/g : /[\s./-]/g, '');
}

/** An address as a customer sends it, scheme and number with a colon between. */
export function splitPrefixed(text: string): { scheme: string; id: string } | undefined {
  const found = /^\s*(\d{4})\s*:\s*(.+)$/.exec(text);
  const code = found?.[1] ?? '';
  return found === null || schemeOf(code) === undefined
    ? undefined
    : { scheme: code, id: found[2] ?? '' };
}

/** An identifier of a scheme as people write it, in the form that the scheme wants. */
export function tidyIdentifier(scheme: string, text: string): string {
  const known = schemeOf(scheme);
  const tidy = tidyNumber(text, known?.keep === '-');
  if (scheme === '0208') {
    return tidy.replace(/^BE/, '');
  }
  if (known?.code.startsWith('99') && /^\d/.test(tidy)) {
    return `${prefixOf(known)}${tidy}`;
  }
  return tidy;
}

/** A VAT number as people write it. A number without a country gets the country of the address. */
export function tidyVat(text: string, country: string): string {
  const tidy = tidyNumber(text, false);
  return /^\d/.test(tidy) && /^[A-Z]{2}$/.test(country) && country !== 'GR'
    ? `${country === 'AT' ? 'ATU' : country}${tidy}`
    : tidy;
}

/** The address that a VAT number is, when its country has a scheme for it. */
export function addressFromVat(number: string): { scheme: string; id: string } | undefined {
  const code = byVatPrefix[number.slice(0, 2)];
  return code !== undefined && schemeOf(code)?.pattern.test(number) === true
    ? { scheme: code, id: number }
    : undefined;
}
