import { describe, expect, test } from 'vitest';
import { check, type Issue } from '../../src/checks.ts';
import type { Form } from '../../src/model.ts';
import { peppol, peppolSource, peppolVersion } from '../../src/peppol.ts';
import {
  nationalSchemes,
  type Scheme,
  schemeOf,
  schemes,
  tidyIdentifier,
} from '../../src/schemes.ts';
import { fixtures } from '../support/fixtures.ts';

function base(): Form {
  const found = fixtures()[0];
  if (found === undefined) {
    throw new Error('no fixture');
  }
  return structuredClone(found);
}

function issuesAt(form: Form, field: string): Issue[] {
  const outcome = check(form);
  return outcome.status === 'fix' ? outcome.issues.filter((issue) => issue.field === field) : [];
}

/** The address of a buyer, as typed, under a scheme. */
function accepted(scheme: string, id: string): boolean {
  const form = base();
  form.buyer = { ...form.buyer, scheme, endpoint: id };
  return issuesAt(form, 'buyer-endpoint').length === 0;
}

/** Numbers that the form of each type has to refuse. */
const wrong: Record<string, string[]> = {
  '0088': ['1234567890123', '123456789012', '40123450000090'],
  '0060': ['12345678', '1234567890', 'A12345678'],
  '0106': ['1234567', '123456789', 'KVK12345', '1234 5678a'],
  '0190': ['1234', '0000000182002933600', '000000018200293360000'],
  '9944': ['NL12345678B01', 'NL123456789B1', 'NL123456789C01', 'BE0123456749'],
  '0208': ['2123456749', '012345674', '0123456748', '01234567490'],
  '9925': ['BE2123456749', 'BE012345674', 'BE0123456748', 'NL123456789B01'],
  '9930': ['DE12345678', 'DE1234567890', 'DE12345678A', 'NL123456789B01'],
  '0204': ['DE123456788', '04011000123451234506', '04011000-1234512345', '0-06'],
  '0009': ['1234567890123', '123456789012345', 'FR12345678901'],
  '0002': ['12345678', '784301773', '1234567890'],
  '0225': ['DE123456788', '12345678900012', 'FR12345678901', '12345', '123456789 COMPTA'],
  '9957': ['FR1234567890', 'FR123456789012', 'NL123456789B01'],
  '9914': ['ATU1234567', 'AT12345678', 'ATU123456789'],
  '9910': ['HU1234567', 'HU123456789'],
  '9920': ['ES12345678', 'ESXX9999999R', 'DE999999999'],
  '9926': ['BG12345678', 'BG12345678901'],
  '9928': ['CY12345678', 'CY1234567890'],
  '9929': ['CZ1234567', 'CZ12345678901'],
  '9931': ['EE12345678', 'EE1234567890'],
  '9932': ['GB12345678', 'GB1234567890'],
  '9934': ['HR1234567890', 'HR123456789012'],
  '9935': ['IE123456T', 'IE1234567', 'IE12345678901'],
  '9937': ['LT12345678', 'LT1234567890'],
  '9938': ['LU1234561', 'LU12345614', 'LU123456134'],
  '9939': ['LV1234567890', 'LV123456789012'],
  '9943': ['MT1234567', 'MT123456789'],
  '9945': ['PL123456789', 'PL12345678901', 'PL123456789A'],
  '9946': ['PT12345678', 'PT1234567890'],
  '9947': ['RO1', 'RO12345678901'],
  '9949': ['SI1234567', 'SI123456789'],
  '0191': ['20137025', '1013702', '101370250'],
  '0216': [
    'FI12345678',
    '123456780',
    '00371234567',
    '003712345678TOOLONG',
    '0037123456789ABCDEF',
    '003712345678',
  ],
  '0007': ['212000078', '2120000788', '21200007870'],
  '0184': ['02345678', '1234567', '123456789'],
  '0192': ['745707328', '74570732', '7457073270'],
};

describe('every type has numbers that are right and numbers that are refused', () => {
  test.each(schemes.map((scheme) => [scheme.code, scheme.label, scheme] as const))(
    '%s %s',
    (code, _label, scheme: Scheme) => {
      expect(scheme.examples.length, `examples of ${code}`).toBeGreaterThan(0);
      for (const example of scheme.examples) {
        expect(accepted(code, example), `${code} ${example} is right`).toBe(true);
      }
      const refused = wrong[code] ?? [];
      expect(refused.length, `numbers that are wrong for ${code}`).toBeGreaterThan(0);
      for (const number of refused) {
        expect(accepted(code, number), `${code} ${number} is wrong`).toBe(false);
      }
    },
  );

  test('every type says where its form is from', () => {
    for (const scheme of schemes) {
      expect(scheme.source.length, scheme.code).toBeGreaterThan(30);
    }
  });

  test('a type of the official list has exactly the form of the list', () => {
    const fromList = schemes.filter((scheme) => scheme.source.includes('RegEx of'));
    expect(fromList.length).toBeGreaterThan(8);
    for (const scheme of fromList) {
      const listed = peppol.find((entry) => entry.code === scheme.code);
      expect(listed?.state, scheme.code).toBe('active');
      expect(scheme.pattern.source, scheme.code).toBe(`^(?:${listed?.rule})$`);
      expect(scheme.source).toContain(peppolVersion);
    }
  });

  test('the list is the one of the version that the sources name', () => {
    expect(peppolSource).toContain(`v${peppolVersion}/`);
    expect(peppol.length).toBeGreaterThan(100);
  });

  test('every offered type is active in the official list', () => {
    for (const scheme of schemes) {
      expect(peppol.find((entry) => entry.code === scheme.code)?.state, scheme.code).toBe('active');
    }
  });
});

describe('a VAT number is never another kind of address', () => {
  const vatTypes = schemes.filter((scheme) => scheme.code.startsWith('99'));
  const others = schemes.filter((scheme) => !vatTypes.includes(scheme));
  test('under no other type', () => {
    for (const vat of vatTypes) {
      for (const example of vat.examples) {
        for (const other of others) {
          if (vat.code === '9925' && other.code === '0208') {
            continue; // the Belgian VAT number is the enterprise number with BE in front
          }
          expect(accepted(other.code, example), `${example} under ${other.code}`).toBe(false);
        }
        for (const other of vatTypes.filter((entry) => entry !== vat)) {
          expect(accepted(other.code, example), `${example} under ${other.code}`).toBe(false);
        }
      }
    }
  });

  test('also not after tidying: a business ID with FI in front, a SIRET, a VAT number as Leitweg-ID', () => {
    expect(tidyIdentifier('0216', 'FI12345678')).toBe('FI12345678');
    expect(accepted('0216', 'FI12345678')).toBe(false);
    expect(accepted('0225', '12345678900012')).toBe(false);
    expect(accepted('0204', 'DE123456788')).toBe(false);
    expect(accepted('0225', 'FR12345678901')).toBe(false);
  });

  test('a VAT number field takes the form of its country', () => {
    for (const vat of vatTypes) {
      const prefix = vat.form.match(/^[A-Z]+/)?.[0]?.slice(0, 2) ?? '';
      for (const example of vat.examples.filter((entry) => entry.startsWith(prefix))) {
        const form = base();
        form.buyer.vat = example;
        expect(issuesAt(form, 'buyer-vat'), `${example} as VAT number`).toEqual([]);
      }
      for (const number of wrong[vat.code] ?? []) {
        if (number.startsWith(prefix)) {
          const form = base();
          form.buyer.vat = number;
          expect(issuesAt(form, 'buyer-vat').length, `${number} as VAT number`).toBeGreaterThan(0);
        }
      }
    }
  });
});

describe('the usual type of a country', () => {
  test.each([
    ['NL', '0106'],
    ['BE', '0208'],
    ['DE', '9930'],
    ['FR', '0225'],
    ['FI', '0216'],
    ['SE', '0007'],
    ['DK', '0184'],
    ['NO', '0192'],
    ['AT', '9914'],
  ])('%s starts with %s', (country, code) => {
    expect(nationalSchemes[country]?.[0]).toBe(code);
  });

  test('a German company is not led to a Leitweg-ID, a German government is still served by it', () => {
    expect(accepted('0204', '04011000-1234512345-06')).toBe(true);
    expect(accepted('0204', '991-01234-77')).toBe(true);
    expect(accepted('9930', 'DE123456788')).toBe(true);
  });

  test('French suffixes with an underscore, a dot and a dash are right', () => {
    for (const number of [
      '123456789_COMPTA',
      '123456789_12345678900012',
      '123456789.compta',
      '123456789-ACHATS',
    ]) {
      expect(accepted('0225', number), number).toBe(true);
    }
  });

  test('a Finnish business ID in the usual notation becomes the OVT code', () => {
    expect(tidyIdentifier('0216', '0494484-2')).toBe('003704944842');
    expect(tidyIdentifier('0216', '0037 0494 4842 TST01')).toBe('003704944842TST01');
    expect(accepted('0216', tidyIdentifier('0216', '0494484-2'))).toBe(true);
  });

  test('Sweden, Denmark and Norway have a type of their own, and 0007:number is read', () => {
    for (const [code, number] of [
      ['0007', '2120000787'],
      ['0184', '12345678'],
      ['0192', '745707327'],
    ] as const) {
      expect(schemeOf(code)).toBeDefined();
      expect(accepted(code, number), `${code} ${number}`).toBe(true);
    }
    const form = base();
    form.buyer = { ...form.buyer, country: 'SE', vat: '', scheme: '', endpoint: '0007:2120000787' };
    expect(check(form).status).toBe('ready');
  });
});

describe('the Finnish check digit', () => {
  test('a business ID with a wrong check digit is refused, a right one is not', () => {
    expect(accepted('0216', '003704944842')).toBe(true);
    expect(accepted('0216', '003704944843')).toBe(false);
    expect(accepted('0216', '003712345678')).toBe(false);
    expect(tidyIdentifier('0216', '0494484-2')).toBe('003704944842');
    expect(accepted('0216', tidyIdentifier('0216', '0494484-3'))).toBe(false);
  });
});
