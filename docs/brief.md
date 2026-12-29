# Brief

| Field | Value |
|---|---|
| Size | application |
| Blueprint | web-app, without a server |
| Stack | web |
| Owner | umpty |

## Problem

A small business without accounting software has no way to make an invoice that a Peppol access point accepts. The tools that make one are libraries, command line programs, services that take an account, or services that take the invoice.

## Users

A person who invoices a few times a month, to a customer who asks for Peppol. They know their own numbers and VAT rates and have never seen UBL. They do not want an account, and do not want a customer list on somebody else's server.

## Prior art

| Tool | Used or read | Gets right | Gets wrong | We take |
|---|---|---|---|---|
| @attestwire/en16931 1.26.1 | Installed in a container. Its check was run on an invoice made here: passes. README read. The generator was read, not run, because it needs a key | A free check on the own computer, Peppol BIS and XRechnung | Its maker of XML is `hosted`: the invoice goes to its server with an API key. The rules are its own rewrite. The manual steers to a paid service | Its pass as a second opinion, not as the proof |
| Official rule files: UBL 2.1 schema, EN 16931 1.3.17, Peppol BIS Billing 3.0.22 and 3.1.0 | Run in a container with Saxon-HE 12.9 and SchXslt 1.10.1 | The rules the receiving side runs | Schematron with XSLT 2: a browser cannot run them. The Peppol files carry no license, so they are not copied here | The proof in tests and in CI |
| phive 13.0.2 with phive-rules | Read | The official rules of many countries, kept up to date | Java, a library | The idea of running the official files |
| e-invoice-eu 3.5.0 | Read | Many formats from a spreadsheet or JSON | Command line and server | Nothing |
| Mustang 2.27.0, KoSIT validator 1.6.3 | Read | Complete for Factur-X and for Germany | Java, and they check, not make | Nothing |

## What makes this one worth using

- It makes the invoice in the browser from a form, and nothing leaves it. The page forbids connections in its own policy and a test shows that nothing is reached. Nothing is stored either.
- Every invoice it makes passes the official rules, and the page refuses what it cannot make correctly, with the reason. Both are tested against the official files in a container: thousands of generated forms, also damaged ones.

## Stack

TypeScript in the browser, Vite, no framework: follows [web.md](https://github.com/umpty/handbook/blob/main/web.md). There is nothing to host but static files. The rules run in Java only in tests, because a browser has XSLT 1 and the rules need XSLT 2. The page has checks of its own, one for each rule that the form can break.

## Scope

- One page: document, seller, buyer, lines, payment, with totals that count along.
- Invoice and credit note in UBL 2.1, Peppol BIS Billing 3.0, as a download. A print view.
- VAT categories S, Z, E, AE and O, several rates, a discount per line in percent or amount.
- Currencies with two decimals. Sellers in countries without national Peppol rules, and Dutch sellers.
- It reads back the XML it made, as a start for the next invoice. The seller and the way to pay can be saved in a file and opened again.
- Amounts are exact integers in cents and in the decimals of the price. Rounding is half away from zero, per line and per VAT group.

## Non goals

Sending over Peppol, receiving, checking other people's invoices, bookkeeping, payment, national formats (XRechnung, Italy, the Nordic countries, Greece, Slovakia), VAT categories K, G, L, M and B, document level discounts and charges, prepayments, attachments, storing invoices, accounts.

## Updates

A static site on GitHub Pages. A visitor gets the new version on the next visit. Nothing is stored, so there is nothing to migrate. The release is a copy of the site for people who host it themselves.

## Budgets

| Budget | Target | Measured by |
|---|---|---|
| Site size, compressed | 100 kilobytes | `make lint`, 17.8 kilobytes on 2026-12-29 |
| Totals after a key press | within one frame | unit tests drive the page with real events |
| Invoices that pass the official rules | all, zero differences | `make official` |

## Entry points

See [architecture.md](architecture.md).

## Deviations

- No routes and no URL state: what is typed is an invoice with other people's data, and it never goes into an address or a history.
- No storage of any kind and no export of everything: the seller file is the only thing kept, by the user, as a file.
- The test for the official rules is outside `test/`, in `official/`, because it needs Docker and runs by `make official` and on its own CI job.
- The page has a print button and a print layout instead of a second download.

## Done

- `make check` and `make official` pass on a quiet machine.
- A stranger fills in the form, downloads the XML and a Peppol access point accepts it: not tested, see the later list in the report.
- Every refusal has a test that shows why, and every check has a test that fails when it is removed.
