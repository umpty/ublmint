import type { Category } from './codes.ts';
import { add, compare, type Dec, dec, mul, parse, percent, round, sub } from './decimal.ts';
import type { Form } from './model.ts';

export type LineAmounts = {
  readonly quantity: Dec;
  readonly price: Dec;
  readonly gross: Dec;
  readonly percentOff: Dec | undefined;
  readonly allowance: Dec;
  readonly net: Dec;
  readonly category: Category;
  readonly rate: Dec;
};

type Breakdown = {
  readonly category: Category;
  readonly rate: Dec;
  readonly taxable: Dec;
  readonly tax: Dec;
};

export type Totals = {
  readonly lines: Dec;
  readonly breakdown: readonly Breakdown[];
  readonly tax: Dec;
  readonly gross: Dec;
  readonly payable: Dec;
};

const zero = dec(0n, 2);

function read(text: string, scale: number): Dec | undefined {
  const value = parse(text, scale);
  return typeof value === 'string' ? undefined : value;
}

/** The amounts of one line, or undefined when anything in it is not a number the page can use. */
export function lineAmounts(line: Form['lines'][number]): LineAmounts | undefined {
  const quantity = read(line.quantity, 4);
  const price = read(line.price, 4);
  if (quantity === undefined || price === undefined) {
    return undefined;
  }
  const gross = round(mul(quantity, price), 2);
  let allowance = zero;
  let percentOff: Dec | undefined;
  if (line.discountKind === 'percent') {
    percentOff = read(line.discount, 2);
    if (percentOff === undefined || compare(percentOff, dec(100n)) > 0) {
      return undefined;
    }
    allowance = percent(gross, percentOff, 2);
  } else if (line.discountKind === 'amount') {
    const amount = read(line.discount, 2);
    if (amount === undefined || compare(amount, gross) > 0) {
      return undefined;
    }
    allowance = round(amount, 2);
  }
  const rate = line.category === 'S' ? read(line.rate, 2) : zero;
  if (rate === undefined) {
    return undefined;
  }
  return {
    quantity,
    price,
    gross,
    percentOff,
    allowance,
    net: sub(gross, allowance),
    category: line.category,
    rate,
  };
}

/** Totals from every line, or undefined when one line has no usable amounts. */
export function totalsOf(lines: readonly LineAmounts[]): Totals {
  const groups = new Map<string, { category: Category; rate: Dec; taxable: Dec }>();
  let sum = zero;
  for (const line of lines) {
    sum = add(sum, line.net);
    const key = `${line.category}:${line.rate.n}:${line.rate.s}`;
    const found = groups.get(key);
    groups.set(key, {
      category: line.category,
      rate: line.rate,
      taxable: add(found?.taxable ?? zero, line.net),
    });
  }
  const breakdown = [...groups.values()]
    .map((group) => ({ ...group, tax: percent(group.taxable, group.rate, 2) }))
    .sort((a, b) => a.category.localeCompare(b.category) || compare(a.rate, b.rate));
  const tax = breakdown.reduce((total, row) => add(total, row.tax), zero);
  const gross = add(sum, tax);
  return { lines: sum, breakdown, tax, gross, payable: gross };
}
