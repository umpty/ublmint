import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { check } from '../../src/checks.ts';
import { blankLine, type Form } from '../../src/model.ts';
import { toXml } from '../../src/xml.ts';
import { fixtures } from '../support/fixtures.ts';
import { expect, expectAccessible, test } from './site.ts';

async function fill(page: Page, values: Record<string, string>): Promise<void> {
  for (const [id, value] of Object.entries(values)) {
    const control = page.locator(`#${id}`);
    if ((await control.evaluate((element) => element.tagName)) === 'SELECT') {
      await control.selectOption(value);
    } else {
      await control.fill(value);
    }
  }
}

const invoice = {
  number: '2026-001',
  issueDate: '2026-12-29',
  dueDate: '2027-01-28',
  buyerRef: 'PO-17',
  'seller-name': 'Fennel Works BV',
  'seller-scheme': '9944',
  'seller-endpoint': 'NL123456782B01',
  'seller-street': 'Kade 4',
  'seller-postcode': '3511 AA',
  'seller-city': 'Utrecht',
  'seller-country': 'NL',
  'seller-vat': 'NL123456782B01',
  'seller-legalScheme': '0106',
  'seller-legal': '12345678',
  'buyer-name': 'Harbor Test GmbH',
  'buyer-scheme': '9930',
  'buyer-endpoint': 'DE123456788',
  'buyer-street': 'Hafenweg 9',
  'buyer-postcode': '20457',
  'buyer-city': 'Hamburg',
  'buyer-country': 'DE',
  'buyer-vat': 'DE123456788',
  'line-0-name': 'Consulting',
  'line-0-quantity': '10',
  'line-0-unit': 'HUR',
  'line-0-price': '125',
  iban: 'NL91ABNA0417164300',
};

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

test('a person fills the form and downloads the XML', async ({ page }) => {
  await fill(page, invoice);
  const ledger = page.locator('#ledger');
  await expect(ledger).toContainText('Total without VAT1,250.00 EUR');
  await expect(ledger).toContainText('VAT 21%262.50 EUR');
  await expect(ledger).toContainText('To pay1,512.50 EUR');
  await expect(ledger).toContainText('Own checks passed');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download XML' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('invoice-2026-001.xml');
  const path = await file.path();
  const xml = await readFile(path, 'utf8');
  expect(xml).toContain('<cbc:PayableAmount currencyID="EUR">1512.50</cbc:PayableAmount>');
  expect(xml).toContain('<cbc:EndpointID schemeID="9944">NL123456782B01</cbc:EndpointID>');
  expect(xml.startsWith('<?xml')).toBe(true);
});

test('what was made opens again as a start for the next invoice', async ({ page }) => {
  await fill(page, invoice);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download XML' }).click();
  const path = await (await download).path();
  await page.reload();
  await page.locator('input[type=file][accept*=xml]').setInputFiles(path);
  await expect(page.locator('#notice')).toContainText('Opened as a start');
  await expect(page.locator('#seller-name')).toHaveValue('Fennel Works BV');
  await expect(page.locator('#number')).toHaveValue('');
  await expect(page.locator('#ledger')).toContainText('To pay1,512.50 EUR');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('#seller-name')).toHaveValue('');
});

test('a file that is not an invoice is refused with the reason', async ({ page }) => {
  await page
    .locator('input[type=file][accept*=xml]')
    .setInputFiles({ name: 'x.xml', mimeType: 'application/xml', buffer: Buffer.from('<a/>') });
  await expect(page.locator('#notice')).toContainText('not a Peppol invoice');
  await expectAccessible(page);
});

test('a missing part is shown next to the field and in the list, and nothing is saved', async ({
  page,
}) => {
  let downloads = 0;
  page.on('download', () => {
    downloads += 1;
  });
  await page.getByRole('button', { name: 'Download XML' }).click();
  await expect(page.locator('#number-error')).toHaveText('The invoice needs a number');
  await expect(page.locator('#number')).toBeFocused();
  await expect(page.locator('#ledger [role=status][data-status]')).toContainText('to fix');
  await expectAccessible(page);
  expect(downloads).toBe(0);
});

test('a fresh line can be removed with one click', async ({ page }) => {
  await page.getByRole('button', { name: 'Add line' }).click();
  await expect(page.locator('#line-1-name')).toBeFocused();
  await page.getByRole('button', { name: 'Remove 2' }).click();
  await expect(page.locator('[data-row=line]')).toHaveCount(1);
});

test('everything can be done with the keyboard', async ({ page }) => {
  await fill(page, invoice);
  await page.locator('#iban').focus();
  const buttons = page.locator('#ledger button');
  await buttons.first().focus();
  const download = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  await download;
});

test('a refused case says why', async ({ page }) => {
  await fill(page, { ...invoice, 'seller-country': 'SE' });
  await expect(page.locator('[data-refused=true]')).toContainText('Not made');
});

test('the print view shows the invoice and hides the form', async ({ page }) => {
  await fill(page, invoice);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('#sheet')).toBeVisible();
  await expect(page.locator('#sheet')).toContainText('Invoice 2026-001');
  await expect(page.locator('#form')).toBeHidden();
  await expect(page.locator('#ledger')).toBeHidden();
});

test('closing leaves nothing in any storage of the browser', async ({ page, context }) => {
  await fill(page, invoice);
  await page.getByRole('button', { name: 'Save seller' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download XML' }).click();
  await download;
  const held = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    cookie: document.cookie,
    caches: await caches.keys(),
    databases: await indexedDB.databases(),
    workers: (await navigator.serviceWorker.getRegistrations()).length,
  }));
  expect(held).toEqual({ local: 0, session: 0, cookie: '', caches: [], databases: [], workers: 0 });
  expect(await context.cookies()).toEqual([]);
  const state = await context.storageState();
  expect(state.cookies).toEqual([]);
  expect(state.origins.flatMap((origin) => origin.localStorage)).toEqual([]);
});

test('the page has no form that a browser could remember', async ({ page }) => {
  await fill(page, invoice);
  expect(await page.locator('form').count()).toBe(0);
  expect(
    await page
      .locator(
        'input:not([autocomplete=off]):not([type=file]):not([type=radio]), select:not([autocomplete=off]), textarea:not([autocomplete=off])',
      )
      .count(),
  ).toBe(0);
});

for (const [day, words] of [
  ['2027-02-21T12:00:00', 'Peppol rules 3.1.0 from 2027-02-22'],
  ['2027-02-22T12:00:00', 'Peppol rules 3.1.0 in force'],
  ['2028-03-01T12:00:00', 'Newer Peppol rules may apply'],
] as const) {
  test(`with the clock at ${day.slice(0, 10)} it says: ${words}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(day));
    await page.reload();
    await expect(page.locator('#ledger')).toContainText(words);
  });
}

for (const [width, height] of [
  [390, 844],
  [1024, 768],
  [1440, 900],
] as const) {
  test(`fits and is accessible at ${width} pixels, with errors and when ready`, async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize({ width, height });
    await page.getByRole('button', { name: 'Download XML' }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    await expectAccessible(page);
    await fill(page, invoice);
    await expect(page.locator('#ledger')).toContainText('Own checks passed');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    await expectAccessible(page);
  });
}

test('a price with two readings is never guessed, and one click decides', async ({ page }) => {
  await page.locator('#line-0-price').fill('1.250');
  await expect(page.locator('#line-0-price-error')).toContainText('1.250');
  await expect(page.locator('#ledger')).toContainText('Total without VAT-');
  await page
    .locator('#line-0-price-error')
    .getByRole('button', { name: '1250', exact: true })
    .click();
  await expect(page.locator('#line-0-price')).toHaveValue('1250');
  await expect(page.locator('#ledger')).toContainText('Total without VAT1,250.00 EUR');
});

test('the print is dark on light also in a dark browser, and a long word stays on the paper', async ({
  page,
}) => {
  await fill(page, {
    ...invoice,
    'line-0-name': `Link ${'x'.repeat(90)}`,
    'line-0-price': '99999999.99',
    'line-0-quantity': '9999',
  });
  await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
  await page.setViewportSize({ width: 794, height: 1123 });
  const sheet = page.locator('#sheet');
  await expect(sheet).toBeVisible();
  const colour = await sheet
    .locator('p')
    .first()
    .evaluate((element) => getComputedStyle(element).color);
  const [red = 255, green = 255, blue = 255] = colour.match(/[\d.]+/g)?.map(Number) ?? [];
  expect(red + green + blue).toBeLessThan(300);
  const background = await page.evaluate(
    () => getComputedStyle(document.documentElement).backgroundColor,
  );
  expect(['rgba(0, 0, 0, 0)', 'transparent']).toContain(background);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(794);
  const outside = await sheet
    .locator('td, th, dd, p')
    .evaluateAll((items) =>
      items
        .filter((item) => item.getBoundingClientRect().right > 794 + 1)
        .map((item) => item.textContent),
    );
  expect(outside).toEqual([]);
  const align = await sheet
    .locator('[data-role=lines] tbody td:last-child')
    .first()
    .evaluate((element) => getComputedStyle(element).textAlign);
  expect(['right', 'end']).toContain(align);
});

test('the contact has an arrow in every engine', async ({ page }) => {
  const display = await page
    .locator('summary')
    .first()
    .evaluate((element) => getComputedStyle(element).display);
  expect(display).toBe('list-item');
});

async function open(page: Page, form: Form): Promise<void> {
  const outcome = check(form);
  if (outcome.status !== 'ready') {
    throw new Error(`not ready: ${JSON.stringify(outcome)}`);
  }
  await page.locator('input[type=file][accept*=xml]').setInputFiles({
    name: 'invoice.xml',
    mimeType: 'application/xml',
    buffer: Buffer.from(toXml(outcome.form)),
  });
  await expect(page.locator('#notice')).toContainText('Opened as a start');
  await page.locator('#number').fill('2026-070');
  await page.locator('#dueDate').fill('2027-01-28');
}

function invoiceOf(lines: Form['lines']): Form {
  const found = fixtures()[0];
  if (found === undefined) {
    throw new Error('no fixture');
  }
  return { ...structuredClone(found), lines };
}

const papers = [
  { name: 'A4', width: 717 },
  { name: 'Letter', width: 740 },
];
const safariPapers = [
  { name: 'A4', width: 672 },
  { name: 'Letter', width: 692 },
];

const descriptions: Record<string, (index: number) => string> = {
  capitals: (index) =>
    `REGEL ${String(index + 1).padStart(3, '0')} ONDERHOUDSWERKZAAMHEDEN WARMWATERINSTALLATIE HOOFDGEBOUW`,
  word: (index) => `W${index + 1}${'X'.repeat(90)}`,
  plain: (index) => `Line ${index + 1} ${'of the work '.repeat(index % 7)}`.trim(),
  longest: () => 'W'.repeat(240),
};

for (const kind of Object.keys(descriptions)) {
  for (const count of [1, 3, 8, 20, 40]) {
    test(`${count} lines of ${kind}: every sheet fits A4 and Letter and has its invoice number and column heads`, async ({
      page,
      browserName,
    }) => {
      test.slow();
      const describe = descriptions[kind] ?? ((index: number) => `Line ${index}`);
      const lines = Array.from({ length: count }, (_unused, index) => ({
        ...blankLine(),
        name: describe(index),
        price: '10.50',
      }));
      await open(page, invoiceOf(lines));
      await page.emulateMedia({ media: 'print' });
      const safari = browserName === 'webkit';
      for (const paper of safari ? safariPapers : papers) {
        await page.setViewportSize({ width: paper.width, height: 1000 });
        const sheets = await page.locator('#sheet [data-page]').evaluateAll((items) =>
          items.map((item) => ({
            height: item.getBoundingClientRect().height,
            head: item.querySelector('[data-role=head]')?.textContent ?? '',
            heads: item.querySelectorAll('[data-role=lines] thead th').length,
            rows: item.querySelectorAll('[data-role=lines] tbody tr').length,
          })),
        );
        expect(sheets.length).toBeLessThanOrEqual(kind === 'longest' ? count + 2 : safari ? 12 : 9);
        if (count <= 3 && kind === 'plain') {
          expect(sheets.length, 'a few lines fit one sheet').toBe(1);
        }
        sheets.forEach((sheet, index) => {
          expect(sheet.height, `${paper.name} sheet ${index + 1}`).toBeLessThanOrEqual(
            (safari ? 890 : 940) + 1,
          );
          expect(sheet.head).toBe(
            safari ? 'Invoice 2026-070' : `Invoice 2026-070, page ${index + 1} of ${sheets.length}`,
          );
          expect(sheet.heads).toBe(sheet.rows > 0 ? 6 : 0);
        });
        expect(sheets.reduce((total, sheet) => total + sheet.rows, 0)).toBe(count);
        if (browserName === 'chromium') {
          const pdf = await page.pdf({ format: paper.name === 'A4' ? 'A4' : 'Letter' });
          const pages = pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? [];
          expect(pages.length, `${paper.name} pages in the PDF`).toBe(sheets.length);
        }
      }
    });
  }
}

for (const quantity of ['12345.6789', '9876543210.1234']) {
  test(`a long quantity (${quantity}) never prints over the price`, async ({ page }) => {
    await open(
      page,
      invoiceOf([{ ...blankLine(), name: 'Pipe', quantity, unit: 'MTR', price: '10.50' }]),
    );
    await page.setViewportSize({ width: 717, height: 1000 });
    await page.emulateMedia({ media: 'print' });
    const overlap = await page.locator('#sheet [data-role=lines] tbody tr').evaluate((row) => {
      const cells = [...row.querySelectorAll('td')];
      return cells.flatMap((cell, index) => {
        const next = cells[index + 1];
        const range = document.createRange();
        range.selectNodeContents(cell);
        const box = [...range.getClientRects()].reduce((end, rect) => Math.max(end, rect.right), 0);
        const edge = cell.getBoundingClientRect().right;
        return box > edge + 0.5 || (next !== undefined && box > next.getBoundingClientRect().left)
          ? [`${cell.textContent} runs to ${Math.round(box)} of ${Math.round(edge)}`]
          : [];
      });
    });
    expect(overlap).toEqual([]);
  });
}

for (const currency of ['EUR', 'HUF', 'SEK', 'GBP']) {
  test(`printed amounts never break over two lines, from a hundred thousand up, in ${currency}`, async ({
    page,
  }) => {
    const form = invoiceOf([
      { ...blankLine(), name: 'Small', quantity: '1', price: '1250.50' },
      {
        ...blankLine(),
        name: 'Hundred thousand',
        quantity: '3',
        price: '131 000.30'.replace(' ', ''),
      },
      {
        ...blankLine(),
        name: 'A very large amount of work',
        quantity: '9999',
        price: '99999999.99',
        discountKind: 'percent',
        discount: '12.5',
      },
    ]);
    form.currency = currency;
    await open(page, form);
    await page.emulateMedia({ media: 'print' });
    for (const width of [718, 640]) {
      await page.setViewportSize({ width, height: 1000 });
      const broken = await page.locator('#sheet td:nth-child(n+3), #sheet dd').evaluateAll(
        (cells, wide) =>
          cells
            .filter((cell) => {
              const range = document.createRange();
              range.selectNodeContents(cell);
              const tops = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
              return tops.size > 1 || (wide && cell.getBoundingClientRect().right > 720);
            })
            .map(
              (cell) =>
                `${cell.textContent} right ${Math.round(cell.getBoundingClientRect().right)} of ${innerWidth}, ${cell.tagName}`,
            ),
        width === 718,
      );
      expect(broken, `at ${width}`).toEqual([]);
    }
  });
}
