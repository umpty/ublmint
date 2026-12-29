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

Text that cannot be seen (zero width spaces, direction marks, the soft hyphen, the word joiner, a byte order mark) is taken out of every field when it is typed or pasted, so that what is on the screen, what is counted and what is written is one text.

Amounts are read with the marks of the language of the browser shown beside the field as `= 1,250.00`, and the totals are written the same way. A number that can mean two things is never guessed: `1.250` and `1,250` could be twelve hundred and fifty or one and a quarter, so the field says so and offers both readings to click. `1.250,00` and `1,250.00` are clear and are read as 1250.00.

### The Peppol address

Choosing the country of a party chooses the type of address that an ordinary company there uses (KvK number for the Netherlands, enterprise number for Belgium, VAT number for Germany, SIREN with a suffix for France, OVT code for Finland, organisation or CVR number for Sweden, Norway and Denmark) and shows what the number looks like. Spaces, dots, dashes and small letters are taken out when the field is left (French suffixes keep their marks), a number as `0106:87654321` sets the type, and a Finnish business ID as `1234567-8` becomes the OVT code. A VAT number is never accepted as another kind of address.

An address that the page filled in from the registration number or the VAT number stays tied to it: when the field is left, a correction follows, and it is emptied when no number fits. The registration number wins over the VAT number; a Belgian company gets its enterprise number from the VAT number. An address that somebody typed or opened is never changed. The page says when the numbers beside it belong to another address (not when they are the same number or of the same country), and an address that came with an opened invoice is asked for as long as it is not answered, whatever was done in between (Open seller, New, Undo), when the name or the country of the party is another. The page remembers for every address where it came from: typed or opened for this customer, or made from a number of this party. An address made from a number that is no longer there is emptied; a typed one is asked about when the customer changed. One rule for every country, answered by a click on the number or by typing the address. The VAT number gives the address for Sweden, Denmark, Norway and Finland as well, the business ID of Finland is checked with its check digit. `Find` opens the directory of Peppol in a new window.

Where the forms are from: each type in `src/schemes.ts` has its source next to it. The forms of the Peppol code lists (version 9.8, `src/peppol.ts`, made by `node official/peppol.ts 9.8`) are used as the list gives them; the forms of the VAT numbers without one are the public description at https://en.wikipedia.org/wiki/VAT_identification_number, quoted word for word and looked for on that page by `node official/vat.ts`; Dutch, Belgian and Luxembourg VAT numbers follow the rules of Peppol BIS Billing 3.1.0. Types of Iceland, Italy, Slovakia, Switzerland, Liechtenstein and Greece are not offered yet: a buyer there can be addressed by GLN or DUNS, or by the VAT number of the country when it is in the list above.

### What it makes

- Invoice (380) and credit note (381), one currency with two decimals, any number of lines up to 200. A credit note has no due date and no payment terms, and says which invoice it credits.
- VAT categories standard rate (from 0.5 percent), zero rate, exempt, reverse charge and not subject to VAT, with several rates in one invoice. A discount per line, in percent or as an amount. Goods to a business in another EU country and exports (categories K and G) are not made.
- Amounts are exact: whole numbers and decimals, never floating point. A line is quantity times price rounded half away from zero to cents, less its discount. VAT is counted per category and rate on the sum of the lines.
- Dutch sellers need a KvK or OIN number. Between two German parties the seller needs a contact name, phone and email, the invoice a buyer reference and an IBAN, and the terms no `#`.
- The print is the invoice for a bookkeeper: parties with their registration, the references, the lines with units in words, the taxable amount and the VAT per rate, the totals, the payment reference and the terms. The page divides the lines over the sheets itself: it sets every line in the real width and font in a hidden block, reads the real heights and divides by those. In Chromium and Firefox every sheet says "Invoice N, page k of n", counted from the sheets it made, and has the column heads; a sheet holds what fits a Letter page with the usual margins, so with much larger margins or a smaller paper a sheet can run over and the numbers are then off. Safari prints a pixel smaller and the page can not know the margins that Safari uses: there every sheet that the page makes says the invoice number, without page numbers, and the sheets are made smaller. A description is at most 240 characters, because a longer one does not print right. The title of the page is the invoice while printing, for the header and footer of the browser. Amounts never break over two lines.

### What it refuses

A case it cannot make correctly is listed as `Not made`, with the reason, and nothing is saved:

- sellers whose Peppol rules are national: Denmark, Greece, Iceland, Italy, Norway, Sweden and Slovakia (buyers there are served: Sweden, Denmark and Norway have their own address type),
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
