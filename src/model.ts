import type { Category } from './codes.ts';
import { schemeOf, splitPrefixed, tidyIdentifier, tidyVat } from './schemes.ts';

export type PartyForm = {
  name: string;
  scheme: string;
  endpoint: string;
  street: string;
  city: string;
  postcode: string;
  country: string;
  vat: string;
  legalScheme: string;
  legalId: string;
  contact: string;
  phone: string;
  email: string;
};

type DiscountKind = 'none' | 'percent' | 'amount';

export type LineForm = {
  name: string;
  quantity: string;
  unit: string;
  price: string;
  discountKind: DiscountKind;
  discount: string;
  category: Category;
  rate: string;
};

type Kind = 'invoice' | 'credit';

export type Form = {
  kind: Kind;
  number: string;
  issueDate: string;
  dueDate: string;
  terms: string;
  currency: string;
  buyerRef: string;
  orderRef: string;
  credits: string;
  note: string;
  seller: PartyForm;
  buyer: PartyForm;
  iban: string;
  paymentRef: string;
  reasonE: string;
  reasonAE: string;
  reasonO: string;
  lines: LineForm[];
};

export function blankParty(): PartyForm {
  return {
    name: '',
    scheme: '',
    endpoint: '',
    street: '',
    city: '',
    postcode: '',
    country: '',
    vat: '',
    legalScheme: '',
    legalId: '',
    contact: '',
    phone: '',
    email: '',
  };
}

export function blankLine(): LineForm {
  return {
    name: '',
    quantity: '1',
    unit: 'C62',
    price: '',
    discountKind: 'none',
    discount: '',
    category: 'S',
    rate: '21',
  };
}

export function blankForm(): Form {
  return {
    kind: 'invoice',
    number: '',
    issueDate: '',
    dueDate: '',
    terms: '',
    currency: 'EUR',
    buyerRef: '',
    orderRef: '',
    credits: '',
    note: '',
    seller: blankParty(),
    buyer: blankParty(),
    iban: '',
    paymentRef: '',
    reasonE: '',
    reasonAE: 'Reverse charge',
    reasonO: 'Not subject to VAT',
    lines: [blankLine()],
  };
}

const single = /\s+/g;
const invisible = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;

/** Text without the characters that cannot be seen: what is shown, counted and written is then the same. */
export function withoutInvisible(value: string): string {
  return value.replace(invisible, '');
}

function clean(value: string): string {
  return withoutInvisible(value).replace(single, ' ').trim();
}

/** A scheme and a number, with the scheme taken out of the number when a customer wrote them with a colon. */
function address(scheme: string, id: string): [string, string] {
  const cleanScheme = clean(scheme);
  const prefixed = splitPrefixed(clean(id));
  if (prefixed !== undefined) {
    return [prefixed.scheme, tidyIdentifier(prefixed.scheme, prefixed.id)];
  }
  return [
    cleanScheme,
    schemeOf(cleanScheme) === undefined ? clean(id) : tidyIdentifier(cleanScheme, clean(id)),
  ];
}

function cleanParty(party: PartyForm): PartyForm {
  const [scheme, endpoint] = address(party.scheme, party.endpoint);
  const [legalScheme, legalId] = address(party.legalScheme, party.legalId);
  const country = clean(party.country);
  return {
    name: clean(party.name),
    scheme,
    endpoint,
    street: clean(party.street),
    city: clean(party.city),
    postcode: clean(party.postcode),
    country,
    vat: tidyVat(clean(party.vat), country),
    legalScheme,
    legalId,
    contact: clean(party.contact),
    phone: clean(party.phone),
    email: clean(party.email),
  };
}

/** Text fields lose surrounding space and line breaks inside single line fields. */
export function normalise(form: Form): Form {
  const credit = form.kind === 'credit';
  return {
    ...form,
    number: clean(form.number),
    issueDate: clean(form.issueDate),
    dueDate: credit ? '' : clean(form.dueDate),
    terms: credit ? '' : clean(form.terms),
    currency: clean(form.currency),
    buyerRef: clean(form.buyerRef),
    orderRef: clean(form.orderRef),
    credits: credit ? clean(form.credits) : '',
    note: form.note
      .replace(/\r\n?/g, '\n')
      .replace(invisible, '')
      .split('\n')
      .map((row) => row.replace(/[ \t]+/g, ' ').trim())
      .join('\n')
      .trim(),
    seller: cleanParty(form.seller),
    buyer: cleanParty(form.buyer),
    iban: form.iban.replace(/\s/g, '').toUpperCase(),
    paymentRef: clean(form.paymentRef),
    reasonE: clean(form.reasonE),
    reasonAE: clean(form.reasonAE),
    reasonO: clean(form.reasonO),
    lines: form.lines.map((line) => ({
      ...line,
      name: clean(line.name),
      quantity: clean(line.quantity),
      price: clean(line.price),
      discount: clean(line.discount),
      rate: clean(line.rate),
    })),
  };
}

export function reasonOf(form: Form, category: Category): string {
  if (category === 'E') {
    return form.reasonE;
  }
  if (category === 'AE') {
    return form.reasonAE;
  }
  return category === 'O' ? form.reasonO : '';
}
