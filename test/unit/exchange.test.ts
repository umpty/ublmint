import { describe, expect, test } from 'vitest';
import { check } from '../../src/checks.ts';
import { readSellerFile, readXml, sellerToFile, startFrom } from '../../src/exchange.ts';
import { blankForm, type Form, normalise } from '../../src/model.ts';
import { toXml } from '../../src/xml.ts';
import { fixtures } from '../support/fixtures.ts';
import { sampleForms, sampleWild } from '../support/generate.ts';

function made(form: Form): string {
  const outcome = check(form);
  if (outcome.status !== 'ready') {
    throw new Error('not ready');
  }
  return toXml(outcome.form);
}

describe('reading back its own XML', () => {
  test.each([0, 1, 2])('fixture %d comes back as it went in', (index) => {
    const form = fixtures()[index];
    if (form === undefined) {
      throw new Error('no fixture');
    }
    const result = readXml(made(form));
    if (!('value' in result)) {
      throw new Error(result.refusal);
    }
    expect(result.value.seller).toEqual(normalise(form).seller);
    expect(result.value.buyer).toEqual(normalise(form).buyer);
    expect(result.value.kind).toBe(form.kind);
    expect(result.value.lines).toHaveLength(form.lines.length);
    expect(made(result.value)).toBe(made(form));
  });

  test('everything the generator makes comes back identical', async () => {
    const forms = await sampleForms(400, 7);
    let count = 0;
    for (const form of forms) {
      const outcome = check(form);
      if (outcome.status !== 'ready') {
        continue;
      }
      count += 1;
      const result = readXml(toXml(outcome.form));
      if (!('value' in result)) {
        throw new Error(result.refusal);
      }
      expect(made(result.value)).toBe(toXml(outcome.form));
    }
    expect(count).toBeGreaterThan(50);
  });

  test('everything the checks let through writes and reads back, also after random damage', async () => {
    const forms = await sampleWild(1500, 11);
    let count = 0;
    for (const form of forms) {
      const outcome = check(form);
      if (outcome.status !== 'ready') {
        continue;
      }
      count += 1;
      const xml = toXml(outcome.form);
      const result = readXml(xml);
      if (!('value' in result)) {
        throw new Error(`${result.refusal}: ${JSON.stringify(form)}`);
      }
      expect(made(result.value)).toBe(xml);
    }
    expect(count).toBeGreaterThan(20);
  });

  test('text with markup characters, quotes and other scripts comes back the same', () => {
    const form = structuredClone(fixtures()[0] ?? blankForm());
    form.seller.name = 'Fennel & Sons <BV> "Works" \'x\'';
    form.note = 'Zażółć gęślą jaźń\nLine two: 5 < 6 & 7 > 3 😀';
    const result = readXml(made(form));
    expect('value' in result && result.value.seller.name).toBe(form.seller.name);
    expect('value' in result && result.value.note).toBe(form.note);
  });

  test('a start for the next invoice has no number, dates or references to the old one', () => {
    const form = fixtures()[1];
    if (form === undefined) {
      throw new Error('no fixture');
    }
    const next = startFrom(form);
    expect([next.number, next.issueDate, next.dueDate, next.paymentRef, next.credits]).toEqual([
      '',
      '',
      '',
      '',
      '',
    ]);
    expect(next.seller).toEqual(form.seller);
    expect(next.lines).toEqual(form.lines);
  });

  const xml = (): string => made(fixtures()[0] ?? blankForm());
  const refused: [string, () => string][] = [
    ['an empty file', () => ''],
    ['text that is not XML', () => 'hello'],
    ['XML that is cut off', () => xml().slice(0, 600)],
    ['another XML document', () => '<?xml version="1.0"?><note>hi</note>'],
    [
      'a document type declaration',
      () => xml().replace('<Invoice', '<!DOCTYPE Invoice [<!ENTITY x "y">]>\n<Invoice'),
    ],
    [
      'an entity',
      () =>
        xml()
          .replace('<cbc:Note>', '<cbc:Note>&x;')
          .replace(
            '<cbc:DocumentCurrencyCode>',
            '<cbc:Note>&x;</cbc:Note><cbc:DocumentCurrencyCode>',
          ),
    ],
    [
      'an element it does not keep',
      () =>
        xml().replace(
          '<cbc:DocumentCurrencyCode>',
          '<cbc:AccountingCost>n/a</cbc:AccountingCost><cbc:DocumentCurrencyCode>',
        ),
    ],
    [
      'a changed amount',
      () =>
        xml().replace(
          '<cbc:PayableAmount currencyID="EUR">1549.29',
          '<cbc:PayableAmount currencyID="EUR">1549.30',
        ),
    ],
    ['an invoice of another namespace', () => xml().replace('Invoice-2', 'Invoice-3')],
    ['a file that is too large', () => ' '.repeat(2_000_001)],
    [
      'a note with a control character',
      () => xml().replace('<cbc:BuyerReference>PO-17', '<cbc:BuyerReference>PO-17&#1;'),
    ],
  ];
  test.each(refused)('refuses %s and says so', (_name, source) => {
    const result = readXml(source());
    expect('refusal' in result).toBe(true);
    if ('refusal' in result) {
      expect(result.refusal.length).toBeGreaterThan(10);
    }
  });

  test('accepts a byte order mark', () => {
    expect('value' in readXml(`\uFEFF${xml()}`)).toBe(true);
  });
});

describe('the seller file', () => {
  const form = fixtures()[0] ?? blankForm();

  test('keeps the seller and the way to pay', () => {
    const result = readSellerFile(sellerToFile(form));
    expect('value' in result && result.value).toEqual({
      seller: form.seller,
      iban: form.iban,
      terms: form.terms,
    });
  });

  const bad: [string, string][] = [
    ['an empty file', ''],
    ['text', 'hello'],
    ['a list', '[]'],
    ['another kind of file', '{"ublmint":"buyer","version":1}'],
    [
      'a newer version',
      JSON.stringify({ ublmint: 'seller', version: 2, seller: form.seller, iban: '', terms: '' }),
    ],
    [
      'a seller with a missing field',
      JSON.stringify({ ublmint: 'seller', version: 1, seller: { name: 'x' }, iban: '', terms: '' }),
    ],
    [
      'a seller with another field',
      JSON.stringify({
        ublmint: 'seller',
        version: 1,
        seller: { ...form.seller, extra: 'x' },
        iban: '',
        terms: '',
      }),
    ],
    [
      'a field that is not text',
      JSON.stringify({
        ublmint: 'seller',
        version: 1,
        seller: { ...form.seller, name: 5 },
        iban: '',
        terms: '',
      }),
    ],
    [
      'an IBAN that is not text',
      JSON.stringify({ ublmint: 'seller', version: 1, seller: form.seller, iban: 5, terms: '' }),
    ],
    ['too much', ' '.repeat(20_001)],
  ];
  test.each(bad)('refuses %s', (_name, source) => {
    expect('refusal' in readSellerFile(source)).toBe(true);
  });
});
