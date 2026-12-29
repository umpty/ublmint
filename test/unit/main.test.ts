import { expect, test, vi } from 'vitest';
import markup from '../../index.html?raw';
import { save } from '../../src/download.ts';

test('the page mounts itself with the clock of the browser', async () => {
  document.body.replaceWith(new DOMParser().parseFromString(markup, 'text/html').body);
  await import('../../src/main.ts');
  expect(document.querySelectorAll('#form fieldset').length).toBeGreaterThan(3);
  expect(
    document.getElementById('issueDate')?.getAttribute('id') === 'issueDate'
      ? (document.querySelector<HTMLInputElement>('#issueDate')?.value ?? '')
      : '',
  ).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

test('the revoke of a download runs after ten seconds', () => {
  vi.useFakeTimers();
  const revoked: string[] = [];
  const original = URL.revokeObjectURL;
  URL.revokeObjectURL = (url: string) => {
    revoked.push(url);
  };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = () => undefined;
  try {
    save('a.xml', 'x');
    expect(revoked).toEqual([]);
    vi.advanceTimersByTime(10_000);
    expect(revoked).toHaveLength(1);
  } finally {
    URL.revokeObjectURL = original;
    HTMLAnchorElement.prototype.click = click;
    vi.useRealTimers();
  }
});

test('a download is a link to a local file with the name and the content, taken out of the page again', async () => {
  const made: { name: string; href: string; text: string }[] = [];
  const original = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    made.push({ name: this.download, href: this.href, text: '' });
    expect(document.body.contains(this)).toBe(true);
  };
  try {
    save('invoice-1.xml', '<a>é</a>');
    save('seller.json', '{}');
  } finally {
    HTMLAnchorElement.prototype.click = original;
  }
  expect(made.map((item) => item.name)).toEqual(['invoice-1.xml', 'seller.json']);
  expect(made.every((item) => item.href.startsWith('blob:'))).toBe(true);
  const first = made[0];
  const response = await fetch(first?.href ?? '');
  expect(await response.text()).toBe('<a>é</a>');
  expect(response.headers.get('content-type')).toBe('application/xml;charset=utf-8');
  expect(document.querySelectorAll('a[download]')).toHaveLength(0);
});

test('the first thing on the page says that it is a trial', () => {
  const body = new DOMParser().parseFromString(markup, 'text/html').body;
  expect(body.firstElementChild?.textContent).toBe(
    'Trial version. Do not use for real invoices yet.',
  );
});
