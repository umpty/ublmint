import { blankForm, blankLine, type Form } from '../../src/model.ts';

const seller = {
  name: 'Fennel Works BV',
  scheme: '9944',
  endpoint: 'NL123456782B01',
  street: 'Kade 4',
  city: 'Utrecht',
  postcode: '3511 AA',
  country: 'NL',
  vat: 'NL123456782B01',
  legalScheme: '0106',
  legalId: '12345678',
  contact: '',
  phone: '',
  email: '',
};

const buyer = {
  name: 'Harbor Test GmbH',
  scheme: '9930',
  endpoint: 'DE123456788',
  street: 'Hafenweg 9',
  city: 'Hamburg',
  postcode: '20457',
  country: 'DE',
  vat: 'DE123456788',
  legalScheme: '',
  legalId: '',
  contact: '',
  phone: '',
  email: '',
};

/** Hand made forms that every layer has to accept: the first is the base of the canaries. */
export function fixtures(): Form[] {
  const base: Form = {
    ...blankForm(),
    number: '2026-001',
    issueDate: '2026-12-29',
    dueDate: '2027-01-28',
    buyerRef: 'PO-17',
    iban: 'NL91ABNA0417164300',
    seller,
    buyer,
    lines: [
      { ...blankLine(), name: 'Consulting', quantity: '10', unit: 'HUR', price: '125' },
      {
        ...blankLine(),
        name: 'Printed manual',
        quantity: '3',
        price: '12.50',
        category: 'S',
        rate: '9',
        discountKind: 'percent',
        discount: '10',
      },
    ],
  };
  const credit: Form = {
    ...base,
    kind: 'credit',
    number: 'CN-2026-001',
    credits: '2026-001',
    dueDate: '',
  };
  const exempt: Form = {
    ...base,
    number: '2026-002',
    reasonE: 'Exempt under article 15',
    lines: [
      {
        ...blankLine(),
        name: 'Training',
        quantity: '2',
        unit: 'DAY',
        price: '480',
        category: 'E',
        rate: '0',
      },
    ],
  };
  return [base, credit, exempt];
}
