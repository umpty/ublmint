<img src=".github/logo.svg" width="72" height="72" alt="">

# ublmint

Make a correct electronic invoice for Peppol in the browser from a form, without an account and without sending it anywhere.

Not released yet.

## Install and update

Open <https://umpty.github.io/ublmint/>. A reload is the update.

To host it yourself, unpack `ublmint-v<version>.tar.gz` from the [latest release](https://github.com/umpty/ublmint/releases/latest) and serve the directory in it with any web server. Replace the directory to update.

## Usage

Fill in the document, the seller, the buyer, the lines and the payment. The totals count along:

```
Total without VAT   1,250.00 EUR
VAT 21%               262.50 EUR
To pay              1,512.50 EUR
1 to fix
  Buyer Peppol address: KvK number, 8 digits   Go there
```

When the checks pass, `Download XML` saves a UBL 2.1 invoice or credit note for Peppol BIS Billing 3.0, and `Print` prints the same invoice. The file still has to be sent through a Peppol provider: this page does not send.

- `Open invoice` reads an XML file that this page made, as a start for the next invoice. The number and the due date are left empty and the date is today. A file it cannot write back exactly is refused, with the reason.
- `Save seller` writes the seller and the way to pay to a file, and `Open seller` reads it again.
- `New` empties the form. `Undo` takes back the last open or new.

### Numbers

Amounts are read with the marks of the language of the browser shown beside the field as `= 1,250.00`, and the totals are written the same way. A number that can mean two things is never guessed: `1.250` and `1,250` could be twelve hundred and fifty or one and a quarter, so the field says so and offers both readings to click. `1.250,00` and `1,250.00` are clear and are read as 1250.00.

### The Peppol address

Choosing the country of a party chooses the usual scheme (KvK number for the Netherlands, enterprise number for Belgium, Leitweg-ID for German government) and shows what the number looks like. Dots, spaces, dashes and small letters are taken out when the field is left, a number as `0106:87654321` sets the scheme, and while no address has been chosen it follows from the registration number or the VAT number. `Find` opens the directory of Peppol in a new window. The schemes are those of Peppol BIS Billing 3.1.0, taken over by `official/eas.ts` (`node official/eas.ts 3.1.0` writes `src/eas.ts`).

### What it makes

- Invoice (380) and credit note (381), one currency with two decimals, any number of lines up to 200. A credit note has no due date and no payment terms, and says which invoice it credits.
- VAT categories standard rate (from 0.5 percent), zero rate, exempt, reverse charge and not subject to VAT, with several rates in one invoice. A discount per line, in percent or as an amount. Goods to a business in another EU country and exports (categories K and G) are not made.
- Amounts are exact: whole numbers and decimals, never floating point. A line is quantity times price rounded half away from zero to cents, less its discount. VAT is counted per category and rate on the sum of the lines.
- Dutch sellers need a KvK or OIN number. Between two German parties the seller needs a contact name, phone and email, the invoice a buyer reference and an IBAN, and the terms no `#`.
- The print is the invoice for a bookkeeper: parties with their registration, the references, the lines with units in words, the taxable amount and the VAT per rate, the totals, the payment reference and the terms.

### What it refuses

A case it cannot make correctly is listed as `Not made`, with the reason, and nothing is saved:

- sellers whose Peppol rules are national: Denmark, Greece, Iceland, Italy, Norway, Sweden and Slovakia,
- other VAT categories than the five above, and not subject to VAT mixed with another category,
- a seller without a VAT number,
- Greek VAT numbers with the prefix EL, which the EN 16931 rules of this version do not accept,
- other currencies than the offered ones, negative amounts, more than 200 lines, totals above 10 to the power of 13.

### What is checked, and what is not

Every rule that the form can break has a check of its own on the page, and the message shows the number of the rule. The page does not run the official rules: a browser cannot run Schematron of version 2. The official rules run in tests: `make official` makes invoices from random and damaged forms and runs the UBL 2.1 schema, the EN 16931 rules 1.3.17 and the Peppol rules 3.0.22 and 3.1.0 over each, and recounts every amount and compares every field with the form in Python. `make test` runs it too, with 150 forms, so a merge cannot go in when an invoice fails. The rule files are pinned by checksum. The page says `Official rules not run here` next to every result, and `Not checked` when one of its own checks could not run.

The Peppol rules 3.1.0 become mandatory on 2027-02-22. The page names the date before it and says `in force` after it. Six months later it says that newer rules may apply.

### What stays in the browser

Nothing is sent: the page forbids every connection in its content security policy, and a test tries fetch, a socket, an event source, a beacon and an image against a second server and sees no request arrive. Nothing is stored: no cookies, no storage, no database, no cache, no service worker, and the fields are marked so that the browser does not remember them.

## Development

```sh
make setup
make dev
make check
make official
```

Vite builds the site. `make test` and `make official` need Docker. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
