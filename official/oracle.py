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
        problems = []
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
