import { expect, test } from 'vitest';
import { check } from '../../src/checks.ts';
import type { Form } from '../../src/model.ts';
import { toXml, xmlText } from '../../src/xml.ts';
import { fixtures } from '../support/fixtures.ts';

function made(form: Form): string {
  const outcome = check(form);
  if (outcome.status !== 'ready') {
    throw new Error(`not ready: ${JSON.stringify(outcome)}`);
  }
  return toXml(outcome.form);
}

function fixture(index: number): Form {
  const found = fixtures()[index];
  if (found === undefined) {
    throw new Error('no fixture');
  }
  return structuredClone(found);
}

test('the invoice has the order UBL asks for', () => {
  const xml = made(fixture(0));
  const order = [
    'CustomizationID',
    'ProfileID',
    '<cbc:ID>',
    'IssueDate',
    'DueDate',
    'InvoiceTypeCode',
    'DocumentCurrencyCode',
    'BuyerReference',
    'AccountingSupplierParty',
    'AccountingCustomerParty',
    'PaymentMeans',
    'TaxTotal',
    'LegalMonetaryTotal',
    'InvoiceLine',
  ];
  const places = order.map((name) => xml.indexOf(name));
  expect(places.every((place) => place >= 0)).toBe(true);
  expect([...places].sort((a, b) => a - b)).toEqual(places);
  expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<Invoice ')).toBe(true);
});

test('amounts are written with two decimals and the exact totals of the example', () => {
  const xml = made(fixture(0));
  expect(xml).toContain(
    '<cbc:LineExtensionAmount currencyID="EUR">1283.75</cbc:LineExtensionAmount>',
  );
  expect(xml).toContain('<cbc:TaxAmount currencyID="EUR">265.54</cbc:TaxAmount>');
  expect(xml).toContain('<cbc:PayableAmount currencyID="EUR">1549.29</cbc:PayableAmount>');
  expect(xml).toContain('<cbc:Percent>21</cbc:Percent>');
  expect(xml).toContain('<cbc:Percent>9</cbc:Percent>');
});

test('a discount in percent states its base and its factor', () => {
  const xml = made(fixture(0));
  expect(xml).toContain('<cbc:MultiplierFactorNumeric>10</cbc:MultiplierFactorNumeric>');
  expect(xml).toContain('<cbc:BaseAmount currencyID="EUR">37.50</cbc:BaseAmount>');
  expect(xml).toContain('<cbc:Amount currencyID="EUR">3.75</cbc:Amount>');
});

test('a credit note is a credit note with a reference to the invoice', () => {
  const xml = made(fixture(1));
  expect(xml).toContain('<CreditNote ');
  expect(xml).toContain('<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>');
  expect(xml).toContain('<cbc:CreditedQuantity unitCode="HUR">10</cbc:CreditedQuantity>');
  expect(xml).toContain('<cac:CreditNoteLine>');
  expect(xml).toContain('<cac:InvoiceDocumentReference>');
  expect(xml).not.toContain('DueDate');
});

test('text goes in as text', () => {
  const form = fixture(0);
  form.note = 'a < b & "c" > d';
  form.seller.name = 'Fennel </cbc:Name><x/> Works';
  const xml = made(form);
  expect(xml).toContain('<cbc:Note>a &lt; b &amp; &quot;c&quot; &gt; d</cbc:Note>');
  expect(xml).not.toContain('<x/>');
  expect(xmlText('&<>"')).toBe('&amp;&lt;&gt;&quot;');
});

test('empty parts are left out, because an empty element is refused by the rules', () => {
  const xml = made(fixture(0));
  expect(xml).not.toMatch(/<cbc:\w+><\/cbc:\w+>/);
  expect(xml).not.toContain('<cac:Contact>');
  expect(xml).not.toContain('OrderReference');
});

test('the writer refuses a line that has no amounts', () => {
  const form = fixture(0);
  const line = form.lines[0];
  if (line) {
    line.price = 'abc';
  }
  expect(() => toXml(form)).toThrow('without amounts');
});

test('exempt lines carry their reason on the breakdown, not on the line', () => {
  const xml = made(fixture(2));
  expect(xml).toContain('<cbc:TaxExemptionReason>Exempt under article 15</cbc:TaxExemptionReason>');
  expect(xml.match(/TaxExemptionReason>/g)).toHaveLength(2);
});

test('every field of the form is in the file where it belongs', () => {
  const form = fixture(0);
  form.buyerRef = 'BUYER-1';
  form.orderRef = 'ORDER-2';
  form.paymentRef = 'PAY-3';
  form.currency = 'GBP';
  form.note = 'NOTE-4';
  form.terms = 'TERMS-5';
  const xml = made(form);
  expect(xml).toContain('<cbc:BuyerReference>BUYER-1</cbc:BuyerReference>');
  expect(xml).toMatch(/<cac:OrderReference>\s*<cbc:ID>ORDER-2<\/cbc:ID>/);
  expect(xml).toContain('<cbc:PaymentID>PAY-3</cbc:PaymentID>');
  expect(xml).toContain('<cbc:Note>NOTE-4</cbc:Note>');
  expect(xml).toContain('<cbc:Note>TERMS-5</cbc:Note>');
  expect(xml.match(/currencyID="([A-Z]+)"/g)?.every((found) => found === 'currencyID="GBP"')).toBe(
    true,
  );
  expect(xml).not.toContain('currencyID="EUR"');
  expect(xml).toContain('<cbc:DocumentCurrencyCode>GBP</cbc:DocumentCurrencyCode>');
  const seller = xml.indexOf('<cac:AccountingSupplierParty>');
  const buyer = xml.indexOf('<cac:AccountingCustomerParty>');
  expect(xml.indexOf('Fennel Works BV')).toBeGreaterThan(seller);
  expect(xml.indexOf('Fennel Works BV')).toBeLessThan(buyer);
  expect(xml.indexOf('Harbor Test GmbH')).toBeGreaterThan(buyer);
});
