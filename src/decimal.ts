/** An exact decimal number: n / 10^s. No floating point anywhere. */
export type Dec = { readonly n: bigint; readonly s: number };

export type ParseFault = 'empty' | 'negative' | 'format' | 'scale' | 'size';

const maxIntegerDigits = 12;

function ten(power: number): bigint {
  return 10n ** BigInt(power);
}

export function dec(n: bigint, s = 0): Dec {
  return { n, s };
}

/** Reads digits with one decimal mark, a point or a comma. No sign, no grouping, no exponent. */
export function parse(text: string, maxScale: number): Dec | ParseFault {
  const value = text.trim();
  if (value === '') {
    return 'empty';
  }
  if (/^[-\u2212]/.test(value)) {
    return 'negative';
  }
  const found = /^(\d+)(?:[.,](\d+))?$/.exec(value);
  if (found === null) {
    return 'format';
  }
  const whole = found[1] ?? '';
  const fraction = found[2] ?? '';
  if (whole.replace(/^0+(?=\d)/, '').length > maxIntegerDigits) {
    return 'size';
  }
  if (fraction.replace(/0+$/, '').length > maxScale) {
    return 'scale';
  }
  const kept = fraction.slice(0, Math.max(fraction.replace(/0+$/, '').length, 0));
  return dec(BigInt(whole + kept), kept.length);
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

/** Writes with thousands marks for the screen. */
export function grouped(a: Dec, s: number): string {
  const text = fixed(a, s);
  const [whole = '', fraction] = text.split('.');
  const sign = whole.startsWith('-') ? '-' : '';
  const digits = whole.replace('-', '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${digits}${fraction === undefined ? '' : `.${fraction}`}`;
}
