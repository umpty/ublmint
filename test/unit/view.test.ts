import * as fc from 'fast-check';
import { beforeEach, describe, expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import markup from '../../index.html?raw';
import '../../src/tokens.css';
import '../../src/base.css';
import '../../src/page.css';
import type { Rule } from '../../src/checks.ts';
import { sellerToFile } from '../../src/exchange.ts';
import { blankForm, blankLine, type Form } from '../../src/model.ts';
import { isSafari } from '../../src/sheet.ts';
import { type Env, type Handle, mount } from '../../src/view.ts';
import { toXml } from '../../src/xml.ts';
import { fixtures } from '../support/fixtures.ts';

type Saved = { name: string; content: string };

let saved: Saved[] = [];
let printed = 0;

function env(overrides: Partial<Env> = {}): Env {
  return {
    today: () => '2026-12-29',
    save: (name, content) => saved.push({ name, content }),
    print: () => {
      printed += 1;
    },
    ...overrides,
  };
}

function start(overrides: Partial<Env> = {}): Handle {
  document.body.replaceWith(new DOMParser().parseFromString(markup, 'text/html').body);
  return mount(document.body, env(overrides));
}

function fixture(index = 0): Form {
  const found = fixtures()[index];
  if (found === undefined) {
    throw new Error('no fixture');
  }
  return structuredClone(found);
}

function control(id: string): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement {
  const found = document.getElementById(id);
  if (
    !(
      found instanceof HTMLInputElement ||
      found instanceof HTMLSelectElement ||
      found instanceof HTMLTextAreaElement
    )
  ) {
    throw new Error(`no control ${id}`);
  }
  return found;
}

function button(label: string): HTMLButtonElement {
  const found = [...document.querySelectorAll('button')].find(
    (item) => (item.getAttribute('aria-label') ?? item.textContent) === label,
  );
  if (found === undefined) {
    throw new Error(`no button ${label}`);
  }
  return found;
}

function fileInput(kind: string): HTMLInputElement {
  const found = document.querySelector(`input[type=file][accept*=${kind}]`);
  if (!(found instanceof HTMLInputElement)) {
    throw new Error('no file input');
  }
  return found;
}

const ledger = (): string => document.getElementById('ledger')?.textContent ?? '';
const notice = (): string => document.getElementById('notice')?.textContent ?? '';

beforeEach(() => {
  saved = [];
  printed = 0;
});

describe('a new page', () => {
  test('has today as the issue date and says what is missing', () => {
    start();
    expect(control('issueDate').value).toBe('2026-12-29');
    expect(ledger()).toMatch(/\d+ to fix/);
    expect(ledger()).toContain('Total without VAT-');
    expect(document.querySelector('form')).toBeNull();
  });

  test('every field has a visible label, its own error place and no autofill', () => {
    start();
    for (const field of document.querySelectorAll(
      '#form input:not([type=radio]), #form select, #form textarea',
    )) {
      expect(field.id).not.toBe('');
      expect(document.querySelector(`label[for="${field.id}"]`)?.textContent).not.toBe('');
      expect(document.getElementById(`${field.id}-error`)).not.toBeNull();
      expect(field.getAttribute('autocomplete')).toBe('off');
    }
  });

  test('totals count along while the price is typed', async () => {
    start();
    await userEvent.fill(control('line-0-price'), '1250');
    expect(ledger()).toContain('Total without VAT1,250.00 EUR');
    expect(ledger()).toContain('VAT 21%262.50 EUR');
    expect(ledger()).toContain('To pay1,512.50 EUR');
    await userEvent.fill(control('line-0-price'), '1250,5');
    expect(ledger()).toContain('Total without VAT1,250.50 EUR');
    await userEvent.fill(control('line-0-price'), '12x');
    expect(ledger()).toContain('Total without VAT-');
  });

  test('shows an error next to the field only after it is left', async () => {
    start();
    const number = control('number');
    expect(document.getElementById('number-error')?.textContent).toBe('');
    await userEvent.click(number);
    await userEvent.tab();
    expect(document.getElementById('number-error')?.textContent).toBe('The invoice needs a number');
    expect(number.getAttribute('aria-invalid')).toBe('true');
    await userEvent.fill(number, '2026-001');
    await userEvent.tab();
    expect(document.getElementById('number-error')?.textContent).toBe('');
    expect(number.hasAttribute('aria-invalid')).toBe(false);
  });
});

describe('a ready invoice', () => {
  test('is saved as exactly the XML the writer makes', async () => {
    const handle = start();
    handle.set(fixture());
    expect(ledger()).toContain('Own checks passed');
    expect(ledger()).toContain('Official rules not run here');
    await userEvent.click(button('Download XML'));
    expect(saved).toHaveLength(1);
    expect(saved[0]?.name).toBe('invoice-2026-001.xml');
    expect(saved[0]?.content).toBe(toXml(fixture()));
  });

  test('is printed and shows its sheet', async () => {
    const handle = start();
    handle.set(fixture());
    expect(document.getElementById('sheet')?.textContent).toContain('Invoice 2026-001');
    expect(document.getElementById('sheet')?.textContent).toContain('1,549.29 EUR');
    await userEvent.click(button('Print'));
    expect(printed).toBe(1);
  });

  test('a credit note has its own words and no due date', async () => {
    const handle = start();
    handle.set(fixture(1));
    expect(ledger()).toContain('To credit');
    expect(document.querySelector('[data-field="dueDate"]')?.hasAttribute('hidden')).toBe(true);
    await userEvent.click(button('Download XML'));
    expect(saved[0]?.name).toBe('credit-note-CN-2026-001.xml');
  });

  test('a number with odd characters makes a safe file name', async () => {
    const handle = start();
    const form = fixture();
    form.number = '../a b\\c:d';
    handle.set(form);
    await userEvent.click(button('Download XML'));
    expect(saved[0]?.name).toBe('invoice-a-b-c-d.xml');
  });
});

describe('an invoice that is not ready', () => {
  test('is not saved, and the first problem gets the focus and all messages show', async () => {
    const handle = start();
    const form = fixture();
    form.buyer.name = '';
    form.number = '';
    handle.set(form);
    await userEvent.click(button('Download XML'));
    expect(saved).toEqual([]);
    expect(document.activeElement?.id).toBe('number');
    expect(document.getElementById('buyer-name-error')?.textContent).toBe('Buyer needs a name');
    expect(ledger()).toContain('2 to fix');
  });

  test('is not printed either', async () => {
    start();
    await userEvent.click(button('Print'));
    expect(printed).toBe(0);
  });

  test('a go there button leads to the field', async () => {
    start();
    const go = document.querySelector('[data-role="issues"] button');
    if (!(go instanceof HTMLButtonElement)) {
      throw new Error('no issues');
    }
    const wanted = go.parentElement?.textContent ?? '';
    await userEvent.click(go);
    expect(document.activeElement?.tagName).toMatch(/INPUT|SELECT|TEXTAREA/);
    expect(wanted).not.toBe('');
  });

  test('a refusal is listed with its reason', () => {
    const handle = start();
    const form = fixture();
    form.seller.country = 'SE';
    handle.set(form);
    expect(document.querySelector('[data-refused="true"]')?.textContent).toContain('Not made');
  });

  test('a print asked for twice prints twice', async () => {
    const handle = start();
    handle.set(fixture());
    await userEvent.click(button('Print'));
    await userEvent.click(button('Print'));
    expect(printed).toBe(2);
  });

  test('a rule that can not run says not checked and saves nothing', async () => {
    const broken: Rule = {
      id: 'broken',
      run: () => {
        throw new Error('boom');
      },
    };
    const handle = start({ rules: [broken] });
    handle.set(fixture());
    expect(ledger()).toContain('Not checked: broken');
    expect(ledger()).not.toContain('Own checks passed');
    await userEvent.click(button('Download XML'));
    expect(saved).toEqual([]);
  });
});

describe('every field', () => {
  function fieldValue(form: Form, id: string): string | undefined {
    const party = /^(seller|buyer)-(\w+)$/.exec(id);
    if (party !== null) {
      const side = party[1] === 'seller' ? form.seller : form.buyer;
      const key = party[2] === 'legal' ? 'legalId' : party[2];
      return Object.entries(side).find(([name]) => name === key)?.[1];
    }
    const line = /^line-(\d+)-(\w+)$/.exec(id);
    if (line !== null) {
      const row = form.lines[Number(line[1])];
      return Object.entries(row ?? {}).find(([name]) => name === line[2])?.[1];
    }
    return Object.entries(form)
      .find(([name]) => name === id)?.[1]
      ?.toString();
  }

  test('writes what is typed or chosen into the form', { timeout: 90_000 }, async () => {
    const handle = start();
    handle.set(fixture());
    await userEvent.selectOptions(control('line-0-category'), 'S');
    await userEvent.selectOptions(control('line-0-discountKind'), 'amount');
    await userEvent.selectOptions(control('line-1-category'), 'E');
    for (const details of document.querySelectorAll('details')) {
      details.open = true;
    }
    const seen: string[] = [];
    const ids = [
      ...document.querySelectorAll('#form input:not([type=radio]), #form select, #form textarea'),
    ].map((item) => item.id);
    for (const id of ids) {
      const found = document.getElementById(id);
      if (
        !(
          found instanceof HTMLInputElement ||
          found instanceof HTMLSelectElement ||
          found instanceof HTMLTextAreaElement
        )
      ) {
        continue;
      }
      const field = found;
      if (field.closest('[hidden]') !== null) {
        continue;
      }
      if (field instanceof HTMLSelectElement) {
        const other = [...field.options].find(
          (option) => option.value !== field.value && option.value !== '',
        );
        if (other === undefined) {
          continue;
        }
        await userEvent.selectOptions(field, other.value);
        expect(fieldValue(handle.form(), field.id), field.id).toBe(other.value);
      } else {
        const typed =
          field.type === 'date'
            ? '2027-03-04'
            : field.type === 'email'
              ? 'a@example.test'
              : `x ${field.id}`;
        await userEvent.fill(field, typed);
        expect(fieldValue(handle.form(), field.id), field.id).toBe(typed);
      }
      seen.push(field.id);
    }
    expect(seen.length).toBeGreaterThan(40);
    expect(seen).toEqual(
      expect.arrayContaining([
        'seller-legal',
        'buyer-email',
        'terms',
        'iban',
        'paymentRef',
        'note',
        'orderRef',
      ]),
    );
  });
});

describe('a reason', () => {
  test.each([
    ['E', 'reasonE'],
    ['AE', 'reasonAE'],
    ['O', 'reasonO'],
  ] as const)('for category %s is typed into the form', async (category, id) => {
    const handle = start();
    handle.set(fixture());
    await userEvent.selectOptions(control('line-0-category'), category);
    await userEvent.fill(control(id), 'because');
    expect(handle.form()[id]).toBe('because');
  });
});

describe('lines', () => {
  test('can be added and removed, and a removed line stays removed', async () => {
    const handle = start();
    handle.set(fixture());
    await userEvent.click(button('Add line'));
    expect(document.querySelectorAll('[data-row="line"]')).toHaveLength(3);
    expect(document.activeElement?.id).toBe('line-2-name');
    await userEvent.click(button('Remove 3'));
    expect(document.querySelectorAll('[data-row="line"]')).toHaveLength(2);
    await userEvent.click(button('Remove 1'));
    expect(handle.form().lines.map((line) => line.name)).toEqual(['Printed manual']);
    await userEvent.click(button('Remove 1'));
    expect(handle.form().lines).toHaveLength(1);
    expect(handle.form().lines[0]?.name).toBe('');
  });

  test('a reason is asked for only where a category needs it', async () => {
    const handle = start();
    handle.set(fixture());
    expect(document.getElementById('reasonE')).toBeNull();
    await userEvent.selectOptions(control('line-0-category'), 'E');
    expect(document.getElementById('reasonE')).not.toBeNull();
    expect(document.querySelector('[data-field="line-0-rate"]')?.hasAttribute('hidden')).toBe(true);
    await userEvent.selectOptions(control('line-0-category'), 'S');
    expect(document.getElementById('reasonE')).toBeNull();
  });

  test('a discount field shows when a discount is chosen', async () => {
    start();
    expect(document.querySelector('[data-field="line-0-discount"]')?.hasAttribute('hidden')).toBe(
      true,
    );
    await userEvent.selectOptions(control('line-0-discountKind'), 'percent');
    expect(document.querySelector('[data-field="line-0-discount"]')?.hasAttribute('hidden')).toBe(
      false,
    );
    await userEvent.selectOptions(control('line-0-discountKind'), 'none');
    expect(document.querySelector('[data-field="line-0-discount"]')?.hasAttribute('hidden')).toBe(
      true,
    );
  });

  test('the document type switches between invoice and credit note', async () => {
    const handle = start();
    await userEvent.click(control('kind-credit'));
    expect(handle.form().kind).toBe('credit');
    expect(document.querySelector('[data-field="credits-host"]')?.hasAttribute('hidden')).toBe(
      false,
    );
    await userEvent.click(control('kind-invoice'));
    expect(document.querySelector('[data-field="credits-host"]')?.hasAttribute('hidden')).toBe(
      true,
    );
  });
});

describe('files', () => {
  test('an invoice opens as a start and can be undone', async () => {
    const handle = start();
    const form = fixture();
    form.note = 'kept';
    handle.set({ ...blankForm(), note: 'mine' });
    const file = new File([toXml(form)], 'invoice.xml', { type: 'application/xml' });
    await userEvent.upload(fileInput('xml'), file);
    await expect.poll(() => notice()).toContain('Opened as a start');
    expect(control('number').value).toBe('');
    expect(control('seller-name').value).toBe('Fennel Works BV');
    await userEvent.click(button('Undo'));
    expect(handle.form().note).toBe('mine');
    expect(notice()).toBe('');
  });

  test('a file that is not an invoice is refused with the reason, until dismissed', async () => {
    start();
    const file = new File(['<a/>'], 'x.xml', { type: 'application/xml' });
    await userEvent.upload(fileInput('xml'), file);
    await expect.poll(() => notice()).toContain('not a Peppol invoice');
    expect(control('number').value).toBe('');
    await userEvent.click(button('Dismiss'));
    expect(notice()).toBe('');
  });

  test('a file that is too large is refused before it is read', async () => {
    start();
    const file = new File([new Uint8Array(2_000_001)], 'big.xml', { type: 'application/xml' });
    await userEvent.upload(fileInput('xml'), file);
    await expect.poll(() => notice()).toContain('too large');
  });

  test('the seller is saved and opened again', async () => {
    const handle = start();
    handle.set(fixture());
    await userEvent.click(button('Save seller'));
    expect(saved[0]?.name).toBe('seller.json');
    expect(saved[0]?.content).toBe(sellerToFile(fixture()));
    handle.set({ ...blankForm(), note: 'x' });
    const file = new File([saved[0]?.content ?? ''], 'seller.json', { type: 'application/json' });
    await userEvent.upload(fileInput('json'), file);
    await expect.poll(() => control('seller-name').value).toBe('Fennel Works BV');
    expect(control('iban').value).toBe('NL91ABNA0417164300');
    expect(handle.form().note).toBe('x');
  });

  test('a seller file that is not one is refused', async () => {
    start();
    const file = new File(['{}'], 'seller.json', { type: 'application/json' });
    await userEvent.upload(fileInput('json'), file);
    await expect.poll(() => notice()).toContain('not a seller file');
  });

  test('new empties the form and can be undone', async () => {
    const handle = start();
    handle.set(fixture());
    await userEvent.click(button('New'));
    expect(control('number').value).toBe('');
    await userEvent.click(button('Undo'));
    expect(control('number').value).toBe('2026-001');
    expect(handle.form().number).toBe('2026-001');
  });
});

describe('the rules in force', () => {
  test.each([
    ['2027-02-21', 'Peppol rules 3.1.0 from 2027-02-22'],
    ['2027-02-22', 'Peppol rules 3.1.0 in force'],
    ['2028-01-01', 'Newer Peppol rules may apply. This page has 3.1.0'],
  ])('on %s the page says: %s', (day, expected) => {
    start({ today: () => day });
    expect(ledger()).toContain(expected);
  });
});

describe('numbers beside the field', () => {
  test('the amount as understood is shown at once, in the marks of the language', async () => {
    start({ locale: 'nl-NL' });
    await userEvent.fill(control('line-0-price'), '1.250,5');
    expect(document.getElementById('line-0-price-error')?.textContent).toBe('= 1.250,50');
    expect(ledger()).toContain('1.250,50 EUR');
  });

  test('in an English browser the marks are English', async () => {
    start({ locale: 'en-US' });
    await userEvent.fill(control('line-0-price'), '1250,5');
    expect(document.getElementById('line-0-price-error')?.textContent).toBe('= 1,250.50');
  });

  test('a number with two readings is not guessed: both readings are offered at once and one is clicked', async () => {
    start();
    await userEvent.fill(control('line-0-price'), '1.250');
    const message = document.getElementById('line-0-price-error');
    expect(message?.textContent).toContain('1.250');
    const choices = [...(message?.querySelectorAll('button') ?? [])].map(
      (item) => item.textContent,
    );
    expect(choices).toEqual(['1250', '1.25']);
    expect(ledger()).toContain('Total without VAT-');
    await userEvent.click(button('1250'));
    expect(control('line-0-price').value).toBe('1250');
    expect(ledger()).toContain('Total without VAT1,250.00 EUR');
    expect(document.getElementById('line-0-price-error')?.textContent).toBe('= 1,250.00');
  });

  test('a phone gets the number keyboard and the two discount fields have two names', () => {
    start();
    for (const id of ['line-0-quantity', 'line-0-price', 'line-0-discount', 'line-0-rate']) {
      expect(control(id).getAttribute('inputmode'), id).toBe('decimal');
    }
    expect(document.querySelector('label[for="line-0-discountKind"]')?.textContent).toBe(
      'Discount type',
    );
    expect(document.querySelector('label[for="line-0-discount"]')?.textContent).toBe(
      'Discount value',
    );
  });

  test('the line amount on the screen is the amount after the discount', () => {
    const handle = start();
    handle.set(fixture());
    expect(document.getElementById('line-1-amount')?.textContent).toBe('33.75');
  });
});

describe('Go there', () => {
  function issuesForms(): Form[] {
    const folded = fixture();
    folded.buyer.email = 'nobody';
    const mixed = fixture();
    mixed.seller.vat = '';
    mixed.buyer.vat = '';
    mixed.lines = [
      { ...blankLine(), name: 'a', price: '1', category: 'O' },
      { ...blankLine(), name: 'b', price: '1' },
    ];
    const many = fixture();
    many.lines = Array.from({ length: 201 }, () => ({
      ...blankLine(),
      name: 'a',
      price: '1',
    }));
    const large = fixture();
    large.lines = [{ ...blankLine(), name: 'a', quantity: '999999999999', price: '99999999' }];
    const credit = fixture(1);
    credit.credits = '';
    const german = fixture();
    german.seller = {
      ...german.seller,
      country: 'DE',
      vat: 'DE123456788',
      scheme: '9930',
      endpoint: 'DE123456788',
      legalScheme: '',
      legalId: '',
    };
    german.buyerRef = '';
    return [blankForm(), folded, mixed, many, large, credit, german];
  }

  test('every message leads to a field that has the focus', () => {
    const handle = start();
    let clicked = 0;
    for (const form of issuesForms()) {
      handle.set(form);
      const total = document.querySelectorAll('[data-role="issues"] button').length;
      expect(total).toBeGreaterThan(0);
      for (let index = 0; index < total; index += 1) {
        const go = document.querySelectorAll<HTMLButtonElement>('[data-role="issues"] button')[
          index
        ];
        if (go === undefined) {
          throw new Error('no button');
        }
        const rule = go.parentElement?.querySelector('small')?.textContent;
        document.body.focus();
        go.click();
        const active = document.activeElement;
        expect(
          active?.closest('#form'),
          `${rule}: ${go.parentElement?.textContent}`,
        ).not.toBeNull();
        expect(active?.matches('input, select, textarea'), `${rule}`).toBe(true);
        expect(active?.closest('details:not([open])'), `${rule}`).toBeNull();
        expect(active?.closest('[hidden]'), `${rule}`).toBeNull();
        clicked += 1;
      }
    }
    expect(clicked).toBeGreaterThan(20);
  });

  test('Print and Download with something to fix lead to the first problem', async () => {
    start();
    await userEvent.click(button('Print'));
    expect(document.activeElement?.id).toBe('number');
    document.body.focus();
    await userEvent.click(button('Download XML'));
    expect(document.activeElement?.id).toBe('number');
    expect(printed).toBe(0);
  });

  test('every message shows its rule', () => {
    start();
    const rules = [...document.querySelectorAll('[data-role="issues"] small')].map(
      (item) => item.textContent,
    );
    expect(rules.length).toBeGreaterThan(5);
    expect(rules.every((rule) => (rule ?? '').length > 1)).toBe(true);
  });
});

describe('seller and new', () => {
  test('opening a seller says so, and Undo gives the typed seller back', async () => {
    const handle = start();
    const typed = fixture();
    typed.seller.name = 'Typed Seller BV';
    handle.set(typed);
    const other = fixture();
    other.seller.name = 'Other Seller BV';
    const file = new File([sellerToFile(other)], 'seller.json', { type: 'application/json' });
    await userEvent.upload(fileInput('json'), file);
    await expect.poll(() => notice()).toContain('Seller opened');
    expect(control('seller-name').value).toBe('Other Seller BV');
    await userEvent.click(button('Undo'));
    expect(control('seller-name').value).toBe('Typed Seller BV');
  });

  test('new leaves no reason of the last customer behind', async () => {
    const handle = start();
    const form = fixture();
    form.lines = [{ ...blankLine(), name: 'x', price: '1', category: 'E', rate: '0' }];
    form.reasonE = 'Exempt for the last customer';
    handle.set(form);
    expect(document.getElementById('reasonE')).not.toBeNull();
    await userEvent.click(button('New'));
    expect(document.getElementById('reasonE')).toBeNull();
    expect(document.querySelector('[data-role="reasons"]')?.children).toHaveLength(0);
  });

  test('an opened invoice has the date of today', async () => {
    start();
    const file = new File([toXml(fixture())], 'invoice.xml', { type: 'application/xml' });
    await userEvent.upload(fileInput('xml'), file);
    await expect.poll(() => notice()).toContain('Opened as a start');
    expect(control('issueDate').value).toBe('2026-12-29');
    expect(control('number').value).toBe('');
  });
});

describe('the Peppol number', () => {
  test('choosing the country chooses the usual scheme and says what the number looks like', async () => {
    start();
    await userEvent.selectOptions(control('seller-country'), 'NL');
    expect(control('seller-scheme').value).toBe('0106');
    expect(document.getElementById('seller-endpoint-error')?.textContent).toBe(
      'KvK number: 8 digits',
    );
    const first = control('seller-scheme').querySelectorAll('option')[1]?.textContent;
    expect(first).toBe('KvK number 0106');
    await userEvent.selectOptions(control('seller-country'), 'AT');
    expect(control('seller-scheme').value).toBe('9914');
    expect(document.getElementById('seller-endpoint-error')?.textContent).toContain('ATU');
  });

  test('a scheme chosen by the user stays when the country changes', async () => {
    start();
    await userEvent.selectOptions(control('seller-country'), 'NL');
    await userEvent.selectOptions(control('seller-scheme'), '0190');
    await userEvent.selectOptions(control('seller-country'), 'BE');
    expect(control('seller-scheme').value).toBe('0190');
  });

  test('the address follows the VAT number while nobody has chosen one', async () => {
    start();
    await userEvent.selectOptions(control('buyer-country'), 'NL');
    await userEvent.fill(control('buyer-vat'), 'nl123456782b01');
    await userEvent.tab();
    expect(control('buyer-scheme').value).toBe('9944');
    expect(control('buyer-endpoint').value).toBe('NL123456782B01');
  });

  test('the address follows the registration number first', async () => {
    start();
    await userEvent.selectOptions(control('buyer-country'), 'NL');
    await userEvent.selectOptions(control('buyer-legalScheme'), '0106');
    await userEvent.fill(control('buyer-legal'), '1234 5678');
    await userEvent.tab();
    expect(control('buyer-scheme').value).toBe('0106');
    expect(control('buyer-endpoint').value).toBe('12345678');
  });

  test('what is typed with dots, spaces and lower case is written in its form when the field is left', async () => {
    start();
    await userEvent.selectOptions(control('seller-country'), 'BE');
    await userEvent.fill(control('seller-vat'), '0123.456.749');
    await userEvent.fill(control('seller-name'), 'x');
    expect(control('seller-vat').value).toBe('BE0123456749');
    expect(control('seller-endpoint').value).toBe('0123456749');
    expect(control('seller-scheme').value).toBe('0208');
  });

  test('a scheme in front of the number is split off', async () => {
    start();
    await userEvent.selectOptions(control('buyer-country'), 'NL');
    await userEvent.fill(control('buyer-endpoint'), '0106:87654321');
    await userEvent.fill(control('buyer-name'), 'x');
    expect(control('buyer-scheme').value).toBe('0106');
    expect(control('buyer-endpoint').value).toBe('87654321');
  });

  test('a link finds a Peppol address in the directory, in a new window without a link back', () => {
    start();
    const link = document.querySelector<HTMLAnchorElement>('a[aria-label="Find Seller"]');
    expect(link?.href).toBe('https://directory.peppol.eu/');
    expect(link?.rel).toBe('noopener noreferrer');
  });

  test('the contact has an arrow, and opens by itself when it has something in it', () => {
    const handle = start();
    expect(getComputedStyle(document.querySelector('summary') ?? document.body).display).toBe(
      'list-item',
    );
    const form = fixture();
    form.seller.contact = 'Sam Rowan';
    handle.set(form);
    const details = document.querySelectorAll('details');
    expect(details[0]?.open).toBe(true);
    expect(details[1]?.open).toBe(false);
  });

  test('the logo does not reload the page', () => {
    start();
    expect(document.querySelector('.home')?.getAttribute('href')).toBe('#form');
  });
});

describe('an address that the page filled in', () => {
  async function typeAndLeave(id: string, value: string): Promise<void> {
    await userEvent.clear(control(id));
    if (value !== '') {
      await userEvent.type(control(id), value);
    }
    await userEvent.tab();
  }

  test('follows a corrected registration number, and never takes a part of a number', async () => {
    start();
    await userEvent.selectOptions(control('buyer-country'), 'NL');
    await userEvent.selectOptions(control('buyer-legalScheme'), '0106');
    await userEvent.type(control('buyer-legal'), '12345678');
    expect(control('buyer-endpoint').value).toBe('');
    await userEvent.tab();
    expect(control('buyer-scheme').value).toBe('0106');
    expect(control('buyer-endpoint').value).toBe('12345678');
    await typeAndLeave('buyer-legal', '87654321');
    expect(control('buyer-endpoint').value).toBe('87654321');
    expect(document.getElementById('buyer-endpoint-error')?.textContent).not.toContain('Differs');
  });

  test.each([
    ['RO', '9947', 'RO12345678'],
    ['LT', '9937', 'LT123456789012'],
    ['GB', '9932', 'GB123456789012'],
    ['BG', '9926', 'BG1234567890'],
    ['CZ', '9929', 'CZ1234567890'],
    ['IE', '9935', 'IE1234567WA'],
  ])(
    'a VAT number of %s is taken whole, when the field is left, and never in parts',
    async (country, scheme, number) => {
      start();
      await userEvent.selectOptions(control('buyer-country'), country);
      for (const char of number) {
        await userEvent.type(control('buyer-vat'), char);
        expect(control('buyer-endpoint').value, `after ${char}`).toBe('');
      }
      await userEvent.tab();
      expect(control('buyer-scheme').value).toBe(scheme);
      expect(control('buyer-endpoint').value).toBe(number);
      await typeAndLeave('buyer-vat', '');
      expect(control('buyer-endpoint').value).toBe('');
    },
  );

  test('a Belgian company is addressed by its enterprise number, derived from the VAT number', async () => {
    start();
    await userEvent.selectOptions(control('buyer-country'), 'BE');
    await typeAndLeave('buyer-vat', 'BE0123456749');
    expect(control('buyer-scheme').value).toBe('0208');
    expect(control('buyer-endpoint').value).toBe('0123456749');
  });

  test('a Dutch company: the KvK number wins when it comes, and goes when it goes', async () => {
    start();
    await userEvent.selectOptions(control('buyer-country'), 'NL');
    await typeAndLeave('buyer-vat', 'NL123456782B01');
    expect(control('buyer-scheme').value).toBe('9944');
    await userEvent.selectOptions(control('buyer-legalScheme'), '0106');
    await typeAndLeave('buyer-legal', '12345678');
    expect(control('buyer-scheme').value).toBe('0106');
    expect(control('buyer-endpoint').value).toBe('12345678');
    await typeAndLeave('buyer-legal', '');
    expect(control('buyer-scheme').value).toBe('9944');
    expect(control('buyer-endpoint').value).toBe('NL123456782B01');
    await typeAndLeave('buyer-vat', '');
    expect(control('buyer-endpoint').value).toBe('');
    expect(control('buyer-scheme').value).toBe('0106');
  });

  test('an address that was typed stays, and the page says that the numbers differ', async () => {
    start();
    await userEvent.selectOptions(control('buyer-country'), 'NL');
    await userEvent.type(control('buyer-endpoint'), '11111111');
    await userEvent.selectOptions(control('buyer-legalScheme'), '0106');
    await typeAndLeave('buyer-legal', '12345678');
    expect(control('buyer-endpoint').value).toBe('11111111');
    expect(document.getElementById('buyer-endpoint-error')?.textContent).toContain(
      'Differs from the registration number: KvK number 12345678',
    );
    await typeAndLeave('buyer-legal', '11111111');
    expect(document.getElementById('buyer-endpoint-error')?.textContent).not.toContain('Differs');
  });

  test('an address that was opened from a file is not replaced', async () => {
    const handle = start();
    const form = fixture();
    form.buyer = {
      ...form.buyer,
      country: 'BE',
      vat: 'BE0123456749',
      scheme: '9925',
      endpoint: 'BE0123456749',
    };
    handle.set(form);
    await typeAndLeave('buyer-vat', 'BE0123456749');
    expect(control('buyer-scheme').value).toBe('9925');
  });
});

describe('invisible characters', () => {
  test('pasted into every field they are taken out, and screen, count and file are one text', async () => {
    for (const index of [0, 1]) {
      const handle = start();
      const original = fixture(index);
      handle.set(original);
      const before = ledger();
      const fields = [
        ...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
          '#form input, #form textarea',
        ),
      ].filter((field) => field.type !== 'radio' && field.type !== 'date' && field.type !== 'file');
      expect(fields.length).toBeGreaterThan(30);
      for (const field of fields) {
        const clean = field.value;
        const polluted = `\u200b${clean.slice(0, 1)}\u202e\u2066\u00ad${clean.slice(1)}\u2060\ufeff\u200d`;
        field.value = polluted;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        expect(field.value, `${field.id} on the screen`).toBe(clean);
      }
      expect(JSON.stringify(handle.form())).toBe(JSON.stringify(original));
      expect(ledger()).toBe(before);
      await userEvent.click(button('Download XML'));
      expect(saved.at(-1)?.content).toBe(toXml(original));
    }
  });

  test('a pasted amount is seen as understood and counted', async () => {
    start();
    const field = control('line-0-price');
    field.value = '12\u200b50,50\u202e';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(field.value).toBe('1250,50');
    expect(document.getElementById('line-0-price-error')?.textContent).toBe('= 1,250.50');
    expect(ledger()).toContain('Total without VAT1,250.50 EUR');
  });
});

describe('the contact, folded', () => {
  test('Go there opens it for a missing contact name', () => {
    const handle = start();
    const form = fixture();
    form.seller = {
      ...form.seller,
      country: 'DE',
      vat: 'DE123456788',
      scheme: '9930',
      endpoint: 'DE123456788',
      legalScheme: '',
      legalId: '',
      contact: '',
      phone: '',
      email: '',
    };
    handle.set(form);
    const details = document.querySelectorAll('details')[0];
    expect(details?.open).toBe(false);
    const item = [...document.querySelectorAll('[data-role="issues"] li')].find((entry) =>
      entry.textContent?.includes('DE-R-005'),
    );
    item?.querySelector('button')?.click();
    expect(details?.open).toBe(true);
    expect(document.activeElement?.id).toBe('seller-contact');
  });
});

describe('the print', () => {
  test('has the invoice number on every page, and the title that the browser prints with the page number', () => {
    const handle = start();
    handle.set(fixture());
    expect(document.querySelector('#sheet [data-role="head"]')?.textContent).toBe(
      'Invoice 2026-001, page 1 of 1',
    );
    const title = document.title;
    window.dispatchEvent(new Event('beforeprint'));
    expect(document.title).toBe('Invoice 2026-001');
    window.dispatchEvent(new Event('afterprint'));
    expect(document.title).toBe(title);
  });

  test('keeps the title when there is nothing to print, and names a credit note', () => {
    document.title = 'Page';
    const handle = start();
    const title = document.title;
    window.dispatchEvent(new Event('beforeprint'));
    expect(document.title).toBe(title);
    handle.set(fixture(1));
    window.dispatchEvent(new Event('beforeprint'));
    expect(document.title).toBe('Credit note CN-2026-001');
    window.dispatchEvent(new Event('afterprint'));
  });
});

describe('an address that came with an opened invoice', () => {
  const countries = ['NL', 'BE', 'DE', 'FR', 'SE', 'DK', 'NO', 'FI', 'CH', 'AT', 'IT', 'GB'];

  async function openedWithNextCustomer(country: string, name: string): Promise<void> {
    start();
    const form = fixture();
    form.buyer = {
      ...form.buyer,
      country: 'NL',
      vat: '',
      scheme: '0106',
      endpoint: '87654329',
      legalScheme: '0106',
      legalId: '87654329',
    };
    form.dueDate = '2027-01-28';
    const file = new File([toXml(form)], 'invoice.xml', { type: 'application/xml' });
    await userEvent.upload(fileInput('xml'), file);
    await expect.poll(() => notice()).toContain('Opened as a start');
    await userEvent.selectOptions(control('buyer-country'), country);
    await userEvent.clear(control('buyer-name'));
    await userEvent.type(control('buyer-name'), name);
    await userEvent.tab();
  }

  test.each(countries)(
    'a next customer in %s: the old address is asked for, once',
    async (country) => {
      await openedWithNextCustomer(country, 'Next Customer BV');
      const message = document.getElementById('buyer-endpoint-error');
      expect(message?.textContent, country).toContain('before the customer changed');
      expect(ledger()).toMatch(/\d+ to fix/);
      await userEvent.click(button('87654329'));
      expect(document.getElementById('buyer-endpoint-error')?.textContent).not.toContain(
        'before the customer changed',
      );
      expect(control('buyer-endpoint').value).toBe('87654329');
    },
  );

  test('only the name changed: asked too', async () => {
    start();
    const file = new File([toXml(fixture())], 'invoice.xml', { type: 'application/xml' });
    await userEvent.upload(fileInput('xml'), file);
    await expect.poll(() => notice()).toContain('Opened as a start');
    await userEvent.fill(control('buyer-name'), 'Somebody Else GmbH');
    expect(document.getElementById('buyer-endpoint-error')?.textContent).toContain(
      'before the customer changed',
    );
  });

  test('only the country changed, with the same name: asked too', async () => {
    start();
    const file = new File([toXml(fixture())], 'invoice.xml', { type: 'application/xml' });
    await userEvent.upload(fileInput('xml'), file);
    await expect.poll(() => notice()).toContain('Opened as a start');
    await userEvent.selectOptions(control('buyer-country'), 'CH');
    expect(document.getElementById('buyer-endpoint-error')?.textContent).toContain(
      'before the customer changed',
    );
  });

  test('the seller is asked about too, when the seller is another one', async () => {
    start();
    const file = new File([toXml(fixture())], 'invoice.xml', { type: 'application/xml' });
    await userEvent.upload(fileInput('xml'), file);
    await expect.poll(() => notice()).toContain('Opened as a start');
    await userEvent.fill(control('seller-name'), 'Another Seller BV');
    expect(document.getElementById('seller-endpoint-error')?.textContent).toContain(
      'before the customer changed',
    );
    await userEvent.click(button('Download XML'));
    expect(saved).toHaveLength(0);
  });

  test('nothing else changed: not asked', async () => {
    start();
    const file = new File([toXml(fixture())], 'invoice.xml', { type: 'application/xml' });
    await userEvent.upload(fileInput('xml'), file);
    await expect.poll(() => notice()).toContain('Opened as a start');
    await userEvent.fill(control('buyer-street'), 'Other Street 1');
    expect(document.getElementById('buyer-endpoint-error')?.textContent).not.toContain(
      'before the customer changed',
    );
  });

  test('typing the address by hand answers the question too', async () => {
    await openedWithNextCustomer('BE', 'Next Customer BV');
    await userEvent.selectOptions(control('buyer-scheme'), '0208');
    await userEvent.fill(control('buyer-endpoint'), '0123456749');
    expect(document.getElementById('buyer-endpoint-error')?.textContent).not.toContain(
      'before the customer changed',
    );
  });
});

describe('the question about the old address belongs to the invoice', () => {
  async function opened(): Promise<void> {
    const file = new File([toXml(fixture())], 'invoice.xml', { type: 'application/xml' });
    await userEvent.upload(fileInput('xml'), file);
    await expect.poll(() => notice()).toContain('Opened as a start');
  }

  const asked = (side: string): boolean =>
    (document.getElementById(`${side}-endpoint-error`)?.textContent ?? '').includes(
      'before the customer changed',
    );

  test('Open seller in between keeps the question about the buyer', async () => {
    start();
    await opened();
    const file = new File([sellerToFile(fixture())], 'seller.json', { type: 'application/json' });
    await userEvent.upload(fileInput('json'), file);
    await expect.poll(() => notice()).toContain('Seller opened');
    await userEvent.fill(control('buyer-name'), 'Somebody Else GmbH');
    expect(asked('buyer')).toBe(true);
  });

  test('New and Undo in between keep the question', async () => {
    start();
    await opened();
    await userEvent.click(button('New'));
    await userEvent.click(button('Undo'));
    await userEvent.fill(control('buyer-name'), 'Somebody Else GmbH');
    expect(asked('buyer')).toBe(true);
  });

  test('New leaves no question behind for a blank invoice', async () => {
    start();
    await opened();
    await userEvent.click(button('New'));
    await userEvent.fill(control('buyer-name'), 'Somebody Else GmbH');
    expect(asked('buyer')).toBe(false);
  });

  const steps = [
    'open',
    'openSeller',
    'openSeller',
    'new',
    'undo',
    'undo',
    'dismiss',
    'buyerName',
    'buyerName',
    'buyerName',
    'sellerName',
    'buyerCountry',
    'confirmBuyer',
    'confirmSeller',
    'typeBuyerAddress',
  ] as const;

  test('in any order of the buttons and typing, an unconfirmed old address is never downloaded', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.constantFrom(...steps), { maxLength: 7 }), async (rest) => {
        const order = ['open', ...rest, 'buyerName'];
        saved = [];
        start();
        type Pending = Map<string, { name: string; country: string }>;
        let pending: Pending = new Map();
        let undo: Pending | undefined;
        const names = ['Next Customer BV', 'Fennel Works BV', 'Harbor Test BV'];
        let turn = 0;
        for (const step of order) {
          turn += 1;
          if (step === 'open') {
            undo = new Map(pending);
            const form = fixture();
            await userEvent.upload(
              fileInput('xml'),
              new File([toXml(form)], 'invoice.xml', { type: 'application/xml' }),
            );
            await expect.poll(() => notice()).toContain('Opened as a start');
            pending = new Map([
              ['seller', { name: form.seller.name, country: form.seller.country }],
              ['buyer', { name: form.buyer.name, country: form.buyer.country }],
            ]);
          } else if (step === 'openSeller') {
            undo = new Map(pending);
            await userEvent.upload(
              fileInput('json'),
              new File([sellerToFile(fixture())], 'seller.json', { type: 'application/json' }),
            );
            await expect.poll(() => notice()).toContain('Seller opened');
            pending.delete('seller');
          } else if (step === 'new') {
            undo = new Map(pending);
            await userEvent.click(button('New'));
            pending = new Map();
          } else if (step === 'undo') {
            const found = document.querySelector('#notice button');
            if (found instanceof HTMLButtonElement && found.textContent === 'Undo') {
              await userEvent.click(found);
              pending = undo ?? new Map();
              undo = undefined;
            }
          } else if (step === 'dismiss') {
            const found = [...document.querySelectorAll('#notice button')].find(
              (item) => item.textContent === 'Dismiss',
            );
            if (found instanceof HTMLButtonElement) {
              await userEvent.click(found);
              undo = undefined;
            }
          } else if (step === 'buyerName') {
            await userEvent.fill(control('buyer-name'), names[turn % names.length] ?? '');
          } else if (step === 'sellerName') {
            await userEvent.fill(control('seller-name'), names[turn % names.length] ?? '');
          } else if (step === 'buyerCountry') {
            await userEvent.selectOptions(control('buyer-country'), turn % 2 === 0 ? 'NL' : 'BE');
          } else if (step === 'typeBuyerAddress') {
            await userEvent.selectOptions(control('buyer-scheme'), '0208');
            await userEvent.fill(control('buyer-endpoint'), '0123456749');
            pending.delete('buyer');
          } else {
            const side = step === 'confirmBuyer' ? 'buyer' : 'seller';
            const found = document.querySelector(`#${side}-endpoint-error button`);
            if (found instanceof HTMLButtonElement) {
              await userEvent.click(found);
              pending.delete(side);
            }
          }
        }
        await userEvent.fill(control('number'), '2026-070');
        await userEvent.fill(control('dueDate'), '2027-01-28');
        const must = ['seller', 'buyer'].filter((side) => {
          const then = pending.get(side);
          return (
            then !== undefined &&
            (then.name !== control(`${side}-name`).value ||
              then.country !== control(`${side}-country`).value)
          );
        });
        const before = saved.length;
        await userEvent.click(button('Download XML'));
        if (must.length > 0) {
          expect(saved.length, `${must.join()} after ${order.join()}`).toBe(before);
          expect(ledger()).toMatch(/\d+ to fix/);
        }
      }),
      { numRuns: 50 },
    );
  }, 120_000);
});

describe('an address the page made stays tied to its number, whatever was done in between', () => {
  async function dutchCustomer(): Promise<void> {
    await userEvent.selectOptions(control('buyer-country'), 'NL');
    await userEvent.selectOptions(control('buyer-legalScheme'), '0106');
    await userEvent.fill(control('buyer-legal'), '87654329');
    await userEvent.tab();
    expect(control('buyer-endpoint').value).toBe('87654329');
  }

  async function nextCustomerWithoutNumber(): Promise<void> {
    await userEvent.fill(control('buyer-name'), 'Next Customer AG');
    await userEvent.fill(control('buyer-legal'), '');
    await userEvent.selectOptions(control('buyer-country'), 'CH');
    await userEvent.tab();
  }

  test('Open seller in between: the old address goes when its number goes', async () => {
    start();
    await dutchCustomer();
    const file = new File([sellerToFile(fixture())], 'seller.json', { type: 'application/json' });
    await userEvent.upload(fileInput('json'), file);
    await expect.poll(() => notice()).toContain('Seller opened');
    await nextCustomerWithoutNumber();
    expect(control('buyer-endpoint').value).toBe('');
  });

  test('New and Undo in between: the same', async () => {
    start();
    await dutchCustomer();
    await userEvent.click(button('New'));
    await userEvent.click(button('Undo'));
    await nextCustomerWithoutNumber();
    expect(control('buyer-endpoint').value).toBe('');
  });

  test('a typed address is asked about when the customer changed', async () => {
    start();
    await userEvent.fill(control('buyer-name'), 'First Customer BV');
    await userEvent.selectOptions(control('buyer-scheme'), '0088');
    await userEvent.fill(control('buyer-endpoint'), '1234567890128');
    await userEvent.fill(control('buyer-name'), 'Second Customer BV');
    expect(document.getElementById('buyer-endpoint-error')?.textContent).toContain(
      'before the customer changed',
    );
    await userEvent.click(button('1234567890128'));
    expect(document.getElementById('buyer-endpoint-error')?.textContent).not.toContain(
      'before the customer changed',
    );
  });

  test.each(['Klant A ', ' Klant A', 'Klant  A', '  Klant  A  '])(
    'a name typed as "%s" is answered by typing the address and by one click',
    async (name) => {
      const form = fixture();
      form.buyer.name = 'First Customer BV';
      form.buyer.scheme = '';
      form.buyer.endpoint = '';
      const handle = start();
      handle.set(form);
      const question = (): string =>
        document.getElementById('buyer-endpoint-error')?.textContent ?? '';
      await userEvent.fill(control('buyer-name'), name);
      await userEvent.selectOptions(control('buyer-scheme'), '0088');
      await userEvent.fill(control('buyer-endpoint'), '1234567890128');
      expect(question()).not.toContain('before the customer changed');
      await userEvent.fill(control('buyer-name'), 'Second Customer BV');
      await userEvent.fill(control('buyer-name'), name);
      await userEvent.fill(control('buyer-name'), ` Other ${name}`);
      await userEvent.click(button('1234567890128'));
      expect(question()).not.toContain('before the customer changed');
      await userEvent.click(button('Download XML'));
      expect(saved).toHaveLength(1);
    },
  );

  test('a name with spaces typed after the address is not asked about', async () => {
    start();
    await userEvent.selectOptions(control('buyer-scheme'), '0088');
    await userEvent.fill(control('buyer-endpoint'), '1234567890128');
    await userEvent.fill(control('buyer-name'), ' Klant  A ');
    expect(document.getElementById('buyer-endpoint-error')?.textContent).not.toContain(
      'before the customer changed',
    );
  });

  test('a typed address before the country is chosen is not asked about', async () => {
    start();
    await userEvent.fill(control('buyer-name'), 'First Customer BV');
    await userEvent.selectOptions(control('buyer-country'), '');
    await userEvent.selectOptions(control('buyer-scheme'), '0088');
    await userEvent.fill(control('buyer-endpoint'), '1234567890128');
    await userEvent.selectOptions(control('buyer-country'), 'NL');
    expect(document.getElementById('buyer-endpoint-error')?.textContent).not.toContain(
      'before the customer changed',
    );
  });

  test('a typed address before the name is typed is not asked about', async () => {
    start();
    await userEvent.selectOptions(control('buyer-scheme'), '0088');
    await userEvent.fill(control('buyer-endpoint'), '1234567890128');
    await userEvent.fill(control('buyer-name'), 'First Customer BV');
    expect(document.getElementById('buyer-endpoint-error')?.textContent).not.toContain(
      'before the customer changed',
    );
  });
});

describe('the print in the engine of Safari', () => {
  const agents: [string, boolean][] = [
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
      true,
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1',
      true,
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
      false,
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0',
      false,
    ],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 15.0; rv:140.0) Gecko/20100101 Firefox/140.0', false],
  ];

  test.each(agents)('%s is Safari: %s', (agent, expected) => {
    expect(isSafari(agent)).toBe(expected);
  });

  test('every sheet has the invoice number and none promises a page count', () => {
    const handle = start({ safari: true });
    const form = fixture();
    form.number = '2026-070';
    form.lines = Array.from({ length: 40 }, (_unused, index) => ({
      ...blankLine(),
      name: `Line ${index + 1} of the work`,
      price: '10.50',
    }));
    handle.set(form);
    const heads = [...document.querySelectorAll('#sheet [data-role="head"]')].map(
      (item) => item.textContent,
    );
    expect(heads.length).toBeGreaterThan(1);
    expect(new Set(heads)).toEqual(new Set(['Invoice 2026-070']));
  });

  test('the other engines count the sheets', () => {
    const handle = start();
    const form = fixture();
    form.number = '2026-070';
    handle.set(form);
    expect(document.querySelector('#sheet [data-role="head"]')?.textContent).toBe(
      'Invoice 2026-070, page 1 of 1',
    );
  });
});

describe('a seller from a file', () => {
  test('is not asked about because of the seller of an earlier opened invoice', async () => {
    start();
    const file = new File([toXml(fixture())], 'invoice.xml', { type: 'application/xml' });
    await userEvent.upload(fileInput('xml'), file);
    await expect.poll(() => notice()).toContain('Opened as a start');
    const other = fixture();
    other.seller.name = 'Another Seller BV';
    const seller = new File([sellerToFile(other)], 'seller.json', { type: 'application/json' });
    await userEvent.upload(fileInput('json'), seller);
    await expect.poll(() => notice()).toContain('Seller opened');
    expect(document.getElementById('seller-endpoint-error')?.textContent).not.toContain(
      'before the customer changed',
    );
    expect(ledger()).not.toContain('before the customer changed');
  });

  test('keeps the address of the file when its numbers are touched, and is asked about when the name changes', async () => {
    start();
    await userEvent.selectOptions(control('seller-country'), 'NL');
    await userEvent.selectOptions(control('seller-legalScheme'), '0106');
    await userEvent.fill(control('seller-legal'), '87654329');
    await userEvent.tab();
    expect(control('seller-endpoint').value).toBe('87654329');
    const other = fixture();
    other.seller.legalScheme = '0106';
    other.seller.legalId = '12345678';
    other.seller.scheme = '0088';
    other.seller.endpoint = '1234567890128';
    const seller = new File([sellerToFile(other)], 'seller.json', { type: 'application/json' });
    await userEvent.upload(fileInput('json'), seller);
    await expect.poll(() => notice()).toContain('Seller opened');
    await userEvent.fill(control('seller-legal'), '87654329');
    await userEvent.tab();
    expect(control('seller-endpoint').value).toBe('1234567890128');
    await userEvent.fill(control('seller-name'), 'Somebody Else BV');
    expect(document.getElementById('seller-endpoint-error')?.textContent).toContain(
      'before the customer changed',
    );
  });
});

describe('what the numbers beside an address say', () => {
  async function party(
    country: string,
    scheme: string,
    endpoint: string,
    vat: string,
    legalScheme = '',
    legal = '',
  ): Promise<string> {
    const handle = start();
    const form = fixture();
    form.buyer = { ...form.buyer, country, vat, scheme, endpoint, legalScheme, legalId: legal };
    handle.set(form);
    return document.getElementById('buyer-endpoint-error')?.textContent ?? '';
  }

  test.each([
    [
      'a French electronic address beside the French VAT number',
      'FR',
      '0225',
      '123456789_COMPTA',
      'FR12784301772',
    ],
    [
      'a Leitweg-ID beside the German VAT number',
      'DE',
      '0204',
      '04011000-1234512345-06',
      'DE123456788',
    ],
    ['the KvK number beside the Dutch VAT number', 'NL', '0106', '12345678', 'NL123456782B01'],
    ['the same VAT number', 'NL', '9944', 'NL123456782B01', 'NL123456782B01'],
    ['a GLN, which belongs to nobody', 'NL', '0088', '4012345000009', 'NL123456782B01'],
  ])('%s: nothing is said', async (_name, country, scheme, endpoint, vat) => {
    expect(await party(country, scheme, endpoint, vat)).not.toContain('Differs');
  });

  test.each([
    [
      'the KvK number of a Dutch company beside a Belgian VAT number',
      'BE',
      '0106',
      '12345678',
      'BE0123456749',
    ],
    ['another Swedish organisation number', 'SE', '0007', '2120000787', 'SE556016024301'],
  ])('%s: it is said', async (_name, country, scheme, endpoint, vat) => {
    expect(await party(country, scheme, endpoint, vat)).toContain('Differs');
  });

  test.each([
    ['SE', 'SE212000078701', '0007', '2120000787'],
    ['DK', 'DK12345678', '0184', '12345678'],
    ['NO', 'NO745707327MVA', '0192', '745707327'],
    ['FI', 'FI04944842', '0216', '003704944842'],
  ])('the VAT number of %s gives the address', async (country, vat, scheme, endpoint) => {
    start();
    await userEvent.selectOptions(control('buyer-country'), country);
    await userEvent.fill(control('buyer-vat'), vat);
    await userEvent.tab();
    expect(control('buyer-scheme').value).toBe(scheme);
    expect(control('buyer-endpoint').value).toBe(endpoint);
  });
});

describe('the first click', () => {
  test('on Download works after typing in a field that is rebuilt when it is left', async () => {
    const handle = start();
    handle.set(fixture());
    await userEvent.fill(control('buyer-vat'), 'de123456788');
    await userEvent.click(button('Download XML'));
    expect(saved).toHaveLength(1);
  });
});

describe('the address and the registration number, once more', () => {
  test('choosing the registration type fills the address', async () => {
    start();
    await userEvent.selectOptions(control('buyer-country'), 'NL');
    await userEvent.fill(control('buyer-legal'), '12345678');
    await userEvent.tab();
    expect(control('buyer-endpoint').value).toBe('');
    await userEvent.selectOptions(control('buyer-legalScheme'), '0106');
    expect(control('buyer-endpoint').value).toBe('12345678');
  });

  test('choosing the country fills the address when the VAT number needs it', async () => {
    start();
    await userEvent.fill(control('buyer-vat'), '123456788');
    await userEvent.tab();
    expect(control('buyer-endpoint').value).toBe('');
    await userEvent.selectOptions(control('buyer-country'), 'DE');
    expect(control('buyer-endpoint').value).toBe('DE123456788');
  });

  test('emptying the address by hand gives it back to the page', async () => {
    start();
    await userEvent.selectOptions(control('buyer-country'), 'NL');
    await userEvent.selectOptions(control('buyer-legalScheme'), '0106');
    await userEvent.type(control('buyer-endpoint'), '99999999');
    await userEvent.fill(control('buyer-legal'), '12345678');
    await userEvent.tab();
    expect(control('buyer-endpoint').value).toBe('99999999');
    await userEvent.clear(control('buyer-endpoint'));
    await userEvent.fill(control('buyer-legal'), '87654321');
    await userEvent.tab();
    expect(control('buyer-endpoint').value).toBe('87654321');
  });
});

describe('the sheets of the print', () => {
  test('every sheet has its number and its column heads, every line is on one sheet, the totals are on the last', () => {
    const handle = start();
    const form = fixture();
    form.lines = Array.from({ length: 70 }, (_unused, index) => ({
      ...blankLine(),
      name: `Line ${index + 1} ${'work '.repeat(index % 9)}`.trim(),
      price: '10.50',
    }));
    handle.set(form);
    const pages = [...document.querySelectorAll('#sheet [data-page]')];
    expect(pages.length).toBeGreaterThan(2);
    const names: string[] = [];
    pages.forEach((page, index) => {
      expect(page.querySelector('[data-role="head"]')?.textContent).toBe(
        `Invoice 2026-001, page ${index + 1} of ${pages.length}`,
      );
      const rows = [...page.querySelectorAll('[data-role="lines"] tbody tr')];
      if (rows.length > 0) {
        expect(page.querySelectorAll('[data-role="lines"] thead th')).toHaveLength(6);
      }
      names.push(...rows.map((row) => row.querySelector('td')?.textContent ?? ''));
      expect(page.querySelector('[data-role="totals"]') !== null).toBe(index === pages.length - 1);
    });
    expect(names).toEqual(form.lines.map((line) => line.name));
    expect(pages[0]?.textContent).toContain('Fennel Works BV');
    expect(pages[1]?.textContent).not.toContain('Fennel Works BV');
  });
});
