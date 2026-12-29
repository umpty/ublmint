# Architecture

## Context

One page in the browser. It talks to nobody. Files go in by the file picker and out by a download link made in the page.

## Components

| Component | Responsible for | May depend on |
|---|---|---|
| `src/decimal.ts` | Exact decimal numbers on bigint, parsing, rounding | nothing |
| `src/codes.ts` | Code lists: currencies, countries, units, address schemes, VAT categories | nothing |
| `src/model.ts` | The form, blank values, cleaning of text | codes |
| `src/calc.ts` | Line amounts and totals | decimal, model, codes |
| `src/checks.ts` | The rules of the page, each with a rule number and a message | calc, codes, decimal, model |
| `src/xml.ts` | Writes UBL 2.1 from a form that passed the checks | calc, codes, model |
| `src/xmltree.ts` | Reads the small part of XML that `xml.ts` writes | nothing |
| `src/exchange.ts` | Reads its own XML back, the seller file | checks, xml, xmltree, model |
| `src/rules.ts` | Which rule release applies on a day | nothing |
| `src/sheet.ts` | The print layout | calc, model |
| `src/view.ts` | The screen: fields, ledger, messages, files | all of the above, dom, text |
| `src/main.ts` | Gives the view the clock, the download and the print | view, rules |
| `official/` | Runs the official rule files over what the page makes, in a container | src, test/support |

## Concurrency

One thread. Everything is synchronous except reading a chosen file.

## Data

Nothing is stored. A form lives in memory until the page closes. The seller file is JSON with `ublmint`, `version` and the seller, the IBAN and the payment terms. A file with another version is refused.

## Flows

1. A key press changes the form, `check` runs every rule, the ledger and the messages are painted.
2. Download: when every rule ran and passed, `toXml` writes the file. Otherwise the first problem gets the focus and all messages show.
3. Open: `parseXml` reads the tree, the form is rebuilt, the checks run and `toXml` must give the same text back. Otherwise the file is refused.

## Threats

| Asset | Entry point | Trust boundary | Threat | Defence |
|---|---|---|---|---|
| What the user types | The page | The browser | It leaves the browser | `connect-src 'none'`, no forms, no storage, no third party requests; tested in three engines against a second server |
| The page | An XML file that is opened | File picker | Entities, deep nesting, size, text that changes the XML | Own reader that refuses declarations, comments, CDATA, instructions, entities beyond the five and numeric ones, nesting above 20, size above 2 MB; the file must write back identically |
| The page | A seller file | File picker | Wrong shape, large | Exact keys, strings only, size limit, version |
| The XML made | Text fields | Writer | Markup in a name | Every text is escaped, control and direction characters are refused, tested over generated damage |
| The invoice | The form | Checks | A wrong total, a missing rule | Exact arithmetic, an independent count in tests, the official rules in a container |

Out of scope: a person who edits the page in their own browser, a browser extension that reads the page.

## Constraints

Any browser that is Baseline widely available. Budgets are measured on the build.

| Budget | Target | Measured by |
|---|---|---|
| Site size, compressed | 100 kilobytes | `make lint` |

## Design tokens

`src/tokens.css`.
