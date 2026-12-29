<img src=".github/logo.svg" width="72" height="72" alt="">

# ublmint

Make a correct electronic invoice for Peppol in the browser from a form, without an account and without sending it anywhere.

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

Text that cannot be seen (zero width spaces, direction marks, the soft hyphen, the word joiner, a byte order mark) is taken out of every field when it is typed or pasted, so that what is on the screen, what is counted and what is written is one text.

Amounts are read with the marks of the language of the browser shown beside the field as `= 1,250.00`, and the totals are written the same way. A number that can mean two things is never guessed: `1.250` and `1,250` could be twelve hundred and fifty or one and a quarter, so the field says so and offers both readings to click. `1.250,00` and `1,250.00` are clear and are read as 1250.00.

### The Peppol address

Choosing the country of a party chooses the type of address that an ordinary company there uses (KvK number for the Netherlands, enterprise number for Belgium, VAT number for Germany, SIREN with a suffix for France, OVT code for Finland, organisation or CVR number for Sweden, Norway and Denmark) and shows what the number looks like. Spaces, dots, dashes and small letters are taken out when the field is left (French suffixes keep their marks), a number as `0106:87654321` sets the type, and a Finnish business ID as `1234567-8` becomes the OVT code. A VAT number is never accepted as another kind of address.

An address that the page filled in from the registration number or the VAT number stays tied to it: when the field is left, a correction follows, and it is emptied when no number fits. The registration number wins over the VAT number; a Belgian company gets its enterprise number from the VAT number. An address that somebody typed or opened is never changed. When the name or the country of that party changes, the page asks whether the address is still theirs, until a click on the number or typing the address answers it. The page also says when the numbers beside an address belong to another one (not when they are the same number or of the same country). The VAT number gives the address for Sweden, Denmark, Norway and Finland as well, and the business ID of Finland is checked with its check digit. `Find` opens the directory of Peppol in a new window.

Where the forms are from: each type in `src/schemes.ts` has its source next to it. The forms of the Peppol code lists (version 9.8) are used as the list gives them; VAT numbers without one follow the [public description](https://en.wikipedia.org/wiki/VAT_identification_number); Dutch, Belgian and Luxembourg VAT numbers follow the rules of Peppol BIS Billing 3.1.0. Types of Iceland, Italy, Slovakia, Switzerland, Liechtenstein and Greece are not offered yet: a buyer there can be addressed by GLN or DUNS, or by the VAT number of the country when it is in the list above.

### What it makes

- Invoice (380) and credit note (381), one currency with two decimals, any number of lines up to 200. A credit note has no due date and no payment terms, and says which invoice it credits.
- VAT categories standard rate (from 0.5 percent), zero rate, exempt, reverse charge and not subject to VAT, with several rates in one invoice. A discount per line, in percent or as an amount. Goods to a business in another EU country and exports (categories K and G) are not made.
- Amounts are exact: whole numbers and decimals, never floating point. A line is quantity times price rounded half away from zero to cents, less its discount. VAT is counted per category and rate on the sum of the lines.
- Dutch sellers need a KvK or OIN number. Between two German parties the seller needs a contact name, phone and email, the invoice a buyer reference and an IBAN, and the terms no `#`.
- The print is the invoice for a bookkeeper: parties with their registration, the references, the lines with units in words, the taxable amount and the VAT per rate, the totals, the payment reference and the terms. Every sheet has the number of the invoice, and every sheet with lines has the column heads. In Chromium and Firefox a sheet says "Invoice N, page k of n"; in Safari it says the invoice number, without page numbers. A sheet fits an A4 or Letter page with the usual margins of the browser; with wider margins or a smaller paper a sheet can run over, and the page numbers are then off. A description is at most 240 characters. The title of the page is the invoice while printing, for the header and footer of the browser. Amounts never break over two lines.

### What it refuses

A case it cannot make correctly is listed as `Not made`, with the reason, and nothing is saved:

- sellers whose Peppol rules are national: Denmark, Greece, Iceland, Italy, Norway, Sweden and Slovakia (buyers there are served: Sweden, Denmark and Norway have their own address type),
- other VAT categories than the five above, and not subject to VAT mixed with another category,
- a seller without a VAT number,
- Greek VAT numbers with the prefix EL, which the EN 16931 rules of this version do not accept,
- other currencies than the offered ones, negative amounts, more than 200 lines, totals above 10 to the power of 13.

### Rules

Every rule that the form can break has a check on the page, and the message shows the number of the rule. The page has its own checks and does not run the Schematron files of EN 16931 and Peppol, so your Peppol provider validates the invoice again when you send it. When one of the checks can not run, the page says `Not checked` and saves nothing.

The Peppol rules 3.1.0 become mandatory on 2027-02-22. The page names the date before it and says `in force` after it. Six months later it says that newer rules may apply.

### What stays in the browser

Nothing is sent: the page forbids every connection in its content security policy. Nothing is stored: no cookies, no storage, no database, no cache, no service worker, and the fields are marked so that the browser does not remember them.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
