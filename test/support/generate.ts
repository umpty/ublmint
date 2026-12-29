import * as fc from 'fast-check';
import { validFinnish, validLuhn, validMod11 } from '../../src/checks.ts';
import { categories, countries, currencies, units } from '../../src/codes.ts';
import { blankParty, type Form, type LineForm, type PartyForm } from '../../src/model.ts';
import { nationalSchemes, schemeOf, schemes } from '../../src/schemes.ts';

const names = [
  'Fennel Works',
  'Harbor Test',
  'Quill and Lantern',
  'Nimbus Pottery',
  'Rowan Bakery',
  'Tidewater Print',
  'Ostrich Egg Studio',
  'Pebble Logistics',
];
const suffixes = ['BV', 'GmbH', 'SA', 'Ltd', 'SARL', 'NV', 'AG', 'Oy'];
const streets = [
  'Kade 4',
  'Hafenweg 9',
  'Rue du Test 12',
  'Mill Lane 3',
  'Plein 1',
  'Gartenstrasse 77',
];
const cities = ['Utrecht', 'Hamburg', 'Lyon', 'Leeds', 'Ghent', 'Graz', 'Porto'];
const reasons = [
  'Exempt under article 15',
  'Reverse charge',
  'Not subject to VAT',
  'Small business scheme',
];

const digits = (length: number): fc.Arbitrary<string> =>
  fc
    .array(fc.integer({ min: 0, max: 9 }), { minLength: length, maxLength: length })
    .map((list) => list.join(''));

function belgian(): fc.Arbitrary<string> {
  return fc.tuple(fc.constantFrom('0', '1'), digits(7)).map(([first, rest]) => {
    const base = `${first}${rest}`;
    return `${base}${String(97 - (Number(base) % 97)).padStart(2, '0')}`;
  });
}

function glnFrom(base: string): string {
  const list = [...base].map(Number).reverse();
  const sum = list.reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0);
  return `${base}${(10 - (sum % 10)) % 10}`;
}

function identifier(scheme: string): fc.Arbitrary<string> {
  switch (scheme) {
    case '0088':
      return digits(12).map(glnFrom);
    case '0106':
      return digits(8);
    case '0190':
      return digits(20);
    case '0208':
      return belgian();
    case '9925':
      return belgian().map((value) => `BE${value}`);
    case '9944':
      return fc.tuple(digits(9), digits(2)).map(([a, b]) => `NL${a}B${b}`);
    case '9930':
      return digits(9).map((value) => `DE${value}`);
    case '9957':
      return fc.tuple(digits(2), digits(9)).map(([a, b]) => `FR${a}${b}`);
    case '0007':
    case '0002': {
      const length = scheme === '0007' ? 9 : 8;
      return digits(length).chain((base) =>
        fc.constantFrom(
          ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
            .filter((check) => validLuhn(`${base}${check}`))
            .map((check) => `${base}${check}`),
        ),
      );
    }
    case '0216':
      return digits(7)
        .filter((base) =>
          [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].some((check) => validFinnish(`${base}${check}`)),
        )
        .map(
          (base) =>
            `0037${base}${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].find((check) => validFinnish(`${base}${check}`))}`,
        );
    case '0192':
      return digits(8)
        .filter((base) =>
          [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].some((check) => validMod11(`${base}${check}`)),
        )
        .map(
          (base) =>
            `${base}${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].find((check) => validMod11(`${base}${check}`))}`,
        );
    case '9938':
      return fc
        .integer({ min: 0, max: 999999 })
        .map(
          (value) => `LU${String(value).padStart(6, '0')}${String(value % 89).padStart(2, '0')}`,
        );
    default: {
      const pattern = schemeOf(scheme)?.pattern;
      return pattern === undefined ? digits(9) : fc.stringMatching(pattern);
    }
  }
}

function vatFor(country: string): fc.Arbitrary<string> {
  const code = nationalSchemes[country]?.find((entry) => entry.startsWith('99'));
  return code === undefined ? digits(9).map((value) => `${country}${value}`) : identifier(code);
}

const countryCodes = countries.map((country) => country.code);

function partyArb(forcedVat: 'yes' | 'no' | 'either'): fc.Arbitrary<PartyForm> {
  return fc
    .record({
      name: fc
        .tuple(fc.constantFrom(...names), fc.constantFrom(...suffixes))
        .map(([a, b]) => `${a} ${b}`),
      scheme: fc.constantFrom(...schemes.map((entry) => entry.code)),
      country: fc.constantFrom(...countryCodes),
      street: fc.constantFrom(...streets),
      city: fc.constantFrom(...cities),
      postcode: fc.constantFrom('3511 AA', '20457', '1000', 'SW1A 1AA', '69002'),
      vatPrefixOther: fc.boolean(),
      otherCountry: fc.constantFrom(...countryCodes),
      withVat: fc.boolean(),
      withLegal: fc.boolean(),
      legalScheme: fc.constantFrom(
        ...schemes.filter((entry) => entry.registration).map((entry) => entry.code),
      ),
      contact: fc.option(fc.constantFrom('Sam Rowan', 'Alex Pine'), { nil: '' }),
      phone: fc.option(fc.constantFrom('+31 20 555 0100', '0123 456 789'), { nil: '' }),
      email: fc.option(fc.constantFrom('billing@example.test', 'ap@example.test'), { nil: '' }),
    })
    .chain((base) => {
      const vatCountry =
        base.vatPrefixOther && base.otherCountry !== 'GR' ? base.otherCountry : base.country;
      const useVat = forcedVat === 'yes' || (forcedVat === 'either' && base.withVat);
      return fc
        .tuple(
          identifier(base.scheme),
          vatFor(vatCountry === 'GR' ? 'EL' : vatCountry),
          identifier(base.legalScheme),
        )
        .map(([endpoint, vat, legal]): PartyForm => {
          const dutch = base.country === 'NL';
          const legalScheme = dutch ? '0106' : base.legalScheme;
          return {
            ...blankParty(),
            name: base.name,
            scheme: base.scheme,
            endpoint,
            street: base.street,
            city: base.city,
            postcode: base.postcode,
            country: base.country,
            vat: useVat ? vat : '',
            legalScheme: base.withLegal || dutch ? legalScheme : '',
            legalId:
              base.withLegal || dutch ? (dutch ? legal.slice(0, 8).padEnd(8, '1') : legal) : '',
            contact: base.contact ?? '',
            phone: base.phone ?? '',
            email: base.email ?? '',
          };
        });
    });
}

const rates = ['6', '9', '21', '19', '7.7', '5.5', '0.5', '25', '12.34'];

function lineArb(category: 'S' | 'Z' | 'E' | 'AE' | 'O'): fc.Arbitrary<LineForm> {
  return fc
    .record({
      name: fc.constantFrom('Consulting', 'Pottery bowl', 'Print run', 'Delivery', 'Repair, small'),
      quantity: fc
        .tuple(fc.integer({ min: 1, max: 99999 }), fc.integer({ min: 0, max: 4 }))
        .map(([n, s]) => (s === 0 ? String(n) : (n / 10 ** s).toFixed(s === 3 ? 4 : s))),
      unit: fc.constantFrom(...units.map((unit) => unit.code)),
      price: fc
        .tuple(fc.integer({ min: 0, max: 99999999 }), fc.integer({ min: 0, max: 4 }))
        .map(([n, s]) => (s === 0 ? String(n) : (n / 10 ** s).toFixed(s === 3 ? 4 : s))),
      discountKind: fc.constantFrom<LineForm['discountKind'][]>(
        'none',
        'none',
        'percent',
        'amount',
      ),
      percentValue: fc.tuple(fc.integer({ min: 0, max: 10000 })).map(([n]) => (n / 100).toFixed(2)),
      amountValue: fc.integer({ min: 0, max: 500 }).map((n) => (n / 100).toFixed(2)),
      rate: fc.constantFrom(...rates),
    })
    .map(
      (base): LineForm => ({
        name: base.name,
        quantity: base.quantity,
        unit: base.unit,
        price: base.price,
        discountKind: base.discountKind,
        discount:
          base.discountKind === 'percent'
            ? base.percentValue
            : base.discountKind === 'amount'
              ? base.amountValue
              : '',
        category,
        rate: category === 'S' ? base.rate : '21',
      }),
    );
}

function dateArb(): fc.Arbitrary<string> {
  return fc
    .tuple(
      fc.integer({ min: 2024, max: 2030 }),
      fc.integer({ min: 1, max: 12 }),
      fc.integer({ min: 1, max: 28 }),
    )
    .map(([y, m, d]) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
}

const ibans = [
  'NL91ABNA0417164300',
  'DE89370400440532013000',
  'BE68539007547034',
  'FR1420041010050500013M02606',
  'GB29NWBK60161331926819',
];

/** Forms that are usually fine and sometimes not. */
function formArb(): fc.Arbitrary<Form> {
  const regime = fc.constantFrom(
    ['S', 'Z', 'E', 'AE'] as const,
    ['S'] as const,
    ['O'] as const,
    ['S', 'S', 'S', 'Z'] as const,
    ['E', 'AE'] as const,
  );
  return regime.chain((set) => {
    const allowed: readonly string[] = set;
    return fc
      .record({
        kind: fc.constantFrom<Form['kind'][]>('invoice', 'invoice', 'credit'),
        number: fc.constantFrom('2026-001', 'INV/17', 'A 33', '900'),
        issueDate: dateArb(),
        later: fc.integer({ min: 0, max: 60 }),
        terms: fc.option(fc.constantFrom('Net 30 days', 'Pay within 14 days'), { nil: '' }),
        currency: fc.constantFrom(...currencies),
        buyerRef: fc.option(fc.constantFrom('PO-17', 'REF 9'), { nil: '' }),
        orderRef: fc.option(fc.constantFrom('ORD 5', '77'), { nil: '' }),
        credits: fc.constantFrom('2026-000', 'INV/16'),
        note: fc.option(fc.constantFrom('Thanks', 'Line one\nLine two'), { nil: '' }),
        seller: partyArb(allowed.includes('O') ? 'no' : 'yes'),
        buyer: partyArb(allowed.includes('O') ? 'no' : 'either'),
        iban: fc.constantFrom(...ibans),
        pair: fc.integer({ min: 0, max: 5 }),
        germanOk: fc.boolean(),
        paymentRef: fc.option(fc.constantFrom('RF18 5390 0754 7034', 'ref 1'), { nil: '' }),
        reasonE: fc.constantFrom(...reasons),
        reasonAE: fc.constantFrom(...reasons),
        reasonO: fc.constantFrom(...reasons),
        lines: fc.tuple(...set.map((category) => lineArb(category))).chain((first) =>
          fc
            .array(
              fc
                .constantFrom(
                  ...categories.map((entry) => entry.code).filter((code) => allowed.includes(code)),
                )
                .chain((category) => lineArb(category)),
              { maxLength: 3 },
            )
            .map((more) => [...first, ...more]),
        ),
      })
      .map((value) => {
        const issue = value.issueDate;
        const due = new Date(`${issue}T00:00:00Z`);
        due.setUTCDate(due.getUTCDate() + value.later);
        const at = (party: PartyForm, country: string): PartyForm => ({ ...party, country });
        const sellerBase =
          value.pair === 0
            ? at(value.seller, 'DE')
            : value.pair === 1
              ? at(value.seller, 'NL')
              : value.seller;
        const buyerBase =
          value.pair === 0
            ? at(value.buyer, 'DE')
            : value.pair === 1
              ? at(value.buyer, 'NL')
              : value.buyer;
        const dutchBuyer =
          value.pair === 1 ? { ...buyerBase, legalScheme: '0106', legalId: '87654321' } : buyerBase;
        const dutchSeller =
          value.pair === 1
            ? { ...sellerBase, legalScheme: '0190', legalId: '00000001234567890000' }
            : sellerBase;
        const german = value.pair === 0 && value.germanOk;
        const form: Form = {
          ...value,
          buyer: dutchBuyer,
          seller: german
            ? {
                ...dutchSeller,
                contact: 'Sam Rowan',
                phone: '+49 30 555 0100',
                email: 'billing@example.test',
              }
            : dutchSeller,
          terms: value.terms ?? '',
          buyerRef: german ? 'REF 9' : (value.buyerRef ?? ''),
          orderRef: value.orderRef ?? '',
          note: value.note ?? '',
          paymentRef: value.paymentRef ?? '',
          dueDate: due.toISOString().slice(0, 10),
        };
        return form;
      });
  });
}

const specials = [
  '',
  ' ',
  '  x  ',
  'a\tb',
  'a\nb',
  '<&>"\'',
  '\u0000',
  '\u202e',
  '\ud800',
  'x'.repeat(1200),
  '0',
  '-1',
  '1,5',
  '1e3',
  '٣',
  '\u00a0',
  '😀',
  'ÄÖÜ ß',
  '99999999999999999',
];

function setPath(form: Form, path: string, value: string): Form {
  const copy = structuredClone(form);
  const [head = '', second = '', third = ''] = path.split('.');
  if (head === 'seller' || head === 'buyer') {
    Object.assign(copy[head], { [second]: value });
  } else if (head === 'line') {
    const line = copy.lines[Number(second) % Math.max(copy.lines.length, 1)];
    if (line !== undefined) {
      Object.assign(line, { [third]: value });
    }
  } else {
    Object.assign(copy, { [head]: value });
  }
  return copy;
}

const paths = [
  'number',
  'issueDate',
  'dueDate',
  'terms',
  'currency',
  'buyerRef',
  'orderRef',
  'credits',
  'note',
  'iban',
  'paymentRef',
  'reasonE',
  'reasonAE',
  'reasonO',
  ...['seller', 'buyer'].flatMap((side) =>
    [
      'name',
      'scheme',
      'endpoint',
      'street',
      'city',
      'postcode',
      'country',
      'vat',
      'legalScheme',
      'legalId',
      'contact',
      'phone',
      'email',
    ].map((field) => `${side}.${field}`),
  ),
  ...['name', 'quantity', 'unit', 'price', 'discountKind', 'discount', 'category', 'rate'].map(
    (field) => `line.0.${field}`,
  ),
  ...['name', 'quantity', 'unit', 'price', 'discount', 'category', 'rate'].map(
    (field) => `line.1.${field}`,
  ),
];

/** A form of the first kind with up to three fields replaced by anything. */
function wildFormArb(): fc.Arbitrary<Form> {
  const value = fc.oneof(
    fc.constantFrom(...specials),
    fc.string({ maxLength: 14 }),
    fc.constantFrom(
      'S',
      'Z',
      'E',
      'AE',
      'O',
      'K',
      'G',
      'percent',
      'amount',
      'none',
      'EUR',
      'XXX',
      'NL',
      'ZZ',
      '9944',
      '0000',
    ),
  );
  return fc
    .tuple(
      formArb(),
      fc.array(fc.tuple(fc.constantFrom(...paths), value), { minLength: 1, maxLength: 3 }),
    )
    .map(([form, changes]) =>
      changes.reduce((current, [path, text]) => setPath(current, path, text), form),
    );
}

export async function sampleForms(count: number, seed: number): Promise<Form[]> {
  return fc.sample(formArb(), { numRuns: count, seed });
}

export async function sampleWild(count: number, seed: number): Promise<Form[]> {
  return fc.sample(wildFormArb(), { numRuns: count, seed });
}
