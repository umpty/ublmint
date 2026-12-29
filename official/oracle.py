"""Recomputes every amount of an invoice from its form with Python decimals and compares them with the XML.
usage: oracle.py <directory>  (reads f<N>.json and f<N>.xml pairs)
"""
import json
import sys
import xml.etree.ElementTree as ET
from decimal import ROUND_HALF_UP, Decimal, getcontext
from pathlib import Path

getcontext().prec = 60
NS = {
    "cbc": "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
    "cac": "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",
}
CENT = Decimal("0.01")


def cents(value):
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def number(text):
    return Decimal(text.replace(",", "."))


def expected(form):
    lines = []
    groups = {}
    for line in form["lines"]:
        gross = cents(number(line["quantity"]) * number(line["price"]))
        allowance = Decimal("0.00")
        if line["discountKind"] == "percent":
            allowance = cents(gross * number(line["discount"]) / 100)
        elif line["discountKind"] == "amount":
            allowance = cents(number(line["discount"]))
        net = gross - allowance
        rate = number(line["rate"]) if line["category"] == "S" else Decimal(0)
        lines.append(net)
        key = (line["category"], rate)
        groups[key] = groups.get(key, Decimal("0.00")) + net
    taxes = {key: cents(base * key[1] / 100) for key, base in groups.items()}
    total_lines = sum(lines, Decimal("0.00"))
    tax = sum(taxes.values(), Decimal("0.00"))
    return lines, groups, taxes, total_lines, tax


def amount(node, path):
    found = node.find(path, NS)
    if found is None:
        raise AssertionError(f"missing {path}")
    return Decimal(found.text)


def value(node, path):
    found = node.find(path, NS) if node is not None else None
    return found.text if found is not None and found.text is not None else ""


def same(problems, label, got, want):
    if got != want:
        problems.append(f"{label}: file {got!r} form {want!r}")


def party_problems(problems, root, tag, side):
    node = root.find(f"cac:{tag}/cac:Party", NS)
    if node is None:
        problems.append(f"{tag} missing")
        return
    endpoint = node.find("cbc:EndpointID", NS)
    same(problems, f"{tag} endpoint", endpoint.text if endpoint is not None else "", side["endpoint"])
    same(problems, f"{tag} scheme", endpoint.get("schemeID") if endpoint is not None else "", side["scheme"])
    same(problems, f"{tag} name", value(node, "cac:PartyName/cbc:Name"), side["name"])
    same(problems, f"{tag} registration name", value(node, "cac:PartyLegalEntity/cbc:RegistrationName"), side["name"])
    for path, key in (("StreetName", "street"), ("CityName", "city"), ("PostalZone", "postcode")):
        same(problems, f"{tag} {key}", value(node, "cac:PostalAddress/cbc:" + path), side[key])
    same(problems, f"{tag} country", value(node, "cac:PostalAddress/cac:Country/cbc:IdentificationCode"), side["country"])
    same(problems, f"{tag} vat", value(node, "cac:PartyTaxScheme/cbc:CompanyID"), side["vat"])
    legal = node.find("cac:PartyLegalEntity/cbc:CompanyID", NS)
    same(problems, f"{tag} legal id", legal.text if legal is not None else "", side["legalId"])
    same(problems, f"{tag} legal scheme", legal.get("schemeID") if legal is not None else "", side["legalScheme"])
    same(problems, f"{tag} contact", value(node, "cac:Contact/cbc:Name"), side["contact"])
    same(problems, f"{tag} phone", value(node, "cac:Contact/cbc:Telephone"), side["phone"])
    same(problems, f"{tag} email", value(node, "cac:Contact/cbc:ElectronicMail"), side["email"])


def field_problems(form, root):
    """Compares every field of the form with the file, as a person would read both."""
    problems = []
    credit = form["kind"] == "credit"
    same(problems, "root", root.tag.split("}")[1], "CreditNote" if credit else "Invoice")
    same(problems, "customization", value(root, "cbc:CustomizationID"), "urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0")
    same(problems, "profile", value(root, "cbc:ProfileID"), "urn:fdc:peppol.eu:2017:poacc:billing:01:1.0")
    same(problems, "number", value(root, "cbc:ID"), form["number"])
    same(problems, "issue date", value(root, "cbc:IssueDate"), form["issueDate"])
    same(problems, "due date", value(root, "cbc:DueDate"), "" if credit else form["dueDate"])
    same(problems, "type code", value(root, "cbc:CreditNoteTypeCode" if credit else "cbc:InvoiceTypeCode"), "381" if credit else "380")
    same(problems, "note", value(root, "cbc:Note"), form["note"])
    same(problems, "currency", value(root, "cbc:DocumentCurrencyCode"), form["currency"])
    same(problems, "buyer reference", value(root, "cbc:BuyerReference"), form["buyerRef"])
    same(problems, "order reference", value(root, "cac:OrderReference/cbc:ID"), form["orderRef"])
    same(problems, "credits", value(root, "cac:BillingReference/cac:InvoiceDocumentReference/cbc:ID"), form["credits"] if credit else "")
    same(problems, "terms", value(root, "cac:PaymentTerms/cbc:Note"), "" if credit else form["terms"])
    if form["iban"]:
        same(problems, "payment code", value(root, "cac:PaymentMeans/cbc:PaymentMeansCode"), "30")
        same(problems, "payment reference", value(root, "cac:PaymentMeans/cbc:PaymentID"), form["paymentRef"] or form["number"])
        same(problems, "iban", value(root, "cac:PaymentMeans/cac:PayeeFinancialAccount/cbc:ID"), form["iban"])
    elif root.find("cac:PaymentMeans", NS) is not None:
        problems.append("payment means without an IBAN")
    party_problems(problems, root, "AccountingSupplierParty", form["seller"])
    party_problems(problems, root, "AccountingCustomerParty", form["buyer"])
    for node in root.iter():
        if node.get("currencyID") and node.get("currencyID") != form["currency"]:
            problems.append(f"currencyID {node.get('currencyID')} in {node.tag.split('}')[1]}")
    tag = "cac:CreditNoteLine" if credit else "cac:InvoiceLine"
    nodes = root.findall(tag, NS)
    same(problems, "line count", len(nodes), len(form["lines"]))
    for index, (node, line) in enumerate(zip(nodes, form["lines"])):
        label = f"line {index + 1}"
        same(problems, label + " id", value(node, "cbc:ID"), str(index + 1))
        quantity = node.find("cbc:CreditedQuantity" if credit else "cbc:InvoicedQuantity", NS)
        if Decimal(quantity.text) != number(line["quantity"]):
            problems.append(f"{label} quantity {quantity.text} form {line['quantity']}")
        same(problems, label + " unit", quantity.get("unitCode"), line["unit"])
        same(problems, label + " name", value(node, "cac:Item/cbc:Name"), line["name"])
        if Decimal(value(node, "cac:Price/cbc:PriceAmount")) != number(line["price"]):
            problems.append(f"{label} price {value(node, 'cac:Price/cbc:PriceAmount')} form {line['price']}")
        tax = node.find("cac:Item/cac:ClassifiedTaxCategory", NS)
        same(problems, label + " category", value(tax, "cbc:ID"), line["category"])
        percent = value(tax, "cbc:Percent")
        if line["category"] == "O":
            same(problems, label + " percent", percent, "")
        else:
            want = number(line["rate"]) if line["category"] == "S" else Decimal(0)
            if percent == "" or Decimal(percent) != want:
                problems.append(f"{label} percent {percent!r} want {want}")
        allowance = node.find("cac:AllowanceCharge", NS)
        if line["discountKind"] == "none":
            if allowance is not None:
                problems.append(label + " has a discount that the form does not")
        elif allowance is None:
            problems.append(label + " lost its discount")
        else:
            gross = cents(number(line["quantity"]) * number(line["price"]))
            factor = value(allowance, "cbc:MultiplierFactorNumeric")
            if line["discountKind"] == "percent":
                if Decimal(factor) != number(line["discount"]):
                    problems.append(f"{label} factor {factor} form {line['discount']}")
                if Decimal(value(allowance, "cbc:BaseAmount")) != gross:
                    problems.append(label + " base amount")
            elif factor != "" or value(allowance, "cbc:BaseAmount") != "":
                problems.append(label + " amount discount with a factor")
            same(problems, label + " discount reason", value(allowance, "cbc:AllowanceChargeReason"), "Discount")
    reasons = {"E": form["reasonE"], "AE": form["reasonAE"], "O": form["reasonO"]}
    for sub in root.findall("cac:TaxTotal/cac:TaxSubtotal", NS):
        category = value(sub, "cac:TaxCategory/cbc:ID")
        same(problems, f"reason of {category}", value(sub, "cac:TaxCategory/cbc:TaxExemptionReason"), reasons.get(category, ""))
    return problems


def main(directory):
    bad = 0
    files = sorted(Path(directory).glob("f*.json"))
    if not files:
        print("oracle: no files", file=sys.stderr)
        return 2
    for path in files:
        form = json.loads(path.read_text())
        root = ET.parse(path.with_suffix(".xml")).getroot()
        lines, groups, taxes, total_lines, tax = expected(form)
        problems = field_problems(form, root)
        tag = "cac:CreditNoteLine" if form["kind"] == "credit" else "cac:InvoiceLine"
        found = [amount(node, "cbc:LineExtensionAmount") for node in root.findall(tag, NS)]
        if found != lines:
            problems.append(f"lines {found} != {lines}")
        got_groups = {}
        for sub in root.findall("cac:TaxTotal/cac:TaxSubtotal", NS):
            category = sub.find("cac:TaxCategory/cbc:ID", NS).text
            percent = sub.find("cac:TaxCategory/cbc:Percent", NS)
            rate = Decimal(percent.text) if percent is not None else Decimal(0)
            got_groups[(category, rate)] = (amount(sub, "cbc:TaxableAmount"), amount(sub, "cbc:TaxAmount"))
        want_groups = {key: (groups[key], taxes[key]) for key in groups}
        if got_groups != want_groups:
            problems.append(f"breakdown {got_groups} != {want_groups}")
        if amount(root, "cac:TaxTotal/cbc:TaxAmount") != tax:
            problems.append("tax total")
        legal = "cac:LegalMonetaryTotal/"
        want = {
            "LineExtensionAmount": total_lines,
            "TaxExclusiveAmount": total_lines,
            "TaxInclusiveAmount": total_lines + tax,
            "PayableAmount": total_lines + tax,
        }
        for name, value in want.items():
            if amount(root, legal + "cbc:" + name) != value:
                problems.append(name)
        for text in (node.text for node in root.iter() if node.get("currencyID") and not node.tag.endswith("PriceAmount")):
            if not text or "." not in text or len(text.split(".")[1]) != 2:
                problems.append(f"amount not in cents: {text}")
        if problems:
            bad += 1
            print(f"{path.stem}\toracle\tfail\t{'; '.join(problems)[:300]}")
        else:
            print(f"{path.stem}.xml\toracle\tpass\t")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
