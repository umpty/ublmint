import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { lineAmounts, totalsOf } from '../../src/calc.ts';
import { fixed } from '../../src/decimal.ts';
import type { LineForm } from '../../src/model.ts';
import { blankLine } from '../../src/model.ts';

/** An independent count: whole numbers and fractions as bigint pairs, nothing from src/decimal.ts. */
function cents(numerator: bigint, denominator: bigint): bigint {
  const scaled = numerator * 100n;
  const quotient = scaled / denominator;
  const rest = scaled % denominator;
  return rest * 2n >= denominator ? quotient + 1n : quotient;
}

type Spec = {
  quantity: bigint;
  quantityScale: number;
  price: bigint;
  priceScale: number;
  kind: 'none' | 'percent' | 'amount';
  percentHundredths: bigint;
  amountCents: bigint;
  rate: number;
};

const spec = fc.record({
  quantity: fc.bigInt({ min: 1n, max: 99_999_999n }),
  quantityScale: fc.integer({ min: 0, max: 4 }),
  price: fc.bigInt({ min: 0n, max: 99_999_999_999n }),
  priceScale: fc.integer({ min: 0, max: 4 }),
  kind: fc.constantFrom<Spec['kind'][]>('none', 'percent', 'amount'),
  percentHundredths: fc.bigInt({ min: 0n, max: 10_000n }),
  amountCents: fc.bigInt({ min: 0n, max: 1_000n }),
  rate: fc.constantFrom(0, 6, 9, 21),
});

function written(n: bigint, scale: number): string {
  if (scale === 3) {
    return written(n * 10n, 4);
  }
  const digits = n.toString().padStart(scale + 1, '0');
  return scale === 0 ? digits : `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}

function toLine(item: Spec): LineForm {
  const hundredths = written(item.percentHundredths, 2);
  return {
    ...blankLine(),
    name: 'x',
    quantity: written(item.quantity, item.quantityScale),
    price: written(item.price, item.priceScale),
    discountKind: item.kind,
    discount:
      item.kind === 'percent'
        ? hundredths
        : item.kind === 'amount'
          ? written(item.amountCents, 2)
          : '',
    category: item.rate === 0 ? 'Z' : 'S',
    rate: String(item.rate),
  };
}

function expectedNet(item: Spec): bigint | undefined {
  const gross = cents(
    item.quantity * item.price,
    10n ** BigInt(item.quantityScale + item.priceScale),
  );
  let allowance = 0n;
  if (item.kind === 'percent') {
    allowance = (gross * item.percentHundredths * 2n + 10_000n) / (2n * 10_000n);
  } else if (item.kind === 'amount') {
    allowance = item.amountCents;
    if (allowance > gross) {
      return undefined;
    }
  }
  return gross - allowance;
}

test('line amounts and totals agree with an independent count over thousands of invoices', async () => {
  await fc.assert(
    fc.property(fc.array(spec, { minLength: 1, maxLength: 8 }), (items) => {
      const nets = items.map(expectedNet);
      if (nets.some((net) => net === undefined)) {
        return;
      }
      const amounts = items.map((item) => lineAmounts(toLine(item)));
      expect(amounts.every((amount) => amount !== undefined)).toBe(true);
      const usable = amounts.flatMap((amount) => (amount === undefined ? [] : [amount]));
      usable.forEach((amount, index) => {
        expect(fixed(amount.net, 2)).toBe(written(nets[index] ?? 0n, 2));
      });
      const totals = totalsOf(usable);
      const lines = nets.reduce<bigint>((sum, net) => sum + (net ?? 0n), 0n);
      expect(fixed(totals.lines, 2)).toBe(written(lines, 2));
      let tax = 0n;
      for (const rate of [0, 6, 9, 21]) {
        const base = items.reduce(
          (sum, item, index) => (item.rate === rate ? sum + (nets[index] ?? 0n) : sum),
          0n,
        );
        tax += (base * BigInt(rate) * 2n + 100n) / 200n;
      }
      expect(fixed(totals.tax, 2)).toBe(written(tax, 2));
      expect(fixed(totals.payable, 2)).toBe(written(lines + tax, 2));
      expect(totals.breakdown.length).toBeLessThanOrEqual(4);
    }),
    { numRuns: 3000 },
  );
});

test('a discount of more than the line is not a line', () => {
  expect(
    lineAmounts({
      ...blankLine(),
      name: 'x',
      quantity: '1',
      price: '10',
      discountKind: 'amount',
      discount: '10.01',
    }),
  ).toBeUndefined();
  expect(
    lineAmounts({
      ...blankLine(),
      name: 'x',
      quantity: '1',
      price: '10',
      discountKind: 'percent',
      discount: '100.01',
    }),
  ).toBeUndefined();
  expect(
    lineAmounts({
      ...blankLine(),
      name: 'x',
      quantity: '1',
      price: '10',
      discountKind: 'percent',
      discount: 'abc',
    }),
  ).toBeUndefined();
  expect(
    lineAmounts({ ...blankLine(), name: 'x', quantity: '1', price: '10', rate: 'abc' }),
  ).toBeUndefined();
  expect(lineAmounts({ ...blankLine(), name: 'x', quantity: '', price: '10' })).toBeUndefined();
});

test('the known hard cases', () => {
  const one = lineAmounts({ ...blankLine(), name: 'x', quantity: '3', price: '0.335', rate: '21' });
  expect(fixed(one?.net ?? { n: 0n, s: 0 }, 2)).toBe('1.01');
  const sums = totalsOf([
    ...[1, 2, 3]
      .map(() =>
        lineAmounts({ ...blankLine(), name: 'x', quantity: '1', price: '0.10', rate: '21' }),
      )
      .flatMap((item) => (item === undefined ? [] : [item])),
  ]);
  expect(fixed(sums.tax, 2)).toBe('0.06');
  expect(fixed(sums.payable, 2)).toBe('0.36');
});
