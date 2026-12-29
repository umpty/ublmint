import { check } from './checks.ts';
import { type Category, categories } from './codes.ts';
import { unambiguous } from './decimal.ts';
import {
  blankForm,
  blankLine,
  blankParty,
  type Form,
  type LineForm,
  type PartyForm,
  withoutInvisible,
} from './model.ts';
import { toXml } from './xml.ts';
import { parseXml, type Tree } from './xmltree.ts';

export type Read<T> = { readonly value: T } | { readonly refusal: string };

const limit = 2_000_000;
const ns = {
  cbc: 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2',
  cac: 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2',
  invoice: 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2',
  credit: 'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2',
} as const;

type Space = 'cbc' | 'cac';

function children(node: Tree | undefined, space: Space, name: string): Tree[] {
  return (node?.children ?? []).filter((child) => child.space === ns[space] && child.name === name);
}

function first(node: Tree | undefined, ...path: string[]): Tree | undefined {
  let current: Tree | undefined = node;
  for (const step of path) {
    const [space, name = ''] = step.split(':');
    current = children(current, space === 'cac' ? 'cac' : 'cbc', name)[0];
  }
  return current;
}

function text(node: Tree | undefined, ...path: string[]): string {
  return first(node, ...path)?.text ?? '';
}

function party(node: Tree | undefined): PartyForm {
  const base = blankParty();
  const endpoint = first(node, 'cbc:EndpointID');
  const legal = first(node, 'cac:PartyLegalEntity', 'cbc:CompanyID');
  return {
    ...base,
    name: text(node, 'cac:PartyName', 'cbc:Name'),
    scheme: endpoint?.attributes['schemeID'] ?? '',
    endpoint: endpoint?.text ?? '',
    street: text(node, 'cac:PostalAddress', 'cbc:StreetName'),
    city: text(node, 'cac:PostalAddress', 'cbc:CityName'),
    postcode: text(node, 'cac:PostalAddress', 'cbc:PostalZone'),
    country: text(node, 'cac:PostalAddress', 'cac:Country', 'cbc:IdentificationCode'),
    vat: text(node, 'cac:PartyTaxScheme', 'cbc:CompanyID'),
    legalScheme: legal?.attributes['schemeID'] ?? '',
    legalId: legal?.text ?? '',
    contact: text(node, 'cac:Contact', 'cbc:Name'),
    phone: text(node, 'cac:Contact', 'cbc:Telephone'),
    email: text(node, 'cac:Contact', 'cbc:ElectronicMail'),
  };
}

function categoryOf(value: string): Category {
  return categories.find((entry) => entry.code === value)?.code ?? 'S';
}

function line(node: Tree, credit: boolean): LineForm {
  const quantity = first(node, credit ? 'cbc:CreditedQuantity' : 'cbc:InvoicedQuantity');
  const allowance = first(node, 'cac:AllowanceCharge');
  const percent = text(allowance, 'cbc:MultiplierFactorNumeric');
  const tax = first(node, 'cac:Item', 'cac:ClassifiedTaxCategory');
  return {
    ...blankLine(),
    name: text(node, 'cac:Item', 'cbc:Name'),
    quantity: unambiguous(quantity?.text ?? ''),
    unit: quantity?.attributes['unitCode'] ?? '',
    price: unambiguous(text(node, 'cac:Price', 'cbc:PriceAmount')),
    discountKind: allowance === undefined ? 'none' : percent === '' ? 'amount' : 'percent',
    discount: unambiguous(percent === '' ? text(allowance, 'cbc:Amount') : percent),
    category: categoryOf(text(tax, 'cbc:ID')),
    rate: unambiguous(text(tax, 'cbc:Percent') || '0'),
  };
}

function canonical(xml: string): string {
  return xml.replace(/>\s+</g, '><').trim();
}

/** Reads a file this page made. Anything it could not write back exactly is refused, with the reason. */
export function readXml(source: string): Read<Form> {
  if (source.length > limit) {
    return { refusal: 'The file is too large' };
  }
  const parsed = parseXml(source);
  if ('refusal' in parsed) {
    return { refusal: parsed.refusal };
  }
  const root = parsed.tree;
  const credit = root.space === ns.credit && root.name === 'CreditNote';
  if (!credit && !(root.space === ns.invoice && root.name === 'Invoice')) {
    return { refusal: 'The file is not a Peppol invoice or credit note' };
  }
  const form = blankForm();
  const category: Record<string, string> = {};
  for (const sub of children(first(root, 'cac:TaxTotal'), 'cac', 'TaxSubtotal')) {
    category[text(sub, 'cac:TaxCategory', 'cbc:ID')] = text(
      sub,
      'cac:TaxCategory',
      'cbc:TaxExemptionReason',
    );
  }
  const number = text(root, 'cbc:ID');
  const paymentId = text(root, 'cac:PaymentMeans', 'cbc:PaymentID');
  const read: Form = {
    ...form,
    kind: credit ? 'credit' : 'invoice',
    number,
    issueDate: text(root, 'cbc:IssueDate'),
    dueDate: text(root, 'cbc:DueDate'),
    terms: text(root, 'cac:PaymentTerms', 'cbc:Note'),
    currency: text(root, 'cbc:DocumentCurrencyCode'),
    buyerRef: text(root, 'cbc:BuyerReference'),
    orderRef: text(root, 'cac:OrderReference', 'cbc:ID'),
    credits: text(root, 'cac:BillingReference', 'cac:InvoiceDocumentReference', 'cbc:ID'),
    note: text(root, 'cbc:Note'),
    seller: party(first(root, 'cac:AccountingSupplierParty', 'cac:Party')),
    buyer: party(first(root, 'cac:AccountingCustomerParty', 'cac:Party')),
    iban: text(root, 'cac:PaymentMeans', 'cac:PayeeFinancialAccount', 'cbc:ID'),
    paymentRef: paymentId === number ? '' : paymentId,
    reasonE: category['E'] ?? '',
    reasonAE: category['AE'] ?? '',
    reasonO: category['O'] ?? '',
    lines: children(root, 'cac', credit ? 'CreditNoteLine' : 'InvoiceLine').map((node) =>
      line(node, credit),
    ),
  };
  const outcome = check(read);
  if (outcome.status !== 'ready') {
    return { refusal: 'The file has parts this page can not keep' };
  }
  if (canonical(toXml(outcome.form)) !== canonical(source.replace(/^\uFEFF/, ''))) {
    return { refusal: 'The file has parts this page can not keep' };
  }
  return { value: read };
}

/** What a next invoice starts from: everything but the number, the dates and the payment reference. */
export function startFrom(form: Form): Form {
  return { ...form, number: '', issueDate: '', dueDate: '', paymentRef: '', credits: '' };
}

export type SellerFile = {
  readonly seller: PartyForm;
  readonly iban: string;
  readonly terms: string;
};

const partyKeys = Object.keys(blankParty()).sort();

export function sellerToFile(form: Form): string {
  return `${JSON.stringify({ ublmint: 'seller', version: 1, seller: form.seller, iban: form.iban, terms: form.terms }, null, 2)}\n`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readSellerFile(source: string): Read<SellerFile> {
  if (source.length > 20_000) {
    return { refusal: 'The file is too large for a seller' };
  }
  let data: unknown;
  try {
    data = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch {
    return { refusal: 'The file is not a seller file' };
  }
  if (!isRecord(data) || data['ublmint'] !== 'seller') {
    return { refusal: 'The file is not a seller file' };
  }
  if (data['version'] !== 1) {
    return { refusal: 'The file was made by another version of this page' };
  }
  const seller = data['seller'];
  const strings = (value: unknown): value is Record<string, string> =>
    isRecord(value) &&
    Object.values(value).every((item) => typeof item === 'string' && item.length <= 1000);
  if (!strings(seller) || Object.keys(seller).sort().join() !== partyKeys.join()) {
    return { refusal: 'The seller in the file is not complete' };
  }
  const iban = data['iban'];
  const terms = data['terms'];
  if (
    typeof iban !== 'string' ||
    typeof terms !== 'string' ||
    iban.length > 100 ||
    terms.length > 1000
  ) {
    return { refusal: 'The seller in the file is not complete' };
  }
  const party: PartyForm = {
    ...blankParty(),
    ...Object.fromEntries(
      Object.entries(seller).map(([key, value]) => [key, withoutInvisible(value)]),
    ),
  };
  return { value: { seller: party, iban, terms } };
}
