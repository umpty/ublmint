<img src=".github/logo.svg" width="72" height="72" alt="">

# ublmint

Make a correct electronic invoice for Peppol in the browser from a form, without an account and without sending it anywhere.

Not released yet.

## Install and update

Open <https://umpty.github.io/ublmint/>. A reload is the update.

To host it yourself, unpack `ublmint-v<version>.tar.gz` from the [latest release](https://github.com/umpty/ublmint/releases/latest) and serve the directory in it with any web server. Replace the directory to update.

## Usage

Type a name. The page greets it, and remembers it in the browser.

## Development

```sh
make setup
make dev
make check
```

Vite builds the site. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
