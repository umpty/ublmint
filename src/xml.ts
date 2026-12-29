import { lineAmounts, totalsOf } from './calc.ts';
import { customization, profile } from './codes.ts';
import { type Dec, fixed, plain } from './decimal.ts';
import type { Form, PartyForm } from './model.ts';
import { reasonOf } from './model.ts';

const escapes: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

export function xmlText(text: string): string {
  return text.replace(/[&<>"]/g, (char) => escapes[char] ?? char);
}

type Node = string;

function el(
  name: string,
  value: string | undefined,
  attributes: Record<string, string> = {},
): Node {
  if (value === undefined || value === '') {
    return '';
  }
  const attr = Object.entries(attributes)
    .map(([key, text]) => ` ${key}="${xmlText(text)}"`)
    .join('');
  return `<${name}${attr}>${xmlText(value)}</${name}>`;
}

function group(name: string, ...children: Node[]): Node {
  const inner = children.filter((child) => child !== '').join('');
  return inner === '' ? '' : `<${name}>${inner}</${name}>`;
}

function party(side: PartyForm): Node {
  return group(
    'cac:Party',
    el('cbc:EndpointID', side.endpoint, { schemeID: side.scheme }),
    group('cac:PartyName', el('cbc:Name', side.name)),
    group(
      'cac:PostalAddress',
      el('cbc:StreetName', side.street),
      el('cbc:CityName', side.city),
      el('cbc:PostalZone', side.postcode),
      group('cac:Country', el('cbc:IdentificationCode', side.country)),
    ),
    side.vat === ''
      ? ''
      : group(
          'cac:PartyTaxScheme',
          el('cbc:CompanyID', side.vat),
          group('cac:TaxScheme', el('cbc:ID', 'VAT')),
        ),
    group(
      'cac:PartyLegalEntity',
      el('cbc:RegistrationName', side.name),
      side.legalId === '' ? '' : el('cbc:CompanyID', side.legalId, { schemeID: side.legalScheme }),
    ),
    group(
      'cac:Contact',
      el('cbc:Name', side.contact),
      el('cbc:Telephone', side.phone),
      el('cbc:ElectronicMail', side.email),
    ),
  );
}

function money(value: Dec, currency: string): [string, Record<string, string>] {
  return [fixed(value, 2), { currencyID: currency }];
}

function amount(name: string, value: Dec, currency: string): Node {
  const [text, attributes] = money(value, currency);
  return el(name, text, attributes);
}

function indent(xml: string): string {
  const tokens = xml.match(/<[^/>][^>]*>[^<]*<\/[^>]+>|<\/[^>]+>|<[^/>][^>]*>/g) ?? [];
  let depth = 0;
  const rows: string[] = [];
  for (const token of tokens) {
    const closing = token.startsWith('</');
    const leaf = !closing && token.includes('</');
    if (closing) {
      depth -= 1;
    }
    rows.push(`${'  '.repeat(depth)}${token}`);
    if (!closing && !leaf) {
      depth += 1;
    }
  }
  return rows.join('\n');
}

/** The one place the XML is written. It assumes the form passed every check. */
export function toXml(form: Form): string {
  const credit = form.kind === 'credit';
  const root = credit ? 'CreditNote' : 'Invoice';
  const space = credit
    ? 'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2'
    : 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2';
  const currency = form.currency;
  const amounts = form.lines.map((line) => {
    const found = lineAmounts(line);
    if (found === undefined) {
      throw new Error('a line without amounts reached the writer');
    }
    return found;
  });
  const totals = totalsOf(amounts);
  const lines = form.lines.map((line, index) => {
    const own = amounts[index];
    if (own === undefined) {
      throw new Error('a line without amounts reached the writer');
    }
    const taxCategory = (): Node =>
      group(
        'cac:ClassifiedTaxCategory',
        el('cbc:ID', line.category),
        line.category === 'O' ? '' : el('cbc:Percent', plain(own.rate)),
        group('cac:TaxScheme', el('cbc:ID', 'VAT')),
      );
    const discount =
      line.discountKind === 'none'
        ? ''
        : group(
            'cac:AllowanceCharge',
            el('cbc:ChargeIndicator', 'false'),
            el('cbc:AllowanceChargeReason', 'Discount'),
            own.percentOff === undefined
              ? ''
              : el('cbc:MultiplierFactorNumeric', plain(own.percentOff)),
            amount('cbc:Amount', own.allowance, currency),
            own.percentOff === undefined ? '' : amount('cbc:BaseAmount', own.gross, currency),
          );
    return group(
      credit ? 'cac:CreditNoteLine' : 'cac:InvoiceLine',
      el('cbc:ID', String(index + 1)),
      el(credit ? 'cbc:CreditedQuantity' : 'cbc:InvoicedQuantity', plain(own.quantity), {
        unitCode: line.unit,
      }),
      amount('cbc:LineExtensionAmount', own.net, currency),
      discount,
      group('cac:Item', el('cbc:Name', line.name), taxCategory()),
      group('cac:Price', el('cbc:PriceAmount', plain(own.price), { currencyID: currency })),
    );
  });
  const subtotals = totals.breakdown.map((row) =>
    group(
      'cac:TaxSubtotal',
      amount('cbc:TaxableAmount', row.taxable, currency),
      amount('cbc:TaxAmount', row.tax, currency),
      group(
        'cac:TaxCategory',
        el('cbc:ID', row.category),
        row.category === 'O' ? '' : el('cbc:Percent', plain(row.rate)),
        el('cbc:TaxExemptionReason', reasonOf(form, row.category)),
        group('cac:TaxScheme', el('cbc:ID', 'VAT')),
      ),
    ),
  );
  const payment =
    form.iban === ''
      ? ''
      : group(
          'cac:PaymentMeans',
          el('cbc:PaymentMeansCode', '30'),
          el('cbc:PaymentID', form.paymentRef === '' ? form.number : form.paymentRef),
          group('cac:PayeeFinancialAccount', el('cbc:ID', form.iban)),
        );
  const body = [
    el('cbc:CustomizationID', customization),
    el('cbc:ProfileID', profile),
    el('cbc:ID', form.number),
    el('cbc:IssueDate', form.issueDate),
    credit ? '' : el('cbc:DueDate', form.dueDate),
    el(credit ? 'cbc:CreditNoteTypeCode' : 'cbc:InvoiceTypeCode', credit ? '381' : '380'),
    el('cbc:Note', form.note),
    el('cbc:DocumentCurrencyCode', currency),
    el('cbc:BuyerReference', form.buyerRef),
    group('cac:OrderReference', el('cbc:ID', form.orderRef)),
    credit
      ? group(
          'cac:BillingReference',
          group('cac:InvoiceDocumentReference', el('cbc:ID', form.credits)),
        )
      : '',
    group('cac:AccountingSupplierParty', party(form.seller)),
    group('cac:AccountingCustomerParty', party(form.buyer)),
    payment,
    group('cac:PaymentTerms', el('cbc:Note', form.terms)),
    group('cac:TaxTotal', amount('cbc:TaxAmount', totals.tax, currency), ...subtotals),
    group(
      'cac:LegalMonetaryTotal',
      amount('cbc:LineExtensionAmount', totals.lines, currency),
      amount('cbc:TaxExclusiveAmount', totals.lines, currency),
      amount('cbc:TaxInclusiveAmount', totals.gross, currency),
      amount('cbc:PayableAmount', totals.payable, currency),
    ),
    ...lines,
  ];
  const open = `<${root} xmlns="${space}" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n${indent(`${open}${body.join('')}</${root}>`)}\n`;
}
