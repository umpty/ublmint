import { describe, expect, test } from 'vitest';
import { check, type Issue } from '../../src/checks.ts';
import { dec, grouped, marksOf, parse, readings, unambiguous } from '../../src/decimal.ts';
import { eas, easVersion } from '../../src/eas.ts';
import { readSellerFile, readXml, sellerToFile } from '../../src/exchange.ts';
import { blankForm, blankLine, type Form, normalise } from '../../src/model.ts';
import {
  addressFromVat,
  nationalSchemes,
  schemeOf,
  schemes,
  schemesFor,
  splitPrefixed,
  tidyIdentifier,
  tidyVat,
} from '../../src/schemes.ts';
import { renderSheet } from '../../src/sheet.ts';
import { toXml } from '../../src/xml.ts';
import { fixtures } from '../support/fixtures.ts';

function base(index = 0): Form {
  const found = fixtures()[index];
  if (found === undefined) {
    throw new Error('no fixture');
  }
  return structuredClone(found);
}

function issues(form: Form): Issue[] {
  const outcome = check(form);
  return outcome.status === 'fix' ? [...outcome.issues] : [];
}

function made(form: Form): string {
  const outcome = check(form);
  if (outcome.status !== 'ready') {
    throw new Error(`not ready: ${JSON.stringify(outcome)}`);
  }
  return toXml(outcome.form);
}

function sheetText(form: Form): string {
  const outcome = check(form);
  return renderSheet(outcome)
    .map((element) => element.textContent)
    .join('\n');
}

function priceOf(text: string): Form {
  const form = base();
  const line = form.lines[0];
  if (line) {
    line.price = text;
    line.quantity = '1';
    line.discountKind = 'none';
  }
  return form;
}

describe('1. an amount is never guessed', () => {
  test.each([
    ['1.250', ['1250', '1.25']],
    ['1,250', ['1250', '1.25']],
    ['1.000', ['1000', '1']],
    ['12.500', ['12500', '12.5']],
    ['999,999', ['999999', '999.9990']],
  ])('%s is refused and offers both readings', (text, choices) => {
    const found = issues(priceOf(text)).find((issue) => issue.field === 'line-0-price');
    expect(found?.choices).toEqual(choices);
    expect(found?.message).toContain(text);
    expect(readings(text, 4)).toEqual(choices);
  });

  test('a rate, a discount and a quantity are not guessed either', () => {
    const form = base();
    const line = form.lines[0];
    if (line) {
      line.quantity = '1.500';
      line.discountKind = 'amount';
      line.discount = '1.500';
      line.rate = '5.500';
    }
    const found = issues(form);
    for (const field of ['line-0-quantity', 'line-0-discount', 'line-0-rate']) {
      expect(found.find((issue) => issue.field === field)?.choices?.length, field).toBeGreaterThan(
        0,
      );
    }
  });

  test('a discount of three decimals has only one reading', () => {
    expect(readings('1.259', 2)).toEqual(['1259']);
  });

  test.each([
    ['1.250,00', 125000n, 2],
    ['1,250.00', 125000n, 2],
    ['1.250.000', 1250000n, 0],
    ['1,250,000', 1250000n, 0],
    ['1.250.000,5', 12500005n, 1],
    ['0.250', 25n, 2],
    ['0,250', 25n, 2],
    ['1234.567', 1234567n, 3],
    ['12,5', 125n, 1],
    ['1.2590', 12590n, 4],
    ['1250', 1250n, 0],
  ])('%s is read as one thing', (text, n, s) => {
    const value = parse(text, 4);
    expect(typeof value === 'string' ? value : { n: value.n, s: value.s }).toEqual(
      typeof value === 'string'
        ? ''
        : dec(n, s).s === value.s
          ? dec(n, s)
          : { n: value.n, s: value.s },
    );
    if (typeof value !== 'string') {
      expect(Number(value.n) / 10 ** value.s).toBe(Number(n) / 10 ** s);
    }
  });

  test.each(['1.2.3', '1,2,3', '12,50.00', '1.250,00,0', '1 250', '1..5', '.5', '1.', '1e3'])(
    '%s is not a number',
    (text) => {
      expect(parse(text, 4)).toBe('format');
    },
  );

  test('a file reads back the amounts that it holds', () => {
    const form = base();
    const line = form.lines[0];
    if (line) {
      line.quantity = '123.4560';
      line.price = '1.2590';
    }
    const xml = made(form);
    expect(xml).toContain('>123.456<');
    const read = readXml(xml);
    expect('value' in read && read.value.lines[0]?.quantity).toBe('123.4560');
    expect(unambiguous('123.456')).toBe('123.4560');
    expect(unambiguous('12.5')).toBe('12.5');
  });

  test('the marks of a language', () => {
    expect(marksOf('nl-NL')).toEqual({ group: '.', decimal: ',' });
    expect(marksOf('en-US')).toEqual({ group: ',', decimal: '.' });
    expect(grouped(dec(125050n, 2), 2, marksOf('nl-NL'))).toBe('1.250,50');
    expect(grouped(dec(125050n, 2), 2)).toBe('1,250.50');
  });
});

describe('2. what is in the file is in the form', () => {
  test('terms and a due date of a credit note are not written, not checked and not printed', () => {
    const form = base(1);
    form.dueDate = '2020-01-01';
    form.terms = 'Net 30 days';
    const outcome = check(form);
    expect(outcome.status).toBe('ready');
    const xml = made(form);
    expect(xml).not.toContain('PaymentTerms');
    expect(xml).not.toContain('Net 30');
    expect(sheetText(form)).not.toContain('2020-01-01');
    expect(sheetText(form)).not.toContain('Net 30');
    expect(normalise(form).dueDate).toBe('');
  });

  test('the credited invoice of an invoice is not written', () => {
    const form = base();
    form.credits = '2026-000';
    expect(made(form)).not.toContain('BillingReference');
    expect(normalise(form).credits).toBe('');
  });
});

describe('3. the print is the invoice', () => {
  const form = base();
  form.orderRef = 'ORD 5';
  form.seller.contact = 'Sam Rowan';
  form.lines = [
    { ...blankLine(), name: 'Consulting', quantity: '12.5', unit: 'HUR', price: '100' },
    {
      ...blankLine(),
      name: 'Manual',
      quantity: '3',
      price: '12.50',
      category: 'S',
      rate: '9',
      discountKind: 'percent',
      discount: '10',
    },
    { ...blankLine(), name: 'Training', quantity: '1', price: '480', category: 'E', rate: '0' },
  ];
  form.reasonE = 'Exempt under article 15';

  test('has the references, the units in words and the registration with its scheme', () => {
    const text = sheetText(form);
    for (const wanted of [
      'Buyer reference: PO-17',
      'Order number: ORD 5',
      'Sam Rowan',
      '12.5 hour',
      '3 piece',
      'KvK number 12345678',
      'Netherlands',
      'Germany',
    ]) {
      expect(text, wanted).toContain(wanted);
    }
    expect(text).not.toMatch(/\bHUR\b|\bC62\b|0106 /);
  });

  test('has the taxable amount per rate and words for the categories', () => {
    const text = sheetText(form);
    expect(text).toContain('Taxable amount');
    expect(text).toContain('1,250.00 EUR');
    expect(text).toContain('33.75 EUR');
    expect(text).toContain('480.00 EUR');
    expect(text).toContain('Exempt: Exempt under article 15');
    expect(text).not.toMatch(/VAT E\b/);
  });

  test('has the payment reference that the file gets by itself', () => {
    expect(sheetText(form)).toContain('Payment reference: 2026-001');
    const own = structuredClone(form);
    own.paymentRef = 'RF18 5390';
    expect(sheetText(own)).toContain('Payment reference: RF18 5390');
    expect(made(form)).toContain('<cbc:PaymentID>2026-001</cbc:PaymentID>');
  });

  test('a credit note names the credited invoice and what it credits', () => {
    const credit = base(1);
    const text = sheetText(credit);
    expect(text).toContain('Credit note CN-2026-001');
    expect(text).toContain('Credits invoice: 2026-001');
    expect(text).toContain('To credit');
  });

  test('says that it is not ready, and nothing else', () => {
    expect(sheetText(blankForm())).toBe('Not ready');
  });

  test('every value of the form is on the sheet, for an invoice and for a credit note', () => {
    for (const index of [0, 1]) {
      const subject = base(index);
      subject.buyerRef = 'BR-77';
      subject.seller.name = 'Alder Seller BV';
      subject.buyer.name = 'Birch Buyer GmbH';
      subject.iban = 'NL91ABNA0417164300';
      const text = sheetText(subject);
      const normal = normalise(subject);
      const wanted = [
        normal.number,
        normal.issueDate,
        normal.buyerRef,
        normal.seller.name,
        normal.buyer.name,
        normal.seller.street,
        normal.buyer.city,
        normal.seller.vat,
        normal.buyer.vat,
        normal.iban,
        ...normal.lines.map((line) => line.name),
        ...(normal.dueDate === '' ? [] : [normal.dueDate]),
      ];
      for (const value of wanted) {
        expect(text, value).toContain(value);
      }
      expect(text.indexOf('Alder Seller BV')).toBeLessThan(text.indexOf('Birch Buyer GmbH'));
      expect(text.split('Alder Seller BV')).toHaveLength(2);
    }
  });

  test('amounts are written with the marks of the language', () => {
    const text = renderSheet(check(form), marksOf('nl-NL'))
      .map((element) => element.textContent)
      .join('\n');
    expect(text).toContain('1.250,00 EUR');
  });

  test('the line amount before the discount is not the line amount', () => {
    const text = sheetText(form);
    expect(text).not.toContain('37.50');
    expect(text).toContain('33.75');
    expect(text).toContain('10%');
  });
});

describe('4. Germany and the other addresses', () => {
  function german(): Form {
    const form = base();
    form.seller = {
      ...form.seller,
      country: 'DE',
      vat: 'DE123456788',
      scheme: '9930',
      endpoint: 'DE123456788',
      legalScheme: '',
      legalId: '',
      contact: 'Sam Rowan',
      phone: '+49 30 555 0100',
      email: 'billing@example.test',
    };
    form.buyerRef = 'REF 9';
    return form;
  }

  test('two German parties are made, with the contact, a buyer reference and an IBAN', () => {
    expect(check(german()).status).toBe('ready');
  });

  test.each([
    ['contact', (f: Form) => (f.seller.contact = ''), 'seller-contact'],
    ['phone', (f: Form) => (f.seller.phone = ''), 'seller-phone'],
    ['email', (f: Form) => (f.seller.email = ''), 'seller-email'],
    [
      'email with a dot next to the at sign',
      (f: Form) => (f.seller.email = 'a.@example.test'),
      'seller-email',
    ],
    ['buyer reference', (f: Form) => (f.buyerRef = ''), 'buyerRef'],
    ['IBAN', (f: Form) => (f.iban = ''), 'iban'],
    ['a hash in the terms', (f: Form) => (f.terms = 'Net 30 #SKONTO#'), 'terms'],
  ])('a German pair without %s is asked for it', (_name, change, field) => {
    const form = german();
    change(form);
    expect(issues(form).map((issue) => issue.field)).toContain(field);
  });

  test('not subject to VAT is refused between two German parties, for it has no rate', () => {
    const form = german();
    form.seller.vat = '';
    form.seller.legalScheme = '0088';
    form.seller.legalId = '4012345000009';
    form.buyer.vat = '';
    form.lines = [{ ...blankLine(), name: 'a', price: '1', category: 'O' }];
    const found = issues(form).filter((issue) => issue.refused);
    expect(found.map((issue) => issue.rule)).toContain('DE-R-014');
  });

  test('an order number is not a buyer reference between two German parties', () => {
    const form = german();
    form.buyerRef = '';
    form.orderRef = 'ORD 5';
    expect(issues(form).map((issue) => issue.rule)).toContain('DE-R-015');
  });

  test('a German government buyer with a Leitweg-ID', () => {
    const form = base();
    form.buyer = { ...form.buyer, scheme: '0204', endpoint: '04011000-1234512345-06' };
    expect(check(form).status).toBe('ready');
    expect(
      check({ ...form, buyer: { ...form.buyer, endpoint: '0401 1000 1234512345 06' } }).status,
    ).not.toBe('ready');
  });

  test('French addresses of the newer kinds', () => {
    for (const [scheme, endpoint] of [
      ['0225', '315143296-CHORUS-01'],
      ['0002', '784 301 772'],
      ['0009', '31514329600021'],
    ]) {
      const form = base();
      form.buyer = {
        ...form.buyer,
        country: 'FR',
        vat: 'FR12345678901',
        scheme: scheme ?? '',
        endpoint: endpoint ?? '',
      };
      expect(check(form).status, `${scheme} ${endpoint}`).toBe('ready');
    }
  });

  test('every country has an address of its own, and every code is in the official list', () => {
    expect(easVersion).toBe('3.1.0');
    const official = new Set(eas);
    expect(schemes.filter((entry) => !official.has(entry.code))).toEqual([]);
    for (const [country, codes] of Object.entries(nationalSchemes)) {
      expect(codes.length, country).toBeGreaterThan(0);
      for (const code of codes) {
        expect(schemeOf(code), `${country} ${code}`).toBeDefined();
      }
    }
    for (const country of ['AT', 'LU', 'IE', 'ES', 'PL', 'PT']) {
      expect(schemesFor(country)[0]?.code, country).toBe(nationalSchemes[country]?.[0]);
    }
  });

  test('an Austrian, a Luxembourg and an Irish customer can be addressed', () => {
    for (const [country, scheme, id, vat] of [
      ['AT', '9914', 'ATU12345678', 'ATU12345678'],
      ['LU', '9938', 'LU12345613', 'LU12345613'],
      ['IE', '9935', 'IE1234567AB', 'IE1234567AB'],
    ]) {
      const form = base();
      form.buyer = {
        ...form.buyer,
        country: country ?? '',
        scheme: scheme ?? '',
        endpoint: id ?? '',
        vat: vat ?? '',
      };
      expect(check(form).status, country).toBe('ready');
    }
  });
});

describe('5. the own Peppol number', () => {
  const written: [string, string, string, string][] = [
    ['0208', '0123.456.749', '0123456749', 'address with dots'],
    ['0208', 'BE0123456749', '0123456749', 'enterprise number with the country'],
    ['9925', '0123.456.749', 'BE0123456749', 'VAT address without the country'],
    ['9944', 'nl123456782b01', 'NL123456782B01', 'lower case'],
    ['0190', '0000 0001 2345 6789 0000', '00000001234567890000', 'OIN with spaces'],
    ['0106', ' 1234-5678 ', '12345678', 'KvK with dashes'],
  ];
  test.each(written)('under %s, %s is understood as %s (%s)', (scheme, text, wanted) => {
    expect(tidyIdentifier(scheme, text)).toBe(wanted);
  });

  test('the scheme in front of the number takes the place of the scheme', () => {
    expect(splitPrefixed('0106:87654321')).toEqual({ scheme: '0106', id: '87654321' });
    expect(splitPrefixed('87654321')).toBeUndefined();
    expect(splitPrefixed('9999:1')).toBeUndefined();
    const form = base();
    form.buyer = { ...form.buyer, country: 'NL', vat: '', scheme: '', endpoint: '0106:87654321' };
    form.buyer.legalScheme = '0106';
    form.buyer.legalId = 'KvK 12345678'.replace('KvK ', '');
    expect(normalise(form).buyer.scheme).toBe('0106');
    expect(normalise(form).buyer.endpoint).toBe('87654321');
    expect(check(form).status).toBe('ready');
  });

  test('a scheme in front of the number wins over the chosen scheme', () => {
    const form = base();
    form.buyer = { ...form.buyer, scheme: '0106', endpoint: '9930:DE123456788' };
    expect(normalise(form).buyer.scheme).toBe('9930');
    expect(normalise(form).buyer.endpoint).toBe('DE123456788');
  });

  test('a VAT number without the country gets the country of the address, and loses its dots and spaces', () => {
    expect(tidyVat('0123.456.749', 'BE')).toBe('BE0123456749');
    expect(tidyVat('nl 1234.56.782 b01', 'NL')).toBe('NL123456782B01');
    expect(tidyVat('123456788', 'DE')).toBe('DE123456788');
    expect(tidyVat('12345678', 'AT')).toBe('ATU12345678');
    expect(tidyVat('XX123', 'NL')).toBe('XX123');
  });

  test('a Belgian seller writes everything the way people write it', () => {
    const form = base();
    form.seller = {
      ...form.seller,
      country: 'BE',
      vat: '0123.456.749',
      scheme: '0208',
      endpoint: '0123.456.749',
      legalScheme: '0208',
      legalId: '0123.456.749',
    };
    form.buyer = {
      ...form.buyer,
      country: 'NL',
      vat: '',
      scheme: '0106',
      endpoint: '12345678',
      legalScheme: '0106',
      legalId: 'KvK 12345678'.slice(4),
    };
    const outcome = check(form);
    expect(outcome.status).toBe('ready');
    expect(made(form)).toContain('BE0123456749');
  });

  test('the address follows from the VAT number or the registration number while it is empty', () => {
    expect(addressFromVat('NL123456782B01')).toEqual({ scheme: '9944', id: 'NL123456782B01' });
    expect(addressFromVat('BE0123456749')).toEqual({ scheme: '9925', id: 'BE0123456749' });
    expect(addressFromVat('XX1')).toBeUndefined();
  });

  test('the message says which form is wanted', () => {
    const form = base();
    form.buyer = { ...form.buyer, scheme: '0106', endpoint: '12' };
    const message = issues(form).find((issue) => issue.field === 'buyer-endpoint')?.message ?? '';
    expect(message).toContain('8 digits');
    form.buyer = { ...form.buyer, scheme: '0208', endpoint: '2123456749' };
    expect(issues(form).find((issue) => issue.field === 'buyer-endpoint')?.message).toContain(
      'starts with 0 or 1',
    );
  });
});

describe('6, 8, 11 and the small things', () => {
  test('a standard rate below one half of a percent is refused, one half is made', () => {
    const form = base();
    const line = form.lines[0];
    if (line) {
      line.rate = '0.4';
    }
    expect(issues(form).map((issue) => issue.rule)).toContain('BR-CO-17');
    if (line) {
      line.rate = '0.5';
    }
    expect(check(form).status).toBe('ready');
  });

  test('every message names its rule', () => {
    for (const issue of issues(blankForm())) {
      expect(issue.rule.length).toBeGreaterThan(1);
    }
  });

  test('invisible characters are taken out, not refused', () => {
    const form = base();
    form.seller.name = 'Fennel\u200b Works\u202e BV';
    form.note = 'a\u2066b';
    expect(check(form).status).toBe('ready');
    const xml = made(form);
    expect(xml).toContain('Fennel Works BV');
    expect(xml).toContain('<cbc:Note>ab</cbc:Note>');
  });

  test('the soft hyphen and the word joiner are taken out too, also from an opened seller file', () => {
    const form = base();
    form.seller.name = 'Fen\u00adnel\u2060 Works BV';
    expect(made(form)).toContain('Fennel Works BV');
    const file = sellerToFile({
      ...form,
      seller: { ...form.seller, name: 'Fen\u00adnel Works\u200b BV' },
    });
    const result = readSellerFile(file);
    expect('value' in result && result.value.seller.name).toBe('Fennel Works BV');
  });

  test('a seller file with a byte order mark is read', () => {
    const result = readSellerFile(`\uFEFF${sellerToFile(base())}`);
    expect('value' in result).toBe(true);
  });

  test('a seller without a VAT number but with a registration number is refused with a reason that can be followed', () => {
    const form = base();
    form.seller.vat = '';
    const found = issues(form).find((issue) => issue.field === 'seller-vat');
    expect(found?.refused).toBe(true);
    expect(found?.message).toContain('Not made');
  });
});
