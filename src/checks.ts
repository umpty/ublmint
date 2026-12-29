import { lineAmounts, totalsOf } from './calc.ts';
import { type Category, categories, countries, currencies, nationalRules, units } from './codes.ts';
import { compare, dec, isZero, parse, readings } from './decimal.ts';
import { type Form, normalise, type PartyForm, reasonOf } from './model.ts';
import { addressFromVat, schemeOf, vatFormOf } from './schemes.ts';

export type Issue = {
  readonly field: string;
  readonly rule: string;
  readonly message: string;
  readonly refused: boolean;
  readonly choices?: readonly string[];
};

type Context = { readonly form: Form };

export type Rule = {
  readonly id: string;
  readonly run: (context: Context) => Issue[];
};

export type Outcome =
  | { readonly status: 'ready'; readonly form: Form }
  | { readonly status: 'fix'; readonly issues: readonly Issue[] }
  | {
      readonly status: 'unchecked';
      readonly issues: readonly Issue[];
      readonly failed: readonly string[];
    };

const maxLines = 200;
const maxText = 1000;
const maxNote = 2000;
const maxLineName = 240;
const maxTotal = dec(10n ** 13n);

const forbidden =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: this is the list of what XML refuses
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function fix(field: string, rule: string, message: string): Issue {
  return { field, rule, message, refused: false };
}

function refuse(field: string, rule: string, message: string): Issue {
  return { field, rule, message, refused: true };
}

export function validDate(text: string): boolean {
  const found = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (found === null) {
    return false;
  }
  const [year, month, day] = [Number(found[1]), Number(found[2]), Number(found[3])];
  if (year < 1900 || year > 2999 || month < 1 || month > 12 || day < 1) {
    return false;
  }
  const days = [
    31,
    year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  return day <= (days[month - 1] ?? 0);
}

export function validIban(text: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(text)) {
    return false;
  }
  const moved = text.slice(4) + text.slice(0, 4);
  const digits = [...moved]
    .map((char) => (/\d/.test(char) ? char : String(char.charCodeAt(0) - 55)))
    .join('');
  return BigInt(digits) % 97n === 1n;
}

export function validGln(text: string): boolean {
  if (!/^\d{13}$/.test(text)) {
    return false;
  }
  const digits = [...text].map(Number);
  const check = digits.pop() ?? 0;
  const sum = digits
    .reverse()
    .reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

export function validVat(text: string): boolean {
  if (!/^[A-Z]{2}[0-9A-Z+*.]{2,12}$/.test(text)) {
    return false;
  }
  if (!countries.some((country) => country.code === text.slice(0, 2))) {
    return false;
  }
  const form = vatFormOf(text);
  if (form !== undefined && !form.pattern.test(text)) {
    return false;
  }
  if (text.startsWith('BE')) {
    return validBelgian(text.slice(2));
  }
  if (text.startsWith('LU')) {
    return Number(text.slice(2, 8)) % 89 === Number(text.slice(8, 10));
  }
  return true;
}

/** The check of Swedish organisation numbers, of SIREN and others: the Luhn algorithm. */
export function validLuhn(digits: string): boolean {
  if (!/^\d+$/.test(digits)) {
    return false;
  }
  const sum = [...digits].reverse().reduce((total, char, index) => {
    const value = Number(char) * (index % 2 === 1 ? 2 : 1);
    return total + (value > 9 ? value - 9 : value);
  }, 0);
  return sum % 10 === 0;
}

/** The check of a Finnish business ID: eight digits, modulus 11 over the first seven with the weights 7 9 10 5 8 4 2. */
export function validFinnish(digits: string): boolean {
  if (!/^\d{8}$/.test(digits)) {
    return false;
  }
  const weights = [7, 9, 10, 5, 8, 4, 2];
  const rest =
    weights.reduce((total, weight, index) => total + weight * Number(digits[index]), 0) % 11;
  return rest !== 1 && (rest === 0 ? 0 : 11 - rest) === Number(digits[7]);
}

/** The check of Norwegian organisation numbers: modulus 11 with the weights 2 to 7 from the right. */
export function validMod11(digits: string): boolean {
  if (!/^\d{2,}$/.test(digits) || Number(digits) <= 0) {
    return false;
  }
  const body = [...digits.slice(0, -1)].reverse();
  const sum = body.reduce((total, char, index) => total + Number(char) * ((index % 6) + 2), 0);
  return (11 - (sum % 11)) % 11 === Number(digits.slice(-1));
}

export function validBelgian(digits: string): boolean {
  return (
    /^[01]\d{9}$/.test(digits) && Number(digits.slice(8)) === 97 - (Number(digits.slice(0, 8)) % 97)
  );
}

function identifierFault(scheme: string, id: string, registration = false): boolean {
  const known = schemeOf(scheme);
  if (known === undefined || !known.pattern.test(id) || (registration && !known.registration)) {
    return true;
  }
  if (scheme === '0088') {
    return !validGln(id);
  }
  if (scheme === '0007' || scheme === '0002') {
    return !validLuhn(id);
  }
  if (scheme === '0192') {
    return !validMod11(id);
  }
  if (scheme === '0216') {
    return !validFinnish(id.slice(4, 12));
  }
  if (scheme === '0208') {
    return !validBelgian(id);
  }
  return known.code.startsWith('99') && !validVat(id);
}

function shape(scheme: string, registration = false): string {
  const known = schemeOf(scheme);
  if (known === undefined) {
    return 'choose a scheme first';
  }
  return registration && !known.registration
    ? 'this scheme is not for a registration number'
    : `${known.label}, ${known.form}`;
}

/** Countries whose VAT number holds the organisation number: Sweden, Denmark, Norway and Finland. */
function organisationFromVat(vat: string): { scheme: string; id: string } | undefined {
  const se = /^SE(\d{10})01$/.exec(vat);
  const dk = /^DK(\d{8})$/.exec(vat);
  const no = /^NO(\d{9})MVA$/.exec(vat);
  const fi = /^FI(\d{8})$/.exec(vat);
  const found =
    se?.[1] !== undefined
      ? { scheme: '0007', id: se[1] }
      : dk?.[1] !== undefined
        ? { scheme: '0184', id: dk[1] }
        : no?.[1] !== undefined
          ? { scheme: '0192', id: no[1] }
          : fi?.[1] !== undefined
            ? { scheme: '0216', id: `0037${fi[1]}` }
            : undefined;
  return found !== undefined && !identifierFault(found.scheme, found.id) ? found : undefined;
}

/** The question for an address that stays from before, when the customer is another. */
export function askAddress(side: 'seller' | 'buyer', endpoint: string): Issue {
  return {
    field: `${side}-endpoint`,
    rule: 'address',
    message: `The Peppol address was there before the customer changed. Is it still the address of this ${side}?`,
    refused: false,
    choices: [endpoint],
  };
}

/** The address that follows from the registration number or the VAT number, with where it comes from. */
export function suggestAddress(
  party: PartyForm,
): { scheme: string; id: string; from: string } | undefined {
  if (party.legalId !== '' && !identifierFault(party.legalScheme, party.legalId, true)) {
    return { scheme: party.legalScheme, id: party.legalId, from: 'registration number' };
  }
  if (party.vat === '' || !validVat(party.vat)) {
    return undefined;
  }
  if (party.vat.startsWith('BE')) {
    return { scheme: '0208', id: party.vat.slice(2), from: 'VAT number' };
  }
  const found = addressFromVat(party.vat) ?? organisationFromVat(party.vat);
  return found === undefined ? undefined : { ...found, from: 'VAT number' };
}

/** The country the Peppol rules take a party to be in: the prefix of the VAT number first. */
function ruleCountry(party: PartyForm): string {
  return party.vat === '' ? party.country : party.vat.slice(0, 2);
}

function partyRules(side: 'seller' | 'buyer', party: PartyForm, form: Form): Issue[] {
  const issues: Issue[] = [];
  const word = side === 'seller' ? 'Seller' : 'Buyer';
  const at = (name: string): string => `${side}-${name}`;
  const need = (name: string, value: string, rule: string, message: string): void => {
    if (value === '') {
      issues.push(fix(at(name), rule, message));
    }
  };
  need('name', party.name, side === 'seller' ? 'BR-06' : 'BR-07', `${word} needs a name`);
  need('street', party.street, side === 'seller' ? 'BR-10' : 'BR-11', `${word} needs a street`);
  need('city', party.city, side === 'seller' ? 'BR-10' : 'BR-11', `${word} needs a city`);
  need(
    'postcode',
    party.postcode,
    side === 'seller' ? 'BR-10' : 'BR-11',
    `${word} needs a postcode`,
  );
  if (!countries.some((country) => country.code === party.country)) {
    issues.push(
      fix(at('country'), side === 'seller' ? 'BR-09' : 'BR-11', `${word} needs a country`),
    );
  }
  if (party.scheme === '' && party.endpoint === '') {
    issues.push(
      fix(
        at('endpoint'),
        side === 'seller' ? 'PEPPOL-EN16931-R020' : 'PEPPOL-EN16931-R010',
        `${word} has no Peppol address`,
      ),
    );
  } else if (identifierFault(party.scheme, party.endpoint)) {
    issues.push(
      fix(
        at('endpoint'),
        side === 'seller' ? 'PEPPOL-EN16931-R020' : 'PEPPOL-EN16931-R010',
        `${word} Peppol address: ${shape(party.scheme)}`,
      ),
    );
  }
  if (party.vat.startsWith('EL')) {
    issues.push(
      refuse(
        at('vat'),
        'BR-CO-09',
        'Not made: the EN 16931 rules of this version do not accept the Greek prefix EL',
      ),
    );
  } else if (party.vat !== '' && !validVat(party.vat)) {
    issues.push(fix(at('vat'), 'BR-CO-09', `${word} VAT number is not in the right form`));
  }
  if (side === 'seller' && party.vat === '' && party.legalId === '') {
    issues.push(
      fix(at('vat'), 'BR-CO-26', 'The seller needs a VAT number or a registration number'),
    );
  }
  if (party.legalScheme !== '' || party.legalId !== '') {
    if (identifierFault(party.legalScheme, party.legalId, true)) {
      issues.push(
        fix(
          at('legal'),
          'BR-CO-26',
          `${word} registration number: ${shape(party.legalScheme, true)}`,
        ),
      );
    }
  }
  if (party.email !== '' && !/^[^@\s]+@([^@.\s]+\.)+[^@.\s]+$/.test(party.email)) {
    issues.push(fix(at('email'), 'DE-R-007', `${word} email address is not in the right form`));
  }
  if (party.phone !== '' && !/^.*([0-9].*){3,}.*$/.test(party.phone)) {
    issues.push(fix(at('phone'), 'DE-R-027', `${word} phone number needs at least three digits`));
  }
  void form;
  return issues;
}

function germanRules(form: Form): Issue[] {
  const issues: Issue[] = [];
  const seller = form.seller;
  if (seller.contact === '') {
    issues.push(
      fix(
        'seller-contact',
        'DE-R-005',
        'Between two German parties the seller needs a contact name',
      ),
    );
  }
  if (seller.phone === '') {
    issues.push(
      fix('seller-phone', 'DE-R-006', 'Between two German parties the seller needs a phone number'),
    );
  }
  if (seller.email === '') {
    issues.push(
      fix(
        'seller-email',
        'DE-R-007',
        'Between two German parties the seller needs an email address',
      ),
    );
  } else if (
    !/^[^@\s.][^@\s]*[^@\s.]@[^@\s.][^@\s]*[^@\s.]$/.test(seller.email) ||
    /\.\.|[@.][@.]/.test(seller.email)
  ) {
    issues.push(
      fix(
        'seller-email',
        'DE-R-028',
        'Between two German parties the email address needs two characters each side of the @, and no dot next to it',
      ),
    );
  }
  if (form.buyerRef === '') {
    issues.push(
      fix(
        'buyerRef',
        'DE-R-015',
        'Between two German parties a buyer reference is needed, an order number is not enough',
      ),
    );
  }
  if (form.iban === '') {
    issues.push(fix('iban', 'DE-R-001', 'Between two German parties the IBAN to pay to is needed'));
  }
  if (form.lines.some((line) => line.category === 'O')) {
    issues.push(
      refuse(
        'lines',
        'DE-R-014',
        'Not made: between two German parties every line needs a VAT rate, and not subject to VAT has none',
      ),
    );
  }
  if (form.terms.includes('#')) {
    issues.push(
      fix('terms', 'DE-R-018', 'Between two German parties the payment terms can not hold a #'),
    );
  }
  return issues;
}

const textFields = (form: Form): [string, string][] => [
  ['number', form.number],
  ['terms', form.terms],
  ['buyerRef', form.buyerRef],
  ['orderRef', form.orderRef],
  ['credits', form.credits],
  ['note', form.note],
  ['paymentRef', form.paymentRef],
  ['reasonE', form.reasonE],
  ['reasonAE', form.reasonAE],
  ['reasonO', form.reasonO],
  ...(['seller', 'buyer'] as const).flatMap((side): [string, string][] => {
    const party = form[side];
    return [
      [`${side}-name`, party.name],
      [`${side}-street`, party.street],
      [`${side}-city`, party.city],
      [`${side}-postcode`, party.postcode],
      [`${side}-vat`, party.vat],
      [`${side}-endpoint`, party.endpoint],
      [`${side}-legal`, party.legalId],
      [`${side}-contact`, party.contact],
      [`${side}-phone`, party.phone],
      [`${side}-email`, party.email],
    ];
  }),
  ...form.lines.flatMap((line, index): [string, string][] => [
    [`line-${index}-name`, line.name],
    [`line-${index}-quantity`, line.quantity],
    [`line-${index}-price`, line.price],
    [`line-${index}-discount`, line.discount],
    [`line-${index}-rate`, line.rate],
  ]),
];

const decimalFaults = {
  empty: 'is empty',
  negative: 'can not be negative. A credit note takes positive amounts',
  format: 'is not a number. Use digits and one decimal mark',
  scale: 'has too many decimals',
  size: 'is too large',
  ambiguous: 'can be read two ways',
} as const;

export const rules: readonly Rule[] = [
  {
    id: 'text',
    run: ({ form }) =>
      textFields(form).flatMap(([field, value]) => {
        const limit =
          field === 'note' ? maxNote : /^line-\d+-name$/.test(field) ? maxLineName : maxText;
        if (forbidden.test(value)) {
          return [fix(field, 'XML', 'Contains a character that XML can not hold')];
        }
        return value.length > limit
          ? [
              fix(
                field,
                'text',
                `Is longer than ${limit} characters${limit === maxLineName ? ', a longer description does not print right' : ''}`,
              ),
            ]
          : [];
      }),
  },
  {
    id: 'document',
    run: ({ form }) => {
      const issues: Issue[] = [];
      if (form.number === '') {
        issues.push(fix('number', 'BR-02', 'The invoice needs a number'));
      }
      if (!validDate(form.issueDate)) {
        issues.push(
          fix('issueDate', 'BR-03', 'The issue date needs the form year-month-day, a real day'),
        );
      }
      if (form.dueDate !== '' && !validDate(form.dueDate)) {
        issues.push(
          fix(
            'dueDate',
            'PEPPOL-EN16931-F001',
            'The due date needs the form year-month-day, a real day',
          ),
        );
      } else if (
        form.dueDate !== '' &&
        validDate(form.issueDate) &&
        form.dueDate < form.issueDate
      ) {
        issues.push(fix('dueDate', 'BR-CO', 'The due date is before the issue date'));
      }
      if (!currencies.includes(form.currency)) {
        issues.push(fix('currency', 'BR-05', 'Choose a currency'));
      }
      if (form.buyerRef === '' && form.orderRef === '') {
        issues.push(
          fix('buyerRef', 'PEPPOL-EN16931-R003', 'Give a buyer reference or an order number'),
        );
      }
      if (form.kind === 'credit' && form.credits === '') {
        issues.push(
          fix('credits', 'NL-R-001', 'A credit note needs the number of the invoice it credits'),
        );
      }
      return issues;
    },
  },
  {
    id: 'parties',
    run: ({ form }) => {
      const issues = [
        ...partyRules('seller', form.seller, form),
        ...partyRules('buyer', form.buyer, form),
      ];
      const seller = ruleCountry(form.seller);
      if (nationalRules.has(seller) || nationalRules.has(form.seller.country) || seller === 'EL') {
        issues.push(
          refuse(
            'seller-country',
            'national',
            'Not made: invoices from this country need national fields that this page does not have',
          ),
        );
      }
      const buyer = ruleCountry(form.buyer);
      if (seller === 'NL' || form.seller.country === 'NL') {
        if (!['0106', '0190'].includes(form.seller.legalScheme) || form.seller.legalId === '') {
          issues.push(
            fix(
              'seller-legal',
              'NL-R-003',
              'A Dutch seller needs a KvK or OIN registration number',
            ),
          );
        }
        if (
          (buyer === 'NL' || form.buyer.country === 'NL') &&
          (!['0106', '0190'].includes(form.buyer.legalScheme) || form.buyer.legalId === '')
        ) {
          issues.push(
            fix('buyer-legal', 'NL-R-005', 'A Dutch buyer needs a KvK or OIN registration number'),
          );
        }
      }
      if (form.seller.country === 'DE' && form.buyer.country === 'DE') {
        issues.push(...germanRules(form));
      }
      return issues;
    },
  },
  {
    id: 'lines',
    run: ({ form }) => {
      const issues: Issue[] = [];
      if (form.lines.length === 0) {
        issues.push(fix('lines', 'BR-16', 'Add at least one line'));
      }
      if (form.lines.length > maxLines) {
        issues.push(refuse('lines', 'limit', `Not made: more than ${maxLines} lines`));
      }
      const number = (field: string, text: string, scale: number, label: string): void => {
        const value = parse(text, scale);
        if (value === 'ambiguous') {
          const choices = readings(text, scale);
          issues.push({
            ...fix(field, 'number', `${label} ${text} ${decimalFaults.ambiguous}. Choose one`),
            choices,
          });
        } else if (typeof value === 'string') {
          issues.push(fix(field, 'number', `${label} ${decimalFaults[value]}`));
        }
      };
      form.lines.forEach((line, index) => {
        const at = (name: string): string => `line-${index}-${name}`;
        if (line.name === '') {
          issues.push(fix(at('name'), 'BR-25', 'The line needs a name'));
        }
        number(at('quantity'), line.quantity, 4, 'Quantity');
        const quantity = parse(line.quantity, 4);
        if (typeof quantity !== 'string' && isZero(quantity)) {
          issues.push(fix(at('quantity'), 'BR-22', 'Quantity must be above zero'));
        }
        number(at('price'), line.price, 4, 'Price');
        if (!units.some((unit) => unit.code === line.unit)) {
          issues.push(fix(at('unit'), 'BR-23', 'Choose a unit'));
        }
        if (!categories.some((entry) => entry.code === line.category)) {
          issues.push(
            refuse(at('category'), 'BR-CL-18', 'Not made: this VAT category is not offered here'),
          );
        }
        if (
          line.discountKind !== 'none' &&
          line.discountKind !== 'percent' &&
          line.discountKind !== 'amount'
        ) {
          issues.push(fix(at('discount'), 'BR-42', 'Choose how the discount is given'));
        }
        if (line.discountKind !== 'none') {
          number(at('discount'), line.discount, 2, 'Discount');
        }
        if (line.category === 'S') {
          const rate = parse(line.rate, 2);
          if (typeof rate === 'string') {
            number(at('rate'), line.rate, 2, 'VAT rate');
          } else if (compare(rate, dec(5n, 1)) < 0 || compare(rate, dec(100n)) > 0) {
            issues.push(
              fix(at('rate'), 'BR-CO-17', 'The standard VAT rate is from 0.5 to 100 percent'),
            );
          }
        }
        const amounts = lineAmounts(line);
        if (amounts === undefined && line.discountKind !== 'none') {
          const discount = parse(line.discount, 2);
          const price = parse(line.price, 4);
          if (typeof discount !== 'string' && typeof price !== 'string') {
            issues.push(
              fix(
                at('discount'),
                'BR-CO-10',
                line.discountKind === 'percent'
                  ? 'A discount is at most 100 percent'
                  : 'The discount is more than the line',
              ),
            );
          }
        }
      });
      return issues;
    },
  },
  {
    id: 'vat',
    run: ({ form }) => {
      const issues: Issue[] = [];
      const used = new Set<Category>(form.lines.map((line) => line.category));
      const known = form.seller.vat !== '';
      if (used.has('O')) {
        if (used.size > 1) {
          issues.push(
            refuse(
              'lines',
              'BR-O-11',
              'Not made: not subject to VAT can not be mixed with other VAT categories',
            ),
          );
        }
        if (known) {
          issues.push(
            fix(
              'seller-vat',
              'BR-O-02',
              'Remove the VAT number: the invoice is not subject to VAT',
            ),
          );
        }
        if (form.buyer.vat !== '') {
          issues.push(
            fix('buyer-vat', 'BR-O-03', 'Remove the VAT number: the invoice is not subject to VAT'),
          );
        }
      } else if (form.lines.length > 0 && !known) {
        issues.push(
          form.seller.legalId === ''
            ? fix('seller-vat', 'BR-S-02', 'The seller needs a VAT number')
            : refuse(
                'seller-vat',
                'BR-S-02',
                'Not made without a VAT number: this page has no field for a tax registration number',
              ),
        );
      }
      if (used.has('AE') && form.buyer.vat === '' && form.buyer.legalId === '') {
        issues.push(
          fix('buyer-vat', 'BR-AE-04', 'Reverse charge needs the VAT number of the buyer'),
        );
      }
      for (const category of ['E', 'AE', 'O'] as const) {
        if (used.has(category) && reasonOf(form, category) === '') {
          issues.push(
            fix(`reason${category}`, `BR-${category}-10`, 'Give the reason for this VAT category'),
          );
        }
      }
      return issues;
    },
  },
  {
    id: 'payment',
    run: ({ form }) => {
      const issues: Issue[] = [];
      const amounts = form.lines.map(lineAmounts);
      if (amounts.some((amount) => amount === undefined) || form.lines.length === 0) {
        return issues;
      }
      const totals = totalsOf(amounts.flatMap((amount) => (amount === undefined ? [] : [amount])));
      if (compare(totals.gross, maxTotal) >= 0) {
        issues.push(refuse('lines', 'limit', 'Not made: the total is too large'));
      }
      if (form.iban !== '' && !validIban(form.iban)) {
        issues.push(fix('iban', 'IBAN', 'The IBAN is not valid'));
      }
      const owed = !isZero(totals.payable);
      if (form.kind === 'invoice' && owed) {
        if (form.iban === '') {
          issues.push(fix('iban', 'NL-R-007', 'Give the IBAN to pay to'));
        }
        if (form.dueDate === '' && form.terms === '') {
          issues.push(fix('dueDate', 'BR-CO-25', 'Give a due date or payment terms'));
        }
      }
      return issues;
    },
  },
];

/** Runs every rule. A rule that can not run makes the answer "unchecked", never "ready". */
export function check(input: Form, list: readonly Rule[] = rules): Outcome {
  const form = normalise(input);
  const issues: Issue[] = [];
  const failed: string[] = [];
  for (const rule of list) {
    try {
      issues.push(...rule.run({ form }));
    } catch {
      failed.push(rule.id);
    }
  }
  if (failed.length > 0) {
    return { status: 'unchecked', issues, failed };
  }
  return issues.length > 0 ? { status: 'fix', issues } : { status: 'ready', form };
}
