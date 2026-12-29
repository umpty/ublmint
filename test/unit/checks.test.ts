import { describe, expect, test } from 'vitest';
import {
  check,
  type Issue,
  type Rule,
  rules,
  validBelgian,
  validDate,
  validGln,
  validIban,
  validVat,
} from '../../src/checks.ts';
import { blankForm, blankLine, type Form } from '../../src/model.ts';
import { fixtures } from '../support/fixtures.ts';

function base(): Form {
  const first = fixtures()[0];
  if (first === undefined) {
    throw new Error('no fixture');
  }
  return structuredClone(first);
}

function issuesOf(form: Form): Issue[] {
  const outcome = check(form);
  return outcome.status === 'fix' ? [...outcome.issues] : [];
}

function ruleIds(form: Form): string[] {
  return issuesOf(form).map((issue) => issue.rule);
}

test('every fixture is ready', () => {
  for (const form of fixtures()) {
    expect(check(form).status).toBe('ready');
  }
});

test('an empty form says what is missing and is not ready', () => {
  const outcome = check(blankForm());
  expect(outcome.status).toBe('fix');
  const fields = issuesOf(blankForm()).map((issue) => issue.field);
  expect(fields).toContain('number');
  expect(fields).toContain('seller-name');
  expect(fields).toContain('buyer-endpoint');
  expect(fields).toContain('line-0-name');
});

const changes: [string, (form: Form) => void, string, string][] = [
  [
    'no number',
    (f) => {
      f.number = '  ';
    },
    'BR-02',
    'number',
  ],
  [
    'no issue date',
    (f) => {
      f.issueDate = '';
    },
    'BR-03',
    'issueDate',
  ],
  [
    'a day that does not exist',
    (f) => {
      f.issueDate = '2026-02-30';
    },
    'BR-03',
    'issueDate',
  ],
  [
    'a due date before the issue date',
    (f) => {
      f.dueDate = '2026-12-01';
    },
    'BR-CO',
    'dueDate',
  ],
  [
    'a due date that is not a date',
    (f) => {
      f.dueDate = '30-01-2027';
    },
    'PEPPOL-EN16931-F001',
    'dueDate',
  ],
  [
    'a currency with another number of decimals',
    (f) => {
      f.currency = 'JPY';
    },
    'BR-05',
    'currency',
  ],
  [
    'no reference at all',
    (f) => {
      f.buyerRef = '';
    },
    'PEPPOL-EN16931-R003',
    'buyerRef',
  ],
  [
    'no seller name',
    (f) => {
      f.seller.name = '';
    },
    'BR-06',
    'seller-name',
  ],
  [
    'no buyer street',
    (f) => {
      f.buyer.street = '';
    },
    'BR-11',
    'buyer-street',
  ],
  [
    'no buyer country',
    (f) => {
      f.buyer.country = '';
    },
    'BR-11',
    'buyer-country',
  ],
  [
    'a buyer address of the wrong form',
    (f) => {
      f.buyer.endpoint = '12';
    },
    'PEPPOL-EN16931-R010',
    'buyer-endpoint',
  ],
  [
    'no buyer address',
    (f) => {
      f.buyer.endpoint = '';
      f.buyer.scheme = '';
    },
    'PEPPOL-EN16931-R010',
    'buyer-endpoint',
  ],
  [
    'a seller address of the wrong form',
    (f) => {
      f.seller.endpoint = 'NL12';
    },
    'PEPPOL-EN16931-R020',
    'seller-endpoint',
  ],
  [
    'a VAT number of the wrong form',
    (f) => {
      f.buyer.vat = '12345';
    },
    'BR-CO-09',
    'buyer-vat',
  ],
  [
    'a Dutch VAT number of the wrong form',
    (f) => {
      f.seller.vat = 'NL123456782B1';
    },
    'BR-CO-09',
    'seller-vat',
  ],
  [
    'a registration number of the wrong scheme',
    (f) => {
      f.buyer.legalScheme = '9944';
    },
    'BR-CO-26',
    'buyer-legal',
  ],
  [
    'a bad email address',
    (f) => {
      f.buyer.email = 'nobody';
    },
    'DE-R-007',
    'buyer-email',
  ],
  [
    'a phone number without digits',
    (f) => {
      f.buyer.phone = 'call me';
    },
    'DE-R-027',
    'buyer-phone',
  ],
  [
    'a line without a name',
    (f) => {
      const line = f.lines[0];
      if (line) {
        line.name = '';
      }
    },
    'BR-25',
    'line-0-name',
  ],
  [
    'a quantity of zero',
    (f) => {
      const line = f.lines[0];
      if (line) {
        line.quantity = '0';
      }
    },
    'BR-22',
    'line-0-quantity',
  ],
  [
    'a negative price',
    (f) => {
      const line = f.lines[0];
      if (line) {
        line.price = '-5';
      }
    },
    'number',
    'line-0-price',
  ],
  [
    'a unit that is not offered',
    (f) => {
      const line = f.lines[0];
      if (line) {
        line.unit = 'XYZ';
      }
    },
    'BR-23',
    'line-0-unit',
  ],
  [
    'a discount that is not a number',
    (f) => {
      const line = f.lines[0];
      if (line) {
        line.discountKind = 'percent';
        line.discount = 'x';
      }
    },
    'number',
    'line-0-discount',
  ],
  [
    'a discount above a hundred percent',
    (f) => {
      const line = f.lines[0];
      if (line) {
        line.discountKind = 'percent';
        line.discount = '101';
      }
    },
    'BR-CO-10',
    'line-0-discount',
  ],
  [
    'a standard rate of zero',
    (f) => {
      const line = f.lines[0];
      if (line) {
        line.rate = '0';
      }
    },
    'BR-S-05',
    'line-0-rate',
  ],
  [
    'no IBAN on an invoice that has to be paid',
    (f) => {
      f.iban = '';
    },
    'NL-R-007',
    'iban',
  ],
  [
    'an IBAN with a wrong check',
    (f) => {
      f.iban = 'NL91ABNA0417164301';
    },
    'IBAN',
    'iban',
  ],
  [
    'no due date and no terms',
    (f) => {
      f.dueDate = '';
    },
    'BR-CO-25',
    'dueDate',
  ],
  [
    'a credit note without the credited number',
    (f) => {
      f.kind = 'credit';
      f.credits = '';
    },
    'NL-R-001',
    'credits',
  ],
  [
    'a control character',
    (f) => {
      f.note = 'a\u0001b';
    },
    'XML',
    'note',
  ],
  [
    'an invisible direction mark',
    (f) => {
      f.seller.name = 'Fennel\u202eWorks';
    },
    'XML',
    'seller-name',
  ],
  [
    'a lone surrogate',
    (f) => {
      f.buyer.city = 'x\ud800';
    },
    'XML',
    'buyer-city',
  ],
  ['a very long note', (f) => (f.note = 'x'.repeat(2001)), 'text', 'note'],
  [
    'a seller without a VAT number',
    (f) => {
      f.seller.vat = '';
    },
    'BR-S-02',
    'seller-vat',
  ],
  [
    'a Dutch seller without a KvK number',
    (f) => {
      f.seller.legalScheme = '';
      f.seller.legalId = '';
    },
    'NL-R-003',
    'seller-legal',
  ],
];

describe('a fix', () => {
  test.each(changes)('is asked for with %s', (_name, change, rule, field) => {
    const form = base();
    change(form);
    const found = issuesOf(form);
    expect(found.map((issue) => `${issue.rule}@${issue.field}`)).toContain(`${rule}@${field}`);
    expect(found.every((issue) => issue.message.length > 0)).toBe(true);
  });
});

describe('a refusal', () => {
  test.each(['DK', 'GR', 'IS', 'IT', 'NO', 'SE', 'SK'])(
    'for a seller in %s says why',
    (country) => {
      const form = base();
      form.seller.country = country;
      const refusals = issuesOf(form).filter((issue) => issue.refused);
      expect(refusals.map((issue) => issue.field)).toContain('seller-country');
    },
  );

  test('a seller whose VAT number says one of those countries is refused too', () => {
    const form = base();
    form.seller.vat = 'SE123456789012';
    expect(issuesOf(form).some((issue) => issue.refused)).toBe(true);
  });

  test('two German parties are refused', () => {
    const form = base();
    form.seller = {
      ...form.seller,
      country: 'DE',
      vat: 'DE123456788',
      scheme: '9930',
      endpoint: 'DE123456788',
      legalScheme: '',
      legalId: '',
    };
    expect(
      issuesOf(form)
        .filter((issue) => issue.refused)
        .map((issue) => issue.rule),
    ).toContain('DE-R');
  });

  test('not subject to VAT can not be mixed', () => {
    const form = base();
    form.seller.vat = '';
    form.buyer.vat = '';
    form.lines = [
      { ...blankLine(), name: 'a', price: '1', category: 'O' },
      { ...blankLine(), name: 'b', price: '1' },
    ];
    expect(
      issuesOf(form)
        .filter((issue) => issue.refused)
        .map((issue) => issue.rule),
    ).toContain('BR-O-11');
  });

  test('a VAT category that is not offered is refused', () => {
    const form = base();
    const line = form.lines[0];
    if (line) {
      Object.assign(line, { category: 'K' });
    }
    expect(ruleIds(form)).toContain('BR-CL-18');
  });

  test('a Greek VAT number prefix is refused with the reason', () => {
    const form = base();
    form.buyer.vat = 'EL123456789';
    const found = issuesOf(form).find((issue) => issue.field === 'buyer-vat');
    expect(found?.refused).toBe(true);
  });

  test('more lines than the page makes', () => {
    const form = base();
    form.lines = Array.from({ length: 201 }, () => ({ ...blankLine(), name: 'a', price: '1' }));
    expect(
      issuesOf(form)
        .filter((issue) => issue.refused)
        .map((issue) => issue.rule),
    ).toContain('limit');
  });

  test('a total too large to hold', () => {
    const form = base();
    form.lines = [{ ...blankLine(), name: 'a', quantity: '999999999999', price: '99999999' }];
    expect(
      issuesOf(form)
        .filter((issue) => issue.refused)
        .map((issue) => issue.rule),
    ).toContain('limit');
  });
});

describe('not subject to VAT, exempt and reverse charge', () => {
  test('the reason is asked for each category in use', () => {
    const form = base();
    form.reasonE = '';
    form.lines = [{ ...blankLine(), name: 'a', price: '1', category: 'E' }];
    expect(issuesOf(form).map((issue) => issue.field)).toContain('reasonE');
  });

  test('reverse charge needs the buyer VAT number', () => {
    const form = base();
    form.buyer.vat = '';
    form.lines = [{ ...blankLine(), name: 'a', price: '1', category: 'AE' }];
    expect(ruleIds(form)).toContain('BR-AE-04');
  });

  test('not subject to VAT wants no VAT numbers', () => {
    const form = base();
    form.lines = [{ ...blankLine(), name: 'a', price: '1', category: 'O' }];
    expect(ruleIds(form)).toEqual(expect.arrayContaining(['BR-O-02', 'BR-O-03']));
  });
});

describe('the checks that stand alone', () => {
  test('dates', () => {
    expect(validDate('2028-02-29')).toBe(true);
    expect(validDate('2027-02-29')).toBe(false);
    expect(validDate('2100-02-29')).toBe(false);
    expect(validDate('2000-02-29')).toBe(true);
    expect(validDate('2026-13-01')).toBe(false);
    expect(validDate('2026-00-10')).toBe(false);
    expect(validDate('2026-1-10')).toBe(false);
    expect(validDate('1800-01-01')).toBe(false);
  });

  test('IBAN, GLN, Belgian numbers and VAT numbers', () => {
    expect(validIban('NL91ABNA0417164300')).toBe(true);
    expect(validIban('NL91ABNA0417164301')).toBe(false);
    expect(validIban('nl91abna0417164300')).toBe(false);
    expect(validGln('4012345000009')).toBe(true);
    expect(validGln('4012345000008')).toBe(false);
    expect(validGln('401234500000')).toBe(false);
    expect(validBelgian('0123456749')).toBe(true);
    expect(validBelgian('0123456748')).toBe(false);
    expect(validVat('BE0123456749')).toBe(true);
    expect(validVat('LU12345613')).toBe(true);
    expect(validVat('LU12345614')).toBe(false);
    expect(validVat('FR12345678901')).toBe(true);
    expect(validVat('ZZ12345678')).toBe(false);
  });
});

describe('a rule that can not run', () => {
  test('makes the answer unchecked and never ready', () => {
    const broken: Rule = {
      id: 'broken',
      run: () => {
        throw new Error('boom');
      },
    };
    const outcome = check(base(), [...rules, broken]);
    expect(outcome.status).toBe('unchecked');
    if (outcome.status === 'unchecked') {
      expect(outcome.failed).toEqual(['broken']);
    }
  });

  test('keeps the issues of the rules that did run', () => {
    const broken: Rule = {
      id: 'broken',
      run: () => {
        throw new Error('boom');
      },
    };
    const form = base();
    form.number = '';
    const outcome = check(form, [...rules, broken]);
    expect(outcome.status).toBe('unchecked');
    if (outcome.status === 'unchecked') {
      expect(outcome.issues.map((issue) => issue.rule)).toContain('BR-02');
    }
  });

  test('every shipped rule runs on garbage without throwing', () => {
    const form = base();
    form.lines = [
      {
        ...blankLine(),
        name: '\u0000',
        quantity: '\u0000',
        price: '9'.repeat(40),
        discountKind: 'percent',
        discount: 'x',
        category: 'S',
        rate: '',
      },
    ];
    form.seller.vat = '\u0000';
    expect(check(form).status).toBe('fix');
  });
});
