# Contributing

This project follows the [umpty handbook](https://github.com/umpty/handbook). Read `process.md` there before the first change.

```sh
make check
```

runs the lint, tests and audit of CI. `make fmt` formats, `make dev` serves the site and reloads it on every change. A change is ready when `make check` passes.

## Requirements

- Node 26
- make and jq
- `make setup` installs the rest, with Chromium, Firefox and WebKit in the cache of Playwright. On Linux the browsers also need system libraries: `sudo npx playwright install-deps`

## The official rules

`make official` makes thousands of invoices from random forms, also damaged ones, and runs each through the UBL 2.1 schema, the EN 16931 rules and the Peppol rules 3.0.22 and 3.1.0 in a container, and through an independent count of every amount in Python. It needs Docker, 1 CPU and 2 GB, and so does `make test`, which runs it with 150 forms and so decides the `gate`. The big run is `official.yml`, once a week and by hand. The rule files are downloaded when the image is built, checked against the checksums in `official/Dockerfile`, and are never part of this repository: the Peppol rules carry no license. A new release of the rules means new files, new checksums, and a line in `src/rules.ts`. The table of address schemes comes from `node official/eas.ts <version>`. `COUNT` and `SEED` choose the size and the start of the random run. A rule release is added in `official/Dockerfile` and in `src/rules.ts`.
