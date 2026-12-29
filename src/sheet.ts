import { lineAmounts, totalsOf } from './calc.ts';
import type { Outcome } from './checks.ts';
import { categories, countries, units } from './codes.ts';
import { type Dec, grouped, type Marks, plain } from './decimal.ts';
import { h } from './dom.ts';
import type { LineForm, PartyForm } from './model.ts';
import { reasonOf } from './model.ts';
import { schemeOf } from './schemes.ts';

/** What a sheet may hold, in pixels; lines are laid out in a hidden block of this width and measured. */
const pageLimit = 940;
const gaugeWidth = 718;

const english: Marks = { group: ',', decimal: '.' };

function schemeLine(label: string, scheme: string, id: string): string {
  return `${label}: ${schemeOf(scheme)?.label ?? scheme} ${id}`;
}

function partyLines(party: PartyForm): string[] {
  const country = countries.find((entry) => entry.code === party.country)?.label ?? party.country;
  return [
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
}

function block(title: string, party: PartyForm): HTMLElement {
  return h('section', {}, h('h2', {}, title), ...partyLines(party).map((line) => h('p', {}, line)));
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
  const makers = ready.lines.map((line, index) => (): HTMLElement => {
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
  const rowOf = (index: number): HTMLElement => makers[index]?.() ?? h('tr');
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
  const longest = Math.max(
    0,
    ...amounts.map((item) =>
      item === undefined
        ? 0
        : Math.max(
            grouped(item.net, 2, marks).length,
            grouped(item.price, 2, marks).length,
            grouped(item.quantity, 0, marks).length + 4,
          ),
    ),
  );
  const linesTable = (rows: HTMLElement[]): HTMLElement =>
    h(
      'table',
      { 'data-role': 'lines', 'data-wide': longest > 12 },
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
      h('tbody', {}, ...rows),
    );
  const wideMoney = money(totals.gross).length > 18 || money(totals.lines).length > 18;
  const makeTail = (): (HTMLElement | '')[] => [
    h(
      'table',
      { 'data-role': 'vat', 'data-wide': wideMoney },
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
      { 'data-role': 'totals', 'data-wide': wideMoney },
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
  const makeFirst = (): (HTMLElement | '')[] => [
    h('h1', {}, title),
    h('p', {}, `Date: ${ready.issueDate}`),
    h('div', { 'data-row': 'pair' }, block('Seller', ready.seller), block('Buyer', ready.buyer)),
    references.length === 0 ? '' : h('section', {}, ...references.map((line) => h('p', {}, line))),
  ];
  const kept = (items: (HTMLElement | '')[]): HTMLElement[] =>
    items.flatMap((item) => (item === '' ? [] : [item]));
  const heightOf = (element: Element): number =>
    element.getBoundingClientRect().height +
    (Number.parseFloat(getComputedStyle(element).marginBlockEnd) || 0);
  const sheetsOf = (chunks: number[][], counted: boolean): HTMLElement[] =>
    chunks.map((indexes, number) =>
      h(
        'section',
        { 'data-page': String(number + 1) },
        ...kept([
          h(
            'p',
            { 'data-role': 'head' },
            counted ? `${title}, page ${number + 1} of ${chunks.length}` : title,
          ),
          ...(number === 0 ? makeFirst() : []),
          indexes.length === 0 ? '' : linesTable(indexes.map(rowOf)),
          ...(number === chunks.length - 1 ? makeTail() : []),
        ]),
      ),
    );
  const gauge = (children: HTMLElement[]): HTMLElement => {
    const box = h('div', { class: 'sheet', 'data-gauge': true }, ...children);
    box.style.inlineSize = `${gaugeWidth}px`;
    document.body.append(box);
    return box;
  };
  const all = ready.lines.map((_line, index) => index);
  const probe = gauge([
    h(
      'section',
      { 'data-page': '1' },
      ...kept([
        h('p', { 'data-role': 'head' }, title),
        ...makeFirst(),
        linesTable(all.map(rowOf)),
        ...makeTail(),
      ]),
    ),
  ]);
  const part = (role: string): Element | null => probe.querySelector(`[data-role="${role}"]`);
  const section = probe.querySelector('section');
  const rows = [...probe.querySelectorAll('[data-role="lines"] tbody tr')].map(
    (item) => item.getBoundingClientRect().height,
  );
  const table = part('lines');
  const measurable = section !== null && table !== null && rows.every((height) => height > 0);
  if (!measurable) {
    probe.remove();
    return [h('div', { 'data-role': 'pages' }, ...sheetsOf([all], false))];
  }
  const [headPart = section, ...others] = section.children;
  const tableAt = others.indexOf(table);
  const headHeight = heightOf(headPart);
  const firstHeight = others.slice(0, tableAt).reduce((sum, item) => sum + heightOf(item), 0);
  const tableHeight = heightOf(table.querySelector('thead') ?? table);
  const tailHeight = others.slice(tableAt + 1).reduce((sum, item) => sum + heightOf(item), 0);
  probe.remove();

  const chunks: number[][] = [[]];
  let used = headHeight + firstHeight;
  rows.forEach((height, index) => {
    const current = chunks.at(-1) ?? [];
    const extra = current.length === 0 ? tableHeight : 0;
    if (used + extra + height > pageLimit && current.length > 0) {
      chunks.push([index]);
      used = headHeight + tableHeight + height;
    } else {
      current.push(index);
      used += extra + height;
    }
  });
  if (used + tailHeight > pageLimit) {
    chunks.push([]);
  }

  /** The sheets that were really made are measured once more; a sheet that is too full gives its last line to the next. */
  for (let round = 0; round < rows.length + 2; round += 1) {
    const made = sheetsOf(chunks, true);
    const check = gauge(made);
    const heights = made.map((sheet) => sheet.getBoundingClientRect().height);
    check.remove();
    const over = heights.findIndex(
      (height, at) => height > pageLimit && (chunks[at]?.length ?? 0) > 0,
    );
    const full = chunks[over] ?? [];
    const next = chunks[over + 1];
    if (over < 0) {
      break;
    }
    if (next === undefined) {
      chunks.push([]);
    } else if (full.length > 1) {
      next.unshift(full.pop() ?? 0);
    } else {
      break;
    }
  }
  return [h('div', { 'data-role': 'pages' }, ...sheetsOf(chunks, true))];
}
