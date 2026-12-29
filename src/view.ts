import { lineAmounts, totalsOf } from './calc.ts';
import {
  askAddress,
  check,
  rules as defaultRules,
  type Issue,
  type Outcome,
  type Rule,
  suggestAddress,
} from './checks.ts';
import { categories, countries, currencies, units } from './codes.ts';
import { grouped, type Marks, marksOf, parse, plain } from './decimal.ts';
import { h } from './dom.ts';
import { readSellerFile, readXml, sellerToFile, startFrom } from './exchange.ts';
import {
  blankForm,
  blankLine,
  type Form,
  type LineForm,
  normalise,
  type PartyForm,
  withoutInvisible,
} from './model.ts';
import { ruleState } from './rules.ts';
import { countryOfScheme, nationalSchemes, schemeOf, schemesFor } from './schemes.ts';
import { renderSheet } from './sheet.ts';
import { text } from './text.ts';
import { toXml } from './xml.ts';

export type Env = {
  readonly today: () => string;
  readonly save: (name: string, content: string) => void;
  readonly print: () => void;
  readonly rules?: readonly Rule[];
  readonly locale?: string;
  readonly safari?: boolean;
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

function schemeOptions(country: string, registration: boolean): Option[] {
  return schemesFor(country)
    .filter((entry) => !registration || entry.registration)
    .map((entry) => ({ value: entry.code, label: `${entry.label} ${entry.code}` }));
}

function marksFor(locale: string): Marks {
  try {
    return marksOf(locale);
  } catch {
    return marksOf('en');
  }
}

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

let unbindPrint: (() => void) | undefined;

export function mount(root: HTMLElement, env: Env): Handle {
  const list = env.rules ?? defaultRules;
  const marks = marksFor(env.locale ?? navigator.language);
  const sheetHost = find(root, '#sheet', HTMLElement);
  const host = find(root, '#form', HTMLElement);
  const ledger = find(root, '#ledger', HTMLElement);
  const notice = find(root, '#notice', HTMLElement);
  let form: Form = { ...blankForm(), issueDate: env.today() };
  const touched = new Set<string>();
  let attempted = false;
  const errors = new Map<string, HTMLElement>();
  const hints = new Map<string, () => string>();
  const own = new Set<string>();
  const filled = new Set<string>();
  type Bound = { name: string; country: string };
  /** Where an address came from: typed or opened for this customer (name and country then), or made by the page (filled). */
  const bound = new Map<string, Bound>();
  const settlers: (() => void)[] = [];
  let outcome: Outcome = check(form, list);

  type Origins = { own: Set<string>; filled: Set<string>; bound: Map<string, Bound> };
  type Before = { form: Form; origins: Origins };

  function origins(): Origins {
    return { own: new Set(own), filled: new Set(filled), bound: new Map(bound) };
  }

  function without(kept: Origins, side: string): Origins {
    const own = new Set([...kept.own].filter((id) => !id.startsWith(`${side}-`)));
    const filled = new Set([...kept.filled].filter((entry) => entry !== side));
    const bound = new Map([...kept.bound].filter(([entry]) => entry !== side));
    return { own, filled, bound };
  }

  function before(): Before {
    return { form, origins: origins() };
  }

  function show(message: string, undo?: Before): void {
    notice.replaceChildren();
    if (message === '') {
      return;
    }
    notice.append(h('p', {}, message));
    if (undo !== undefined) {
      const button = h('button', { type: 'button' }, text.undo);
      button.addEventListener('click', () => {
        set(undo.form, undo.origins);
        show('');
      });
      notice.append(button);
    }
    const dismiss = h('button', { type: 'button' }, text.dismiss);
    dismiss.addEventListener('click', () => show(''));
    notice.append(dismiss);
  }

  /** Typed or pasted text loses what cannot be seen, so that the screen, the count and the file are one text. */
  function clean(control: HTMLInputElement | HTMLTextAreaElement): void {
    const before = control.value;
    const after = withoutInvisible(before);
    if (after === before) {
      return;
    }
    const caret = control.selectionStart;
    control.value = after;
    if (caret !== null) {
      try {
        const at = withoutInvisible(before.slice(0, caret)).length;
        control.setSelectionRange(at, at);
      } catch {
        // a field of a kind that has no caret
      }
    }
  }

  function field(
    id: string,
    label: string,
    control: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
    options: { hint?: () => string; extra?: HTMLElement } = {},
  ): HTMLElement {
    control.id = id;
    control.setAttribute('autocomplete', 'off');
    const error = h('p', { id: `${id}-error`, 'data-role': 'error' });
    errors.set(id, error);
    if (options.hint !== undefined) {
      hints.set(id, options.hint);
    }
    control.setAttribute('aria-describedby', error.id);
    control.addEventListener('focusout', () => {
      touched.add(id);
      showErrors();
    });
    return h(
      'div',
      { 'data-field': id },
      h('label', { for: id }, label),
      control,
      error,
      options.extra,
    );
  }

  function input(
    id: string,
    label: string,
    get: () => string,
    put: (value: string) => void,
    type = 'text',
    options: { hint?: () => string; extra?: HTMLElement; numeric?: boolean } = {},
  ): HTMLElement {
    const control = h('input', {
      type,
      spellcheck: 'false',
      inputmode: options.numeric === true ? 'decimal' : undefined,
    });
    control.value = get();
    control.addEventListener('input', () => {
      clean(control);
      put(control.value);
      update();
    });
    return field(id, label, control, options);
  }

  /** What the page understood of a number, in the marks of the language of the browser. */
  function understood(get: () => string, scale: number, places = 0): () => string {
    return () => {
      const value = parse(get(), scale);
      return typeof value === 'string' ? '' : `= ${grouped(value, places, marks)}`;
    };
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
      clean(control);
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

  const partyKey: Record<string, keyof PartyForm> = {
    scheme: 'scheme',
    endpoint: 'endpoint',
    legalScheme: 'legalScheme',
    legal: 'legalId',
    vat: 'vat',
  };

  function partySection(side: 'seller' | 'buyer'): HTMLElement {
    const get = (key: keyof PartyForm) => () => form[side][key];
    const put = (key: keyof PartyForm) => (value: string) => {
      form[side][key] = value;
    };
    const at = (name: string): string => `${side}-${name}`;

    function setControl(name: string, value: string): void {
      const key = partyKey[name];
      if (key !== undefined) {
        form[side][key] = value;
      }
      const control = document.getElementById(at(name));
      if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
        control.value = value;
      }
    }

    function refreshSchemes(): void {
      const party = form[side];
      for (const [name, registration, current] of [
        ['scheme', false, party.scheme],
        ['legalScheme', true, party.legalScheme],
      ] as const) {
        const control = document.getElementById(at(name));
        if (!(control instanceof HTMLSelectElement)) {
          continue;
        }
        const options = schemeOptions(party.country, registration);
        if (current !== '' && !options.some((option) => option.value === current)) {
          const known = schemeOf(current);
          options.push({ value: current, label: `${known?.label ?? current} ${current}` });
        }
        control.replaceChildren(
          h('option', { value: '' }, text.none),
          ...options.map((option) => h('option', { value: option.value }, option.label)),
        );
        control.value = current;
      }
    }

    /** A typed address belongs to the customer who stood there when it was typed or confirmed. */
    function tie(): void {
      if (form[side].endpoint === '') {
        bound.delete(side);
      } else {
        const { name, country } = normalise(form)[side];
        bound.set(side, { name, country });
      }
    }

    settlers.push(() => refill());

    const usual = (): string => nationalSchemes[form[side].country]?.[0] ?? '';

    /**
     * An address that the page filled in stays tied to the number it came from, and follows it when the field is left.
     * An address that somebody typed or opened is never changed.
     */
    function refill(): void {
      const party = form[side];
      const mine = own.has(at('scheme')) || own.has(at('endpoint'));
      if (mine || (party.endpoint !== '' && !filled.has(side))) {
        return;
      }
      const found = suggestAddress(normalise(form)[side]);
      if (found !== undefined) {
        setControl('scheme', found.scheme);
        setControl('endpoint', found.id);
        filled.add(side);
      } else {
        setControl('endpoint', '');
        setControl('scheme', usual());
        filled.delete(side);
      }
      refreshSchemes();
    }

    /** What the page says when the numbers beside an address, that nobody confirmed, belong to another one. */
    function differs(): string {
      const party = normalise(form)[side];
      const found = suggestAddress(party);
      if (found === undefined || party.endpoint === '' || filled.has(side)) {
        return '';
      }
      if (found.scheme === party.scheme && found.id === party.endpoint) {
        return '';
      }
      const own = countryOfScheme(party.scheme);
      const other =
        found.scheme !== party.scheme && own !== undefined && own !== countryOfScheme(found.scheme);
      if (found.scheme !== party.scheme && !other) {
        return '';
      }
      return `Differs from the ${found.from}: ${schemeOf(found.scheme)?.label ?? found.scheme} ${found.id}`;
    }

    function tidyAll(): void {
      const tidy = normalise(form)[side];
      let changed = false;
      for (const [name, value] of [
        ['scheme', tidy.scheme],
        ['endpoint', tidy.endpoint],
        ['legalScheme', tidy.legalScheme],
        ['legal', tidy.legalId],
        ['vat', tidy.vat],
      ] as const) {
        const key = partyKey[name];
        if (key !== undefined && form[side][key] !== value) {
          setControl(name, value);
          changed = true;
        }
      }
      if (changed) {
        refreshSchemes();
        update();
      }
    }

    const formOf = (code: () => string): (() => string) => {
      return () => {
        const known = schemeOf(code());
        return known === undefined ? '' : `${known.label}: ${known.form}`;
      };
    };
    const vatHint = (): string => {
      const code = (nationalSchemes[form[side].country] ?? []).find((entry) =>
        entry.startsWith('99'),
      );
      return code === undefined ? '' : (schemeOf(code)?.form ?? '');
    };
    const find = h(
      'a',
      {
        href: 'https://directory.peppol.eu/',
        target: '_blank',
        rel: 'noopener noreferrer',
        'aria-label': `${text.find} ${text[side]}`,
      },
      text.find,
    );
    const fieldset = h(
      'fieldset',
      {},
      h('legend', {}, text[side]),
      input(at('name'), text.name, get('name'), put('name')),
      input(at('street'), text.street, get('street'), put('street')),
      h(
        'div',
        { 'data-row': 'triple' },
        input(at('postcode'), text.postcode, get('postcode'), put('postcode')),
        input(at('city'), text.city, get('city'), put('city')),
        choose(at('country'), text.country, countryOptions, get('country'), (value) => {
          form[side].country = value;
          if (!own.has(at('scheme')) && (form[side].endpoint === '' || filled.has(side))) {
            form[side].scheme = nationalSchemes[value]?.[0] ?? '';
          }
          refreshSchemes();
          refill();
        }),
      ),
      h(
        'div',
        { 'data-row': 'pair' },
        choose(
          at('scheme'),
          text.scheme,
          schemeOptions(form[side].country, false),
          get('scheme'),
          (value) => {
            own.add(at('scheme'));
            filled.delete(side);
            form[side].scheme = value;
            tie();
          },
        ),
        input(
          at('endpoint'),
          text.endpoint,
          get('endpoint'),
          (value) => {
            form[side].endpoint = value;
            if (value === '') {
              own.delete(at('scheme'));
              own.delete(at('endpoint'));
            } else {
              own.add(at('endpoint'));
              filled.delete(side);
            }
            tie();
          },
          'text',
          { hint: () => differs() || formOf(() => form[side].scheme)(), extra: find },
        ),
      ),
      input(
        at('vat'),
        text.vat,
        get('vat'),
        (value) => {
          form[side].vat = value;
        },
        'text',
        { hint: vatHint },
      ),
      h(
        'div',
        { 'data-row': 'pair' },
        choose(
          at('legalScheme'),
          text.legalScheme,
          schemeOptions(form[side].country, true),
          get('legalScheme'),
          (value) => {
            form[side].legalScheme = value;
            refill();
          },
        ),
        input(
          at('legal'),
          text.legalId,
          get('legalId'),
          (value) => {
            form[side].legalId = value;
          },
          'text',
          { hint: formOf(() => form[side].legalScheme) },
        ),
      ),
      h(
        'details',
        { open: form[side].contact + form[side].phone + form[side].email !== '' },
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
    const written = new Set(['scheme', 'endpoint', 'legalScheme', 'legal', 'vat'].map(at));
    fieldset.addEventListener('focusout', (event) => {
      if (event.target instanceof Element && written.has(event.target.id)) {
        tidyAll();
        if (event.target.id === at('vat') || event.target.id === at('legal')) {
          refill();
          update();
        }
      }
    });
    return fieldset;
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
        'text',
        { numeric: true, hint: understood(() => line().quantity, 4) },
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
        'text',
        { numeric: true, hint: understood(() => line().price, 4, 2) },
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
        text.discountValue,
        () => line().discount,
        (v) => (line().discount = v),
        'text',
        { numeric: true, hint: understood(() => line().discount, 2) },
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
        'text',
        { numeric: true, hint: understood(() => line().rate, 2) },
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
        hints.delete(key);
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
    settlers.length = 0;
    errors.clear();
    hints.clear();
    reasonsHost.replaceChildren();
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
    return attempted || touched.has(issue.field) || issue.choices !== undefined;
  }

  function showErrors(): void {
    const byField = new Map<string, Issue>();
    for (const issue of outcome.status === 'ready' ? [] : outcome.issues) {
      if (visible(issue) && !byField.has(issue.field)) {
        byField.set(issue.field, issue);
      }
    }
    for (const [id, error] of errors) {
      const issue = byField.get(id);
      const control = document.getElementById(id);
      const shown =
        issue === undefined
          ? (hints.get(id)?.() ?? '')
          : `${issue.message}|${(issue.choices ?? []).join('|')}`;
      const signature = `${issue === undefined ? 'hint' : 'error'}:${shown}`;
      if (issue === undefined) {
        control?.removeAttribute('aria-invalid');
      } else {
        control?.setAttribute('aria-invalid', 'true');
      }
      if (error.dataset['signature'] === signature) {
        continue;
      }
      error.dataset['signature'] = signature;
      error.replaceChildren();
      if (issue === undefined) {
        error.dataset['kind'] = 'hint';
        error.textContent = shown;
        continue;
      }
      error.dataset['kind'] = 'error';
      error.append(issue.message);
      for (const choice of issue.choices ?? []) {
        const button = h('button', { type: 'button' }, choice);
        button.addEventListener('click', () => {
          if (control instanceof HTMLInputElement) {
            control.value = choice;
            control.dispatchEvent(new Event('input', { bubbles: true }));
            control.focus();
          }
        });
        error.append(button);
      }
    }
  }

  function row(label: string, value: string, strong = false): HTMLElement {
    return h('div', { 'data-strong': strong }, h('dt', {}, label), h('dd', {}, value));
  }

  function focusField(id: string): void {
    const wanted = id === 'lines' ? 'line-0-name' : id;
    touched.add(id);
    touched.add(wanted);
    showErrors();
    const target = document.getElementById(wanted);
    target?.closest('details')?.setAttribute('open', '');
    target?.focus();
    target?.scrollIntoView({ block: 'center' });
  }

  function failFirst(): void {
    attempted = true;
    showErrors();
    const firstIssue = outcome.status === 'ready' ? undefined : outcome.issues[0];
    if (firstIssue !== undefined) {
      focusField(firstIssue.field);
    }
  }

  /** The ledger is made once. Only what is in its parts changes, so that a click on a button is never lost to a repaint. */
  const totalsHost = h('dl', { 'data-role': 'totals' });
  const statusHost = h('p', { role: 'status' });
  const issuesHost = h('ul', { 'data-role': 'issues', hidden: true });
  const notesHost = h('div', { 'data-role': 'notes' });
  const download = h('button', { type: 'button', 'data-primary': true }, text.download);
  const printButton = h('button', { type: 'button' }, text.print);
  function settle(): void {
    for (const settler of settlers) {
      settler();
    }
    update();
  }
  download.addEventListener('click', () => {
    settle();
    if (outcome.status !== 'ready') {
      failFirst();
      return;
    }
    attempted = true;
    showErrors();
    env.save(fileName(outcome.form), toXml(outcome.form));
  });
  printButton.addEventListener('click', () => {
    settle();
    if (outcome.status !== 'ready') {
      failFirst();
      return;
    }
    env.print();
  });
  ledger.replaceChildren(
    totalsHost,
    statusHost,
    issuesHost,
    h('div', { 'data-role': 'actions' }, download, printButton),
    notesHost,
  );

  function paintLedger(): void {
    const amounts = form.lines.map(lineAmounts);
    const usable = amounts.flatMap((item) => (item === undefined ? [] : [item]));
    const complete = usable.length === amounts.length && usable.length > 0;
    const totals = complete ? totalsOf(usable) : undefined;
    const money = (value: Parameters<typeof grouped>[0] | undefined): string =>
      value === undefined ? '-' : `${grouped(value, 2, marks)} ${form.currency}`;
    form.lines.forEach((_line, index) => {
      const out = document.getElementById(`line-${index}-amount`);
      const item = amounts[index];
      if (out !== null) {
        out.textContent = item === undefined ? '-' : grouped(item.net, 2, marks);
      }
    });
    const rows: HTMLElement[] = [row(text.withoutVat, money(totals?.lines))];
    for (const part of totals?.breakdown ?? []) {
      rows.push(row(categoryLabel(part.category, plain(part.rate)), money(part.tax)));
    }
    rows.push(
      row(form.kind === 'credit' ? text.credited : text.toPay, money(totals?.payable), true),
    );
    const items: HTMLElement[] = [];
    statusHost.dataset['status'] = outcome.status;
    if (outcome.status === 'ready') {
      statusHost.textContent = text.ready;
    } else if (outcome.status === 'fix') {
      statusHost.textContent = `${outcome.issues.length} to fix`;
      for (const issue of outcome.issues) {
        const go = h('button', { type: 'button' }, text.goThere);
        go.addEventListener('click', () => focusField(issue.field));
        items.push(
          h(
            'li',
            { 'data-refused': issue.refused },
            h('span', {}, issue.message),
            h('small', {}, issue.rule),
            go,
          ),
        );
      }
    } else {
      statusHost.textContent = `Not checked: ${outcome.failed.join(', ')}`;
    }
    const rule = ruleState(env.today());
    totalsHost.replaceChildren(...rows);
    issuesHost.replaceChildren(...items);
    issuesHost.hidden = items.length === 0;
    notesHost.replaceChildren(
      h('p', { 'data-stale': rule.stale }, rule.text),
      h('p', {}, text.officialNotRun),
    );
  }

  /** An address that was typed, confirmed or opened for a customer is asked about when the customer has another name or country. */
  const askRule = {
    id: 'address',
    run: ({ form: seen }: { form: Form }) =>
      (['seller', 'buyer'] as const).flatMap((side) => {
        const then = bound.get(side);
        const now = seen[side];
        return then !== undefined && (then.name !== now.name || then.country !== now.country)
          ? [askAddress(side, now.endpoint)]
          : [];
      }),
  };

  function update(): void {
    for (const side of ['seller', 'buyer'] as const) {
      const then = bound.get(side);
      if (then !== undefined) {
        const now = normalise(form)[side];
        bound.set(side, {
          name: then.name === '' ? now.name : then.name,
          country: then.country === '' ? now.country : then.country,
        });
      }
    }
    outcome = check(form, [...list, askRule]);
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
    sheetHost.replaceChildren(...renderSheet(outcome, marks, env.safari !== true));
  }

  function tieParty(side: 'seller' | 'buyer'): void {
    const party = normalise(form)[side];
    if (party.endpoint !== '') {
      bound.set(side, { name: party.name, country: party.country });
    }
  }

  function set(next: Form, kept?: Origins): void {
    form = structuredClone(next);
    own.clear();
    filled.clear();
    bound.clear();
    for (const id of kept?.own ?? []) {
      own.add(id);
    }
    for (const side of kept?.filled ?? []) {
      filled.add(side);
    }
    for (const [side, party] of kept?.bound ?? []) {
      bound.set(side, party);
    }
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
    const undo = before();
    set({ ...blankForm(), issueDate: env.today() });
    show('Cleared', undo);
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
      const undo = before();
      set({ ...startFrom(result.value), issueDate: env.today() });
      for (const side of ['seller', 'buyer'] as const) {
        tieParty(side);
      }
      show('Opened as a start. Number and due date are empty', undo);
    }),
    pick(text.openSeller, '.json,application/json', (content) => {
      const result = readSellerFile(content);
      if ('refusal' in result) {
        show(result.refusal);
        return;
      }
      const undo = before();
      const keep = without(origins(), 'seller');
      set(
        {
          ...form,
          seller: result.value.seller,
          iban: result.value.iban,
          terms: result.value.terms,
        },
        keep,
      );
      tieParty('seller');
      show('Seller opened', undo);
    }),
    saveSeller,
  );

  /** The browser prints the title and the page number in its own header and footer: the title is then the invoice. */
  const pageTitle = document.title;
  const beforePrint = (): void => {
    if (outcome.status === 'ready') {
      document.title = `${outcome.form.kind === 'credit' ? 'Credit note' : 'Invoice'} ${outcome.form.number}`;
    }
  };
  const afterPrint = (): void => {
    document.title = pageTitle;
  };
  unbindPrint?.();
  window.addEventListener('beforeprint', beforePrint);
  window.addEventListener('afterprint', afterPrint);
  unbindPrint = () => {
    window.removeEventListener('beforeprint', beforePrint);
    window.removeEventListener('afterprint', afterPrint);
  };

  build();
  update();
  return { form: () => form, set };
}
