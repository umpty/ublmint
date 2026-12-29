import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import markup from '../../index.html?raw';
import '../../src/tokens.css';
import '../../src/base.css';
import '../../src/page.css';
import { suggestAddress } from '../../src/checks.ts';
import { sellerToFile } from '../../src/exchange.ts';
import { blankForm, type Form, normalise } from '../../src/model.ts';
import { type Handle, mount } from '../../src/view.ts';
import { toXml } from '../../src/xml.ts';
import { fixtures } from '../support/fixtures.ts';

type Side = 'seller' | 'buyer';
type Typed = { endpoint: string; name: string; country: string };

function control(id: string): HTMLInputElement | HTMLSelectElement {
  const found = document.getElementById(id);
  if (!(found instanceof HTMLInputElement || found instanceof HTMLSelectElement)) {
    throw new Error(`no control ${id}`);
  }
  return found;
}

function write(id: string, value: string): boolean {
  const found = control(id);
  found.value = value;
  if (found.value !== value) {
    return false;
  }
  found.dispatchEvent(
    new Event(found instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
  );
  found.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  return true;
}

async function upload(kind: string, file: File): Promise<void> {
  const found = document.querySelector(`input[type=file][accept*=${kind}]`);
  if (!(found instanceof HTMLInputElement)) {
    throw new Error('no file input');
  }
  const transfer = new DataTransfer();
  transfer.items.add(file);
  found.files = transfer.files;
  const notice = document.getElementById('notice');
  const waiting = notice?.firstElementChild ?? null;
  found.dispatchEvent(new Event('change', { bubbles: true }));
  for (let tries = 0; tries < 400 && notice?.firstElementChild === waiting; tries += 1) {
    await new Promise((done) => setTimeout(done, 1));
  }
}

function press(label: string): boolean {
  const found = [...document.querySelectorAll('button')].find((item) => item.textContent === label);
  found?.click();
  return found !== undefined;
}

const customers = [
  'Next Customer BV',
  'Fennel Works BV',
  'Harbor Test GmbH',
  'Klant A ',
  ' Klant  B',
];
const registrations = ['', '87654329'];
const vats = ['', 'NL123456782B01', 'DE123456788'];
const countries = ['NL', 'DE', 'CH', 'BE'];
const addresses = ['1234567890128', '4006381333931'];

const steps = [
  'open',
  'openSeller',
  'new',
  'undo',
  'dismiss',
  'name',
  'country',
  'registration',
  'vat',
  'typeAddress',
  'confirm',
  'download',
] as const;

const order = fc.array(
  fc.record({
    step: fc.constantFrom(...steps),
    side: fc.constantFrom<Side>('seller', 'buyer'),
    pick: fc.nat(9),
  }),
  { minLength: 1, maxLength: 9 },
);

const starts = ['blank', 'registration', 'vat'] as const;

/** A whole invoice, typed: no address yet, and the page is then given the numbers it makes one from. */
function begin(handle: Handle, base: Form, start: (typeof starts)[number]): void {
  if (start === 'blank') {
    handle.set({ ...blankForm(), issueDate: '2026-12-29' });
    return;
  }
  const none = { scheme: '', endpoint: '', legalScheme: '', legalId: '' };
  handle.set({
    ...structuredClone(base),
    seller: { ...base.seller, ...none },
    buyer: { ...base.seller, ...none, name: 'Harbor Test GmbH', vat: '' },
  });
  for (const side of ['seller', 'buyer'] as const) {
    if (start === 'registration') {
      write(`${side}-legalScheme`, '0106');
      write(`${side}-legal`, '87654329');
    } else {
      write(`${side}-vat`, 'NL123456782B01');
    }
  }
}

describe('where an address comes from', () => {
  test('after any order of buttons and fields, a downloaded address is typed or confirmed for this customer, or made from a number in the form', async () => {
    document.body.replaceWith(new DOMParser().parseFromString(markup, 'text/html').body);
    let saved = 0;
    let checked = 0;
    let made = 0;
    const handle: Handle = mount(document.body, {
      today: () => '2026-12-29',
      save: () => {
        saved += 1;
      },
      print: () => undefined,
    });
    const base = fixtures()[0];
    if (base === undefined) {
      throw new Error('no fixture');
    }

    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...starts), order, async (start, steps) => {
        begin(handle, base, start);
        press('Dismiss');
        const run = [...steps, { step: 'download' as const, side: 'buyer' as const, pick: 0 }];
        let typed = new Map<Side, Typed>();
        let undo: Map<Side, Typed> | undefined;
        const read = (side: Side): Typed => ({
          endpoint: control(`${side}-endpoint`).value,
          name: normalise(handle.form())[side].name,
          country: control(`${side}-country`).value,
        });
        for (const { step, side, pick } of run) {
          for (const [each, mine] of typed) {
            typed.set(each, {
              endpoint: mine.endpoint,
              name: mine.name === '' ? normalise(handle.form())[each].name : mine.name,
              country: mine.country === '' ? control(`${each}-country`).value : mine.country,
            });
          }
          if (step === 'open') {
            undo = new Map(typed);
            await upload(
              'xml',
              new File([toXml(structuredClone(base))], 'invoice.xml', { type: 'application/xml' }),
            );
            typed = new Map();
            for (const each of ['seller', 'buyer'] as const) {
              if (read(each).endpoint !== '') {
                typed.set(each, read(each));
              }
            }
          } else if (step === 'openSeller') {
            undo = new Map(typed);
            await upload(
              'json',
              new File([sellerToFile(structuredClone(base))], 'seller.json', {
                type: 'application/json',
              }),
            );
            typed.delete('seller');
            if (read('seller').endpoint !== '') {
              typed.set('seller', read('seller'));
            }
          } else if (step === 'new') {
            undo = new Map(typed);
            press('New');
            typed = new Map();
          } else if (step === 'undo') {
            if (press('Undo')) {
              typed = undo ?? new Map();
              undo = undefined;
            }
          } else if (step === 'dismiss') {
            press('Dismiss');
            undo = undefined;
          } else if (step === 'name') {
            write(`${side}-name`, customers[pick % customers.length] ?? '');
          } else if (step === 'country') {
            write(`${side}-country`, countries[pick % countries.length] ?? 'NL');
          } else if (step === 'registration') {
            const value = registrations[pick % registrations.length] ?? '';
            write(`${side}-legalScheme`, value === '' ? '' : '0106');
            write(`${side}-legal`, value);
          } else if (step === 'vat') {
            write(`${side}-vat`, vats[pick % vats.length] ?? '');
          } else if (step === 'typeAddress') {
            if (write(`${side}-scheme`, '0088')) {
              write(`${side}-endpoint`, addresses[pick % addresses.length] ?? '');
              typed.set(side, read(side));
            }
          } else if (step === 'confirm') {
            const found = document.querySelector(`#${side}-endpoint-error button`);
            if (found instanceof HTMLButtonElement) {
              found.click();
              typed.set(side, read(side));
              expect(
                document.getElementById(`${side}-endpoint-error`)?.textContent,
                `one click answers, after ${run.map((item) => item.step).join()}`,
              ).not.toContain('before the customer changed');
            }
          } else {
            write('number', '2026-070');
            write('dueDate', '2027-01-28');
            const before = saved;
            press('Download XML');
            if (saved === before) {
              expect(document.getElementById('ledger')?.textContent).toMatch(/\d+ to fix/);
              continue;
            }
            checked += 1;
            const form = normalise(handle.form());
            for (const each of ['seller', 'buyer'] as const) {
              const party = form[each];
              const found = suggestAddress(party);
              const mine = typed.get(each);
              const fromNumber =
                found !== undefined && found.scheme === party.scheme && found.id === party.endpoint;
              const forThisCustomer =
                mine !== undefined &&
                mine.endpoint === party.endpoint &&
                mine.name === party.name &&
                mine.country === party.country;
              made += fromNumber && !forThisCustomer ? 1 : 0;
              expect(
                fromNumber || forThisCustomer,
                `${each} ${party.scheme} ${party.endpoint} from ${start} after ${run.map((item) => item.step).join()}`,
              ).toBe(true);
            }
          }
        }
      }),
      { numRuns: 5000 },
    );
    expect(checked, 'downloads that were looked at').toBeGreaterThan(500);
    expect(made, 'addresses the page made itself among them').toBeGreaterThan(500);
  }, 900_000);
});
