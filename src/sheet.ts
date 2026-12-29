import { lineAmounts, totalsOf } from './calc.ts';
import type { Outcome } from './checks.ts';
import { categories, countries, units } from './codes.ts';
import { type Dec, grouped, type Marks, plain } from './decimal.ts';
import { h } from './dom.ts';
import type { LineForm, PartyForm } from './model.ts';
import { reasonOf } from './model.ts';
import { schemeOf } from './schemes.ts';

const english: Marks = { group: ',', decimal: '.' };

function schemeLine(label: string, scheme: string, id: string): string {
  return `${label}: ${schemeOf(scheme)?.label ?? scheme} ${id}`;
}

function block(title: string, party: PartyForm): HTMLElement {
  const country = countries.find((entry) => entry.code === party.country)?.label ?? party.country;
  const lines = [
    party.name,
    party.street,
    `${party.postcode} ${party.city}`.trim(),
    country,
    party.vat === '' ? '' : `VAT ${party.vat}`,
    party.legalId === '' ? '' : schemeLine('Registration', party.legalScheme, party.legalId),
    schemeLine('Peppol address', party.scheme, party.endpoint),
    party.contact,
    party.email,
    party.phone,
  ].filter((line) => line !== '');
  return h('section', {}, h('h2', {}, title), ...lines.map((line) => h('p', {}, line)));
}

function categoryWords(category: string, rate: string): string {
  if (category === 'S') {
    return `VAT ${rate}%`;
  }
  return categories.find((entry) => entry.code === category)?.label ?? category;
}

function discountWords(line: LineForm, marks: Marks, amount: Dec | undefined): string {
  if (line.discountKind === 'none' || amount === undefined) {
    return '';
  }
  return line.discountKind === 'percent' ? `${line.discount}%` : grouped(amount, 2, marks);
}

function row(label: string, value: string, strong = false): HTMLElement {
  return h('div', { 'data-strong': strong }, h('dt', {}, label), h('dd', {}, value));
}

/** The page that is printed: the invoice as a bookkeeper gets it. Empty but for a word when the form is not ready. */
export function renderSheet(outcome: Outcome, marks: Marks = english): HTMLElement[] {
  if (outcome.status !== 'ready') {
    return [h('p', {}, 'Not ready')];
  }
  const ready = outcome.form;
  const credit = ready.kind === 'credit';
  const amounts = ready.lines.map((line) => lineAmounts(line));
  const usable = amounts.flatMap((item) => (item === undefined ? [] : [item]));
  const totals = totalsOf(usable);
  const money = (value: Dec): string => `${grouped(value, 2, marks)} ${ready.currency}`;
  const body = ready.lines.map((line, index) => {
    const own = amounts[index];
    const unit = units.find((entry) => entry.code === line.unit)?.label ?? line.unit;
    return h(
      'tr',
      {},
      h('td', {}, line.name),
      h('td', {}, own === undefined ? '' : `${grouped(own.quantity, 0, marks)} ${unit}`),
      h('td', {}, own === undefined ? '' : grouped(own.price, 2, marks)),
      h('td', {}, discountWords(line, marks, own?.allowance)),
      h('td', {}, categoryWords(line.category, plain(own?.rate ?? { n: 0n, s: 0 }))),
      h('td', {}, own === undefined ? '' : grouped(own.net, 2, marks)),
    );
  });
  const taxRows = totals.breakdown.map((part) =>
    h(
      'tr',
      {},
      h('td', {}, categoryWords(part.category, plain(part.rate))),
      h('td', {}, money(part.taxable)),
      h('td', {}, money(part.tax)),
    ),
  );
  const reasons = (['E', 'AE', 'O'] as const)
    .filter((code) => ready.lines.some((line) => line.category === code))
    .map((code) => h('p', {}, `${categoryWords(code, '')}: ${reasonOf(ready, code)}`));
  const references = [
    ready.buyerRef === '' ? '' : `Buyer reference: ${ready.buyerRef}`,
    ready.orderRef === '' ? '' : `Order number: ${ready.orderRef}`,
    ready.credits === '' ? '' : `Credits invoice: ${ready.credits}`,
  ].filter((line) => line !== '');
  const paying = [
    ready.iban === '' ? '' : `IBAN ${ready.iban}`,
    ready.iban === ''
      ? ''
      : `Payment reference: ${ready.paymentRef === '' ? ready.number : ready.paymentRef}`,
    ready.dueDate === '' ? '' : `Due date: ${ready.dueDate}`,
    ready.terms,
  ].filter((line) => line !== '');
  const title = `${credit ? 'Credit note' : 'Invoice'} ${ready.number}`;
  const parts: (HTMLElement | '')[] = [
    h('h1', {}, title),
    h('p', {}, `Date: ${ready.issueDate}`),
    h('div', { 'data-row': 'pair' }, block('Seller', ready.seller), block('Buyer', ready.buyer)),
    references.length === 0 ? '' : h('section', {}, ...references.map((line) => h('p', {}, line))),
    h(
      'table',
      { 'data-role': 'lines' },
      h(
        'thead',
        {},
        h(
          'tr',
          {},
          ...['Description', 'Quantity', 'Price', 'Discount', 'VAT', 'Amount'].map((label) =>
            h('th', {}, label),
          ),
        ),
      ),
      h('tbody', {}, ...body),
    ),
    h(
      'table',
      { 'data-role': 'vat' },
      h(
        'thead',
        {},
        h('tr', {}, ...['VAT', 'Taxable amount', 'VAT amount'].map((label) => h('th', {}, label))),
      ),
      h('tbody', {}, ...taxRows),
    ),
    ...reasons,
    h(
      'dl',
      { 'data-role': 'totals' },
      row('Total without VAT', money(totals.lines)),
      row('VAT', money(totals.tax)),
      row('Total with VAT', money(totals.gross)),
      row(credit ? 'To credit' : 'To pay', money(totals.payable), true),
    ),
    paying.length === 0
      ? ''
      : h('section', {}, h('h2', {}, 'Payment'), ...paying.map((line) => h('p', {}, line))),
    ready.note === '' ? '' : h('section', {}, h('h2', {}, 'Note'), h('p', {}, ready.note)),
  ];
  const content = parts.flatMap((item) => (item === '' ? [] : [item]));
  return [
    h(
      'table',
      { 'data-role': 'frame' },
      h('thead', {}, h('tr', {}, h('th', {}, title))),
      h('tbody', {}, h('tr', {}, h('td', {}, ...content))),
    ),
  ];
}
