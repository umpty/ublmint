/** An exact decimal number: n / 10^s. No floating point anywhere. */
export type Dec = { readonly n: bigint; readonly s: number };

export type ParseFault = 'empty' | 'negative' | 'format' | 'scale' | 'size' | 'ambiguous';

const maxIntegerDigits = 12;

function ten(power: number): bigint {
  return 10n ** BigInt(power);
}

export function dec(n: bigint, s = 0): Dec {
  return { n, s };
}

type Split = { readonly whole: string; readonly fraction: string };

const grouping = /^\d{1,3}(?:[.,]\d{3})+$/;

/** Splits digits at the decimal mark. One mark with three digits after one to three digits can mean two things. */
function split(value: string): Split | 'ambiguous' | undefined {
  if (/^\d+$/.test(value)) {
    return { whole: value, fraction: '' };
  }
  const marks = new Set(value.match(/[.,]/g));
  if (marks.size === 2) {
    const decimal = value.match(/[.,]/g)?.at(-1) ?? '.';
    const at = value.lastIndexOf(decimal);
    const whole = value.slice(0, at);
    const fraction = value.slice(at + 1);
    const other = decimal === '.' ? ',' : '.';
    const clean =
      whole.split(decimal).length === 1 && grouping.test(whole) && !whole.includes(decimal);
    return clean && /^\d+$/.test(fraction) && whole.includes(other)
      ? { whole: whole.replaceAll(other, ''), fraction }
      : undefined;
  }
  if (marks.size !== 1) {
    return undefined;
  }
  const mark = [...marks][0] ?? '.';
  const parts = value.split(mark);
  if (parts.length > 2) {
    return grouping.test(value) ? { whole: parts.join(''), fraction: '' } : undefined;
  }
  const [whole = '', fraction = ''] = parts;
  if (!/^\d+$/.test(whole) || !/^\d+$/.test(fraction)) {
    return undefined;
  }
  return fraction.length === 3 && /^[1-9]\d{0,2}$/.test(whole) ? 'ambiguous' : { whole, fraction };
}

/**
 * Reads digits with a decimal mark, a point or a comma, and grouping marks of the other kind.
 * One mark with three digits after it, after at most three digits, can mean two things and is never guessed.
 */
export function parse(text: string, maxScale: number): Dec | ParseFault {
  const value = text.trim();
  if (value === '') {
    return 'empty';
  }
  if (/^[-\u2212]/.test(value)) {
    return 'negative';
  }
  if (!/^[\d.,]+$/.test(value)) {
    return 'format';
  }
  const found = split(value);
  if (found === undefined) {
    return 'format';
  }
  if (found === 'ambiguous') {
    return 'ambiguous';
  }
  const { whole, fraction } = found;
  if (whole.replace(/^0+(?=\d)/, '').length > maxIntegerDigits) {
    return 'size';
  }
  const kept = fraction.replace(/0+$/, '');
  if (kept.length > maxScale) {
    return 'scale';
  }
  return dec(BigInt(whole + kept), kept.length);
}

/** The two things that an ambiguous number can mean, each written so that it can only mean one. */
export function readings(text: string, maxScale: number): string[] {
  const value = text.trim();
  if (split(value) !== 'ambiguous') {
    return [];
  }
  const [whole = '', fraction = ''] = value.split(/[.,]/);
  const decimals = fraction.replace(/0+$/, '');
  const result = [`${whole}${fraction}`];
  if (decimals.length <= maxScale) {
    result.push(
      decimals.length === 3
        ? `${whole}.${decimals}0`
        : decimals === ''
          ? whole
          : `${whole}.${decimals}`,
    );
  }
  return result;
}

/** A decimal as a file writes it, with a point, made safe to read again: three decimals get a fourth. */
export function unambiguous(text: string): string {
  return /^[1-9]\d{0,2}\.\d{3}$/.test(text) ? `${text}0` : text;
}

function widen(a: Dec, s: number): Dec {
  return a.s >= s ? a : dec(a.n * ten(s - a.s), s);
}

export function add(a: Dec, b: Dec): Dec {
  const s = Math.max(a.s, b.s);
  return dec(widen(a, s).n + widen(b, s).n, s);
}

export function sub(a: Dec, b: Dec): Dec {
  const s = Math.max(a.s, b.s);
  return dec(widen(a, s).n - widen(b, s).n, s);
}

export function mul(a: Dec, b: Dec): Dec {
  return dec(a.n * b.n, a.s + b.s);
}

/** Rounds half away from zero to s places. */
export function round(a: Dec, s: number): Dec {
  if (a.s <= s) {
    return widen(a, s);
  }
  const power = ten(a.s - s);
  let quotient = a.n / power;
  const rest = a.n % power;
  const twice = (rest < 0n ? -rest : rest) * 2n;
  if (twice >= power) {
    quotient += a.n < 0n ? -1n : 1n;
  }
  return dec(quotient, s);
}

/** a * percent / 100, rounded to s places. */
export function percent(a: Dec, rate: Dec, s: number): Dec {
  const product = mul(a, rate);
  return round(dec(product.n, product.s + 2), s);
}

export function compare(a: Dec, b: Dec): -1 | 0 | 1 {
  const s = Math.max(a.s, b.s);
  const left = widen(a, s).n;
  const right = widen(b, s).n;
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

export function isZero(a: Dec): boolean {
  return a.n === 0n;
}

/** Writes exactly s places. The value must already have no more. */
export function fixed(a: Dec, s: number): string {
  const r = round(a, s);
  const negative = r.n < 0n;
  const digits = (negative ? -r.n : r.n).toString().padStart(s + 1, '0');
  const whole = digits.slice(0, digits.length - s);
  const fraction = digits.slice(digits.length - s);
  return `${negative ? '-' : ''}${whole}${s > 0 ? `.${fraction}` : ''}`;
}

/** Writes the shortest exact form, without trailing zeros. */
export function plain(a: Dec): string {
  let n = a.n;
  let s = a.s;
  while (s > 0 && n % 10n === 0n) {
    n /= 10n;
    s -= 1;
  }
  return fixed(dec(n, s), s);
}

export type Marks = { readonly group: string; readonly decimal: string };

/** The marks a language writes numbers with. */
export function marksOf(locale: string): Marks {
  const parts = new Intl.NumberFormat(locale).formatToParts(1234567.5);
  return {
    group: parts.find((part) => part.type === 'group')?.value ?? ',',
    decimal: parts.find((part) => part.type === 'decimal')?.value ?? '.',
  };
}

const english: Marks = { group: ',', decimal: '.' };

/** Writes with the marks of a language, at least s places. */
export function grouped(a: Dec, s: number, marks: Marks = english): string {
  const places = Math.max(s, a.s);
  const text = fixed(a, places);
  const [whole = '', fraction] = text.split('.');
  const sign = whole.startsWith('-') ? '-' : '';
  const digits = whole.replace('-', '').replace(/\B(?=(\d{3})+(?!\d))/g, marks.group);
  return `${sign}${digits}${fraction === undefined ? '' : `${marks.decimal}${fraction}`}`;
}
