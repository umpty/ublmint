import { lineAmounts, totalsOf } from './calc.ts';
import type { Outcome } from './checks.ts';
import { grouped, plain } from './decimal.ts';
import { h } from './dom.ts';
import type { Form, PartyForm } from './model.ts';
import { reasonOf } from './model.ts';

function block(title: string, party: PartyForm): HTMLElement {
  const lines = [
    party.name,
    party.street,
    `${party.postcode} ${party.city}`.trim(),
    party.country,
    party.vat === '' ? '' : `VAT ${party.vat}`,
    party.legalId === '' ? '' : `${party.legalScheme} ${party.legalId}`,
    party.email,
    party.phone,
  ].filter((line) => line !== '');
  return h('section', {}, h('h2', {}, title), ...lines.map((line) => h('p', {}, line)));
}

/** The page that is printed. It shows what the XML will say, and nothing when the form is not ready. */
export function renderSheet(form: Form, outcome: Outcome): HTMLElement[] {
  if (outcome.status !== 'ready') {
    return [];
  }
  const ready = outcome.form;
  const amounts = ready.lines.map((line) => lineAmounts(line));
  const usable = amounts.flatMap((item) => (item === undefined ? [] : [item]));
  const totals = totalsOf(usable);
  const money = (value: Parameters<typeof grouped>[0]): string =>
    `${grouped(value, 2)} ${ready.currency}`;
  const body = ready.lines.map((line, index) => {
    const own = amounts[index];
    return h(
      'tr',
      {},
      h('td', {}, line.name),
      h('td', {}, `${plain(own?.quantity ?? { n: 0n, s: 0 })} ${line.unit}`),
      h('td', {}, plain(own?.price ?? { n: 0n, s: 0 })),
      h(
        'td',
        {},
        line.discountKind === 'none'
          ? ''
          : line.discountKind === 'percent'
            ? `${line.discount}%`
            : line.discount,
      ),
      h('td', {}, line.category === 'S' ? `${line.rate}%` : line.category),
      h('td', {}, own === undefined ? '' : grouped(own.net, 2)),
    );
  });
  const reasons = (['E', 'AE', 'O'] as const)
    .filter((code) => ready.lines.some((line) => line.category === code))
    .map((code) => h('p', {}, `${code}: ${reasonOf(ready, code)}`));
  const parts: (HTMLElement | '')[] = [
    h('h1', {}, `${form.kind === 'credit' ? 'Credit note' : 'Invoice'} ${ready.number}`),
    h('p', {}, `${ready.issueDate}${ready.dueDate === '' ? '' : `, due ${ready.dueDate}`}`),
    h('div', { 'data-row': 'pair' }, block('Seller', ready.seller), block('Buyer', ready.buyer)),
    h(
      'table',
      {},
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
      'dl',
      {},
      h('div', {}, h('dt', {}, 'Total without VAT'), h('dd', {}, money(totals.lines))),
      ...totals.breakdown.map((part) =>
        h(
          'div',
          {},
          h('dt', {}, part.category === 'S' ? `VAT ${plain(part.rate)}%` : `VAT ${part.category}`),
          h('dd', {}, money(part.tax)),
        ),
      ),
      h(
        'div',
        {},
        h('dt', {}, ready.kind === 'credit' ? 'To credit' : 'To pay'),
        h('dd', {}, money(totals.payable)),
      ),
    ),
    ...reasons,
    ready.iban === ''
      ? ''
      : h(
          'p',
          {},
          `IBAN ${ready.iban}${ready.paymentRef === '' ? '' : `, reference ${ready.paymentRef}`}`,
        ),
    ready.terms === '' ? '' : h('p', {}, ready.terms),
    ready.note === '' ? '' : h('p', {}, ready.note),
  ];
  return parts.flatMap((item) => (item === '' ? [] : [item]));
}
