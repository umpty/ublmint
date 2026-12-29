import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import {
  add,
  compare,
  dec,
  fixed,
  grouped,
  isZero,
  mul,
  parse,
  percent,
  plain,
  round,
  sub,
} from '../../src/decimal.ts';

function value(text: string, scale = 4) {
  const found = parse(text, scale);
  if (typeof found === 'string') {
    throw new Error(`${text}: ${found}`);
  }
  return found;
}

describe('parse', () => {
  test.each([
    ['12', 12n, 0],
    ['12.50', 125n, 1],
    ['0,125', 125n, 3],
    ['007.5', 75n, 1],
    ['  3 ', 3n, 0],
  ])('reads %s', (text, n, s) => {
    expect(parse(text, 4)).toEqual(dec(n, s));
  });

  test.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['-1', 'negative'],
    ['\u22121', 'negative'],
    ['1e3', 'format'],
    ['1.2.3', 'format'],
    ['1,250.00', 'format'],
    ['1 250', 'format'],
    ['.5', 'format'],
    ['5.', 'format'],
    ['\u0663', 'format'],
    ['1.23456', 'scale'],
    ['1234567890123', 'size'],
  ])('refuses %j as %s', (text, fault) => {
    expect(parse(text, 4)).toBe(fault);
  });

  test('trailing zeros do not count as decimals', () => {
    expect(parse('1.5000', 2)).toEqual(dec(15n, 1));
    expect(parse('1.500', 2)).toEqual(dec(15n, 1));
  });
});

describe('arithmetic', () => {
  test('rounds half away from zero, also for negative numbers', () => {
    expect(round(value('0.125'), 2)).toEqual(dec(13n, 2));
    expect(round(value('0.124'), 2)).toEqual(dec(12n, 2));
    expect(round(dec(-125n, 3), 2)).toEqual(dec(-13n, 2));
    expect(round(dec(-124n, 3), 2)).toEqual(dec(-12n, 2));
    expect(round(value('2'), 2)).toEqual(dec(200n, 2));
  });

  test('a rate of 21 percent on 0.05 is 0.01, on 0.02 is 0', () => {
    expect(percent(value('0.05'), value('21'), 2)).toEqual(dec(1n, 2));
    expect(percent(value('0.02'), value('21'), 2)).toEqual(dec(0n, 2));
  });

  test('prints without floating point', () => {
    expect(fixed(dec(5n, 2), 2)).toBe('0.05');
    expect(fixed(dec(-5n, 2), 2)).toBe('-0.05');
    expect(fixed(dec(7n, 0), 0)).toBe('7');
    expect(plain(value('12.5000'))).toBe('12.5');
    expect(plain(value('100'))).toBe('100');
    expect(grouped(value('1234567.5'), 2)).toBe('1,234,567.50');
    expect(grouped(dec(-123456n, 2), 2)).toBe('-1,234.56');
    expect(grouped(value('12'), 0)).toBe('12');
  });

  test('compares and subtracts across scales', () => {
    expect(compare(value('1.50'), value('1.5'))).toBe(0);
    expect(compare(value('1.4'), value('1.5'))).toBe(-1);
    expect(compare(value('2'), value('1.5'))).toBe(1);
    expect(sub(value('1'), value('0.25'))).toEqual(dec(75n, 2));
    expect(isZero(value('0.000'))).toBe(true);
  });

  test('addition and multiplication agree with integers', async () => {
    await fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 12n }),
        fc.integer({ min: 0, max: 4 }),
        fc.bigInt({ min: 0n, max: 10n ** 12n }),
        fc.integer({ min: 0, max: 4 }),
        (a, sa, b, sb) => {
          const x = dec(a, sa);
          const y = dec(b, sb);
          const scale = sa + sb;
          expect(mul(x, y)).toEqual(dec(a * b, scale));
          const common = Math.max(sa, sb);
          const left = a * 10n ** BigInt(common - sa);
          const right = b * 10n ** BigInt(common - sb);
          expect(add(x, y)).toEqual(dec(left + right, common));
        },
      ),
      { numRuns: 500 },
    );
  });

  test('rounding to cents is the nearest cent, ties up', async () => {
    await fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 14n }),
        fc.integer({ min: 2, max: 8 }),
        (n, s) => {
          const rounded = round(dec(n, s), 2);
          const scale = 10n ** BigInt(s - 2);
          const twice = (n % scale) * 2n;
          const expected = n / scale + (twice >= scale ? 1n : 0n);
          expect(rounded.n).toBe(expected);
        },
      ),
      { numRuns: 500 },
    );
  });
});
