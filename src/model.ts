import type { Category } from './codes.ts';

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

function clean(value: string): string {
  return value.replace(single, ' ').trim();
}

function cleanParty(party: PartyForm): PartyForm {
  return {
    name: clean(party.name),
    scheme: clean(party.scheme),
    endpoint: clean(party.endpoint),
    street: clean(party.street),
    city: clean(party.city),
    postcode: clean(party.postcode),
    country: clean(party.country),
    vat: clean(party.vat).replace(/\s/g, '').toUpperCase(),
    legalScheme: clean(party.legalScheme),
    legalId: clean(party.legalId),
    contact: clean(party.contact),
    phone: clean(party.phone),
    email: clean(party.email),
  };
}

/** Text fields lose surrounding space and line breaks inside single line fields. */
export function normalise(form: Form): Form {
  return {
    ...form,
    number: clean(form.number),
    issueDate: clean(form.issueDate),
    dueDate: clean(form.dueDate),
    terms: clean(form.terms),
    currency: clean(form.currency),
    buyerRef: clean(form.buyerRef),
    orderRef: clean(form.orderRef),
    credits: clean(form.credits),
    note: form.note
      .replace(/\r\n?/g, '\n')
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
