import { lineAmounts, totalsOf } from './calc.ts';
import { check, rules as defaultRules, type Issue, type Outcome, type Rule } from './checks.ts';
import { categories, countries, currencies, schemes, units } from './codes.ts';
import { grouped, plain } from './decimal.ts';
import { h } from './dom.ts';
import { readSellerFile, readXml, sellerToFile, startFrom } from './exchange.ts';
import { blankForm, blankLine, type Form, type LineForm, type PartyForm } from './model.ts';
import { ruleState } from './rules.ts';
import { renderSheet } from './sheet.ts';
import { text } from './text.ts';
import { toXml } from './xml.ts';

export type Env = {
  readonly today: () => string;
  readonly save: (name: string, content: string) => void;
  readonly print: () => void;
  readonly rules?: readonly Rule[];
};

export type Handle = { readonly form: () => Form; readonly set: (form: Form) => void };

type Option = { readonly value: string; readonly label: string };

function find<T extends Element>(root: ParentNode, selector: string, type: new () => T): T {
  const element = root.querySelector(selector);
  if (!(element instanceof type)) {
    throw new Error(`the page has no ${selector}`);
  }
  return element;
}

const schemeOptions: Option[] = schemes.map((entry) => ({
  value: entry.code,
  label: `${entry.label} ${entry.code}`,
}));
const registrationOptions: Option[] = schemes
  .filter((entry) => entry.registration)
  .map((entry) => ({ value: entry.code, label: `${entry.label} ${entry.code}` }));
const countryOptions: Option[] = countries.map((entry) => ({
  value: entry.code,
  label: entry.label,
}));
const unitOptions: Option[] = units.map((entry) => ({ value: entry.code, label: entry.label }));
const currencyOptions: Option[] = currencies.map((code) => ({ value: code, label: code }));
const categoryOptions: Option[] = categories.map((entry) => ({
  value: entry.code,
  label: entry.label,
}));

function categoryLabel(category: string, rate: string): string {
  switch (category) {
    case 'S':
      return `VAT ${rate}%`;
    case 'Z':
      return 'VAT 0%';
    case 'E':
      return 'VAT exempt';
    case 'AE':
      return 'VAT reverse charge';
    default:
      return 'Not subject to VAT';
  }
}

function fileName(form: Form): string {
  const safe = form.number
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${form.kind === 'credit' ? 'credit-note' : 'invoice'}-${safe === '' ? 'draft' : safe}.xml`;
}

export function mount(root: HTMLElement, env: Env): Handle {
  const list = env.rules ?? defaultRules;
  const sheetHost = find(root, '#sheet', HTMLElement);
  const host = find(root, '#form', HTMLElement);
  const ledger = find(root, '#ledger', HTMLElement);
  const notice = find(root, '#notice', HTMLElement);
  let form: Form = { ...blankForm(), issueDate: env.today() };
  const touched = new Set<string>();
  let attempted = false;
  const errors = new Map<string, HTMLElement>();
  let outcome: Outcome = check(form, list);

  function show(message: string, undo?: Form): void {
    notice.replaceChildren();
    if (message === '') {
      return;
    }
    notice.append(h('p', {}, message));
    if (undo !== undefined) {
      const button = h('button', { type: 'button' }, text.undo);
      button.addEventListener('click', () => {
        set(undo);
        show('');
      });
      notice.append(button);
    }
    const dismiss = h('button', { type: 'button' }, text.dismiss);
    dismiss.addEventListener('click', () => show(''));
    notice.append(dismiss);
  }

  function field(
    id: string,
    label: string,
    control: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
    hidden = false,
  ): HTMLElement {
    control.id = id;
    control.setAttribute('autocomplete', 'off');
    const error = h('p', { id: `${id}-error`, 'data-role': 'error' });
    errors.set(id, error);
    control.setAttribute('aria-describedby', error.id);
    control.addEventListener('focusout', () => {
      touched.add(id);
      showErrors();
    });
    return h('div', { 'data-field': id, hidden }, h('label', { for: id }, label), control, error);
  }

  function input(
    id: string,
    label: string,
    get: () => string,
    put: (value: string) => void,
    type = 'text',
  ): HTMLElement {
    const control = h('input', { type, spellcheck: 'false' });
    control.value = get();
    control.addEventListener('input', () => {
      put(control.value);
      update();
    });
    return field(id, label, control);
  }

  function area(
    id: string,
    label: string,
    get: () => string,
    put: (value: string) => void,
  ): HTMLElement {
    const control = h('textarea', { rows: '2' });
    control.value = get();
    control.addEventListener('input', () => {
      put(control.value);
      update();
    });
    return field(id, label, control);
  }

  function choose(
    id: string,
    label: string,
    options: Option[],
    get: () => string,
    put: (value: string) => void,
    blank = true,
  ): HTMLElement {
    const control = h('select');
    if (blank) {
      control.append(h('option', { value: '' }, text.none));
    }
    for (const option of options) {
      control.append(h('option', { value: option.value }, option.label));
    }
    control.value = get();
    control.addEventListener('change', () => {
      put(control.value);
      update();
    });
    return field(id, label, control);
  }

  function partySection(side: 'seller' | 'buyer'): HTMLElement {
    const get = (key: keyof PartyForm) => () => form[side][key];
    const put = (key: keyof PartyForm) => (value: string) => {
      form[side][key] = value;
    };
    const at = (name: string): string => `${side}-${name}`;
    return h(
      'fieldset',
      {},
      h('legend', {}, text[side]),
      input(at('name'), text.name, get('name'), put('name')),
      h(
        'div',
        { 'data-row': 'pair' },
        choose(at('scheme'), text.scheme, schemeOptions, get('scheme'), put('scheme')),
        input(at('endpoint'), text.endpoint, get('endpoint'), put('endpoint')),
      ),
      input(at('street'), text.street, get('street'), put('street')),
      h(
        'div',
        { 'data-row': 'triple' },
        input(at('postcode'), text.postcode, get('postcode'), put('postcode')),
        input(at('city'), text.city, get('city'), put('city')),
        choose(at('country'), text.country, countryOptions, get('country'), put('country')),
      ),
      input(at('vat'), text.vat, get('vat'), put('vat')),
      h(
        'div',
        { 'data-row': 'pair' },
        choose(
          at('legalScheme'),
          text.legalScheme,
          registrationOptions,
          get('legalScheme'),
          put('legalScheme'),
        ),
        input(at('legal'), text.legalId, get('legalId'), put('legalId')),
      ),
      h(
        'details',
        {},
        h('summary', {}, text.contact),
        input(at('contact'), text.contactName, get('contact'), put('contact')),
        h(
          'div',
          { 'data-row': 'pair' },
          input(at('phone'), text.phone, get('phone'), put('phone'), 'tel'),
          input(at('email'), text.email, get('email'), put('email'), 'email'),
        ),
      ),
    );
  }

  function lineRow(index: number): HTMLElement {
    const line = (): LineForm => {
      const found = form.lines[index];
      if (found === undefined) {
        throw new Error('the line is gone');
      }
      return found;
    };
    const at = (name: string): string => `line-${index}-${name}`;
    const remove = h(
      'button',
      { type: 'button', 'aria-label': `${text.removeLine} ${index + 1}` },
      text.removeLine,
    );
    remove.addEventListener('click', () => {
      form.lines.splice(index, 1);
      if (form.lines.length === 0) {
        form.lines.push(blankLine());
      }
      renderLines();
      update();
    });
    const amount = h('output', {
      id: at('amount'),
      'data-role': 'amount',
      'aria-label': `${text.amount} ${index + 1}`,
    });
    return h(
      'div',
      { 'data-row': 'line', role: 'group', 'aria-label': `${text.lines} ${index + 1}` },
      input(
        at('name'),
        text.description,
        () => line().name,
        (v) => (line().name = v),
      ),
      input(
        at('quantity'),
        text.quantity,
        () => line().quantity,
        (v) => (line().quantity = v),
      ),
      choose(
        at('unit'),
        text.unit,
        unitOptions,
        () => line().unit,
        (v) => (line().unit = v),
        false,
      ),
      input(
        at('price'),
        text.price,
        () => line().price,
        (v) => (line().price = v),
      ),
      choose(
        at('discountKind'),
        text.discount,
        [
          { value: 'none', label: text.discountNone },
          { value: 'percent', label: text.discountPercent },
          { value: 'amount', label: text.discountAmount },
        ],
        () => line().discountKind,
        (v) => {
          line().discountKind = v === 'percent' || v === 'amount' ? v : 'none';
        },
        false,
      ),
      input(
        at('discount'),
        text.discount,
        () => line().discount,
        (v) => (line().discount = v),
      ),
      choose(
        at('category'),
        text.category,
        categoryOptions,
        () => line().category,
        (v) => {
          const found = categories.find((entry) => entry.code === v);
          line().category = found?.code ?? 'S';
        },
        false,
      ),
      input(
        at('rate'),
        text.rate,
        () => line().rate,
        (v) => (line().rate = v),
      ),
      h('div', { 'data-field': at('total') }, h('span', {}, text.amount), amount),
      remove,
    );
  }

  const linesHost = h('div', { 'data-role': 'lines' });
  const reasonsHost = h('div', { 'data-role': 'reasons' });
  let shownReasons = '';

  function renderLines(): void {
    for (const key of [...errors.keys()]) {
      if (key.startsWith('line-')) {
        errors.delete(key);
      }
    }
    linesHost.replaceChildren(...form.lines.map((_line, index) => lineRow(index)));
  }

  function renderReasons(): void {
    const used = (['E', 'AE', 'O'] as const).filter((code) =>
      form.lines.some((line) => line.category === code),
    );
    const key = used.join();
    if (key === shownReasons) {
      return;
    }
    shownReasons = key;
    for (const code of ['E', 'AE', 'O']) {
      errors.delete(`reason${code}`);
    }
    reasonsHost.replaceChildren(
      ...used.map((code) => {
        const name = `reason${code}` as const;
        return input(
          name,
          text[name],
          () => form[name],
          (v) => {
            form[name] = v;
          },
        );
      }),
    );
  }

  function build(): void {
    errors.clear();
    const addLine = h('button', { type: 'button' }, text.addLine);
    addLine.addEventListener('click', () => {
      form.lines.push(blankLine());
      renderLines();
      update();
      const last = document.getElementById(`line-${form.lines.length - 1}-name`);
      last?.focus();
    });
    const kind = h(
      'fieldset',
      { 'data-role': 'kind' },
      h('legend', {}, text.kind),
      ...(['invoice', 'credit'] as const).map((value) => {
        const radio = h('input', { type: 'radio', name: 'kind', value, id: `kind-${value}` });
        radio.checked = form.kind === value;
        radio.addEventListener('change', () => {
          form.kind = value;
          update();
        });
        return h('label', {}, radio, text[value]);
      }),
    );
    shownReasons = '';
    host.replaceChildren(
      h(
        'fieldset',
        {},
        h('legend', {}, text.document),
        kind,
        h(
          'div',
          { 'data-row': 'triple' },
          input(
            'number',
            text.number,
            () => form.number,
            (v) => (form.number = v),
          ),
          input(
            'issueDate',
            text.issueDate,
            () => form.issueDate,
            (v) => (form.issueDate = v),
            'date',
          ),
          input(
            'dueDate',
            text.dueDate,
            () => form.dueDate,
            (v) => (form.dueDate = v),
            'date',
          ),
        ),
        h(
          'div',
          { 'data-row': 'triple' },
          choose(
            'currency',
            text.currency,
            currencyOptions,
            () => form.currency,
            (v) => (form.currency = v),
            false,
          ),
          input(
            'buyerRef',
            text.buyerRef,
            () => form.buyerRef,
            (v) => (form.buyerRef = v),
          ),
          input(
            'orderRef',
            text.orderRef,
            () => form.orderRef,
            (v) => (form.orderRef = v),
          ),
        ),
        h(
          'div',
          { 'data-field': 'credits-host' },
          input(
            'credits',
            text.credits,
            () => form.credits,
            (v) => (form.credits = v),
          ),
        ),
        area(
          'note',
          text.note,
          () => form.note,
          (v) => (form.note = v),
        ),
      ),
      partySection('seller'),
      partySection('buyer'),
      h('fieldset', {}, h('legend', {}, text.lines), linesHost, reasonsHost, addLine),
      h(
        'fieldset',
        {},
        h('legend', {}, text.payment),
        h(
          'div',
          { 'data-row': 'pair' },
          input(
            'iban',
            text.iban,
            () => form.iban,
            (v) => (form.iban = v),
          ),
          input(
            'paymentRef',
            text.paymentRef,
            () => form.paymentRef,
            (v) => (form.paymentRef = v),
          ),
        ),
        input(
          'terms',
          text.terms,
          () => form.terms,
          (v) => (form.terms = v),
        ),
      ),
    );
    renderLines();
  }

  function visible(issue: Issue): boolean {
    return attempted || touched.has(issue.field);
  }

  function showErrors(): void {
    const byField = new Map<string, string>();
    for (const issue of outcome.status === 'ready' ? [] : outcome.issues) {
      if (visible(issue) && !byField.has(issue.field)) {
        byField.set(issue.field, issue.message);
      }
    }
    for (const [id, error] of errors) {
      const message = byField.get(id) ?? '';
      error.textContent = message;
      document.getElementById(id)?.toggleAttribute('aria-invalid', message !== '');
      if (message !== '') {
        document.getElementById(id)?.setAttribute('aria-invalid', 'true');
      } else {
        document.getElementById(id)?.removeAttribute('aria-invalid');
      }
    }
  }

  function row(label: string, value: string, strong = false): HTMLElement {
    return h('div', { 'data-strong': strong }, h('dt', {}, label), h('dd', {}, value));
  }

  function focusField(id: string): void {
    touched.add(id);
    showErrors();
    const target = document.getElementById(id);
    target?.focus();
    target?.scrollIntoView({ block: 'center' });
  }

  function paintLedger(): void {
    const amounts = form.lines.map(lineAmounts);
    const usable = amounts.flatMap((item) => (item === undefined ? [] : [item]));
    const complete = usable.length === amounts.length && usable.length > 0;
    const totals = complete ? totalsOf(usable) : undefined;
    const money = (value: Parameters<typeof grouped>[0] | undefined): string =>
      value === undefined ? '-' : `${grouped(value, 2)} ${form.currency}`;
    form.lines.forEach((_line, index) => {
      const out = document.getElementById(`line-${index}-amount`);
      const item = amounts[index];
      if (out !== null) {
        out.textContent = item === undefined ? '-' : grouped(item.net, 2);
      }
    });
    const rows: HTMLElement[] = [row(text.withoutVat, money(totals?.lines))];
    for (const part of totals?.breakdown ?? []) {
      rows.push(row(categoryLabel(part.category, plain(part.rate)), money(part.tax)));
    }
    rows.push(
      row(form.kind === 'credit' ? text.credited : text.toPay, money(totals?.payable), true),
    );
    const status = h('p', { role: 'status', 'data-status': outcome.status });
    const items: HTMLElement[] = [];
    if (outcome.status === 'ready') {
      status.textContent = text.ready;
    } else if (outcome.status === 'fix') {
      status.textContent = `${outcome.issues.length} to fix`;
      for (const issue of outcome.issues) {
        const go = h('button', { type: 'button' }, text.goThere);
        go.addEventListener('click', () => focusField(issue.field));
        items.push(h('li', { 'data-refused': issue.refused }, h('span', {}, issue.message), go));
      }
    } else {
      status.textContent = `Not checked: ${outcome.failed.join(', ')}`;
    }
    const download = h('button', { type: 'button', 'data-primary': true }, text.download);
    download.addEventListener('click', () => {
      attempted = true;
      showErrors();
      if (outcome.status !== 'ready') {
        const firstIssue = outcome.issues[0];
        if (firstIssue !== undefined) {
          focusField(firstIssue.field);
        }
        return;
      }
      env.save(fileName(outcome.form), toXml(outcome.form));
    });
    const printButton = h('button', { type: 'button' }, text.print);
    printButton.addEventListener('click', () => {
      attempted = true;
      showErrors();
      if (outcome.status === 'ready') {
        env.print();
      }
    });
    const rule = ruleState(env.today());
    ledger.replaceChildren(
      h('dl', { 'data-role': 'totals' }, ...rows),
      status,
      items.length > 0 ? h('ul', { 'data-role': 'issues' }, ...items) : '',
      h('div', { 'data-role': 'actions' }, download, printButton),
      h('p', { 'data-stale': rule.stale }, rule.text),
      h('p', {}, text.officialNotRun),
    );
  }

  function update(): void {
    outcome = check(form, list);
    paintLedger();
    renderReasons();
    showErrors();
    const credit = form.kind === 'credit';
    host.querySelector('[data-field="credits-host"]')?.toggleAttribute('hidden', !credit);
    host.querySelector('[data-field="dueDate"]')?.toggleAttribute('hidden', credit);
    host.querySelector('[data-field="terms"]')?.toggleAttribute('hidden', credit);
    form.lines.forEach((line, index) => {
      host
        .querySelector(`[data-field="line-${index}-rate"]`)
        ?.toggleAttribute('hidden', line.category !== 'S');
      host
        .querySelector(`[data-field="line-${index}-discount"]`)
        ?.toggleAttribute('hidden', line.discountKind === 'none');
    });
    sheetHost.replaceChildren(...renderSheet(form, outcome));
  }

  function set(next: Form): void {
    form = structuredClone(next);
    touched.clear();
    attempted = false;
    build();
    update();
  }

  function pick(label: string, accept: string, onText: (content: string) => void): HTMLElement {
    const control = h('input', { type: 'file', accept, 'data-role': 'file' });
    control.addEventListener('change', async () => {
      const file = control.files?.[0];
      control.value = '';
      if (file === undefined) {
        return;
      }
      if (file.size > 2_000_000) {
        show('The file is too large');
        return;
      }
      onText(await file.text());
    });
    return h('label', { 'data-button': true }, label, control);
  }

  const actions = find(document, '#actions', HTMLElement);
  const fresh = h('button', { type: 'button' }, text.fresh);
  fresh.addEventListener('click', () => {
    const before = form;
    set({ ...blankForm(), issueDate: env.today() });
    show('Cleared', before);
  });
  const saveSeller = h('button', { type: 'button' }, text.saveSeller);
  saveSeller.addEventListener('click', () => env.save('seller.json', sellerToFile(form)));
  actions.replaceChildren(
    fresh,
    pick(text.open, '.xml,application/xml,text/xml', (content) => {
      const result = readXml(content);
      if ('refusal' in result) {
        show(result.refusal);
        return;
      }
      const before = form;
      set(startFrom(result.value));
      show('Opened as a start. Number and dates are empty', before);
    }),
    pick(text.openSeller, '.json,application/json', (content) => {
      const result = readSellerFile(content);
      if ('refusal' in result) {
        show(result.refusal);
        return;
      }
      const before = form;
      set({
        ...form,
        seller: result.value.seller,
        iban: result.value.iban,
        terms: result.value.terms,
      });
      show('', before);
    }),
    saveSeller,
  );

  build();
  update();
  return { form: () => form, set };
}
