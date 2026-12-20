# formforge

Build a standalone HTML form from a JSON file - an open-source replacement for hosted form builders like Typeform when all you need is a form.

No dependencies, no account, no dashboard, no framework. `formforge build` turns one JSON file into one HTML file with accessible markup, inline validation and a light or dark theme. Submissions either open the visitor's email client (`mailto:`) or POST JSON to an endpoint you control.

## Requirements

Node 24 or newer. Nothing else - there is no `npm install` step.

## Install

```sh
git clone https://github.com/shivang-jindal/formforge.git
cd formforge
node src/cli.ts --help
# optional: put `formforge` on your PATH
npm link
```

## Quick start

```sh
node src/cli.ts check examples/contact.json
node src/cli.ts build examples/contact.json --out forms/
node src/cli.ts serve forms/
```

Then open http://localhost:4500/contact.html.

## Commands

### build

```sh
formforge build <form.json> [--out <dir>] [--theme light|dark]
```

Writes `<name>.html` into `--out` (default: the directory of the input file). `--theme` picks the color palette (default `light`).

### check

```sh
formforge check <form.json>
```

Validates the schema and prints precise errors with paths such as `fields[2].type`, then exits 1 on findings. Examples: unknown field type, duplicate field names, `select` without options, an invalid regular expression in `pattern`, a `mailto` submit without `to`, and unknown keys (a typo like `requird` is reported instead of silently ignored).

### serve

```sh
formforge serve <dir> [--port <port>] [--save <file>]
```

A static file server for the built forms plus a submission endpoint: any POST body that is valid JSON is printed to the terminal and answered with `{"ok": true}`. With `--save <file>` every accepted submission is also appended to that file as one JSON line (`{ receivedAt, path, body }`), so submissions outlive the terminal. Point `submit.url` at `http://localhost:4500/submit` to test endpoint mode locally.

### report

```sh
formforge report <submissions.jsonl> [--json]
```

Summarizes a file written by `serve --save`: submissions per form, the first and last timestamp, and per field how many answers were filled, how many were unique, and the most common values. Multi-select answers count each chosen option; empty strings, `false`, `null` and empty arrays count as unanswered. Unreadable lines are counted and skipped, never fatal. `--json` prints the full structure (every value, not just the top five).

```text
$ formforge report submissions.jsonl
submissions: 12 across 1 form (2026-12-19T10:00:00.000Z to 2026-12-19T12:30:00.000Z)

/contact.html  12 submissions
  email    12 filled  9 unique
    ada@example.com  (3)
    grace@example.com  (2)
  message  10 filled  10 unique
```

## Schema reference

```json
{
  "title": "Contact us",
  "description": "Optional intro text",
  "fields": [
    { "name": "email", "label": "Email", "type": "email", "required": true }
  ],
  "submit": { "mode": "mailto", "to": "team@example.com" }
}
```

Top level:

| key | type | notes |
| --- | --- | --- |
| `title` | string | required, non-empty |
| `description` | string | optional intro paragraph |
| `fields` | array | at least one field |
| `submit` | object | required |

Each field:

| key | type | notes |
| --- | --- | --- |
| `name` | string | required, unique; starts with a letter, then letters, digits, `_` or `-` (max 64) |
| `label` | string | required |
| `type` | string | `text`, `email`, `textarea`, `select`, `radio`, `checkbox`, `number`, `date` or `url` |
| `required` | boolean | optional |
| `options` | string[] | required for `select` and `radio`; makes `checkbox` a group |
| `min` / `max` | number or date string | numeric bounds for `number`, `YYYY-MM-DD` bounds for `date`, character length for `text`, `email`, `url`, `textarea` |
| `pattern` | string | JavaScript regular expression source; `text`, `email`, `url`, `textarea` only |
| `help` | string | hint text shown under the label |

`submit`:

| mode | needs |
| --- | --- |
| `mailto` | `to`: an email address |
| `endpoint` | `url`: an absolute http(s) URL |

## What the generated page does

- Validates on submit and shows inline messages, wired through `aria-describedby` and `aria-invalid`, then focuses the first invalid field. No `alert()`.
- `mailto` mode composes a subject (the form title) and a plain-text body of `Label: value` lines.
- Endpoint mode POSTs `{ form, submittedAt, fields }` as JSON.
- Themes are CSS variables; both palettes meet 4.5:1 text contrast (checked by the test suite).
- Responsive single column, visible focus states, and a `noscript` notice.

## Limits

What it does not do:

- No submission inbox, dashboard or file uploads (`serve --save` appends JSON lines and `report` summarizes them).
- No multi-page forms, conditional logic, payments or signatures.
- Validation runs in the browser only. If you run a real endpoint, validate again on the server.
- `mailto` mode depends on the visitor's mail client and its URL length limits.
- The generated form needs JavaScript to validate and submit; without it the fields are still readable.
- `serve` is for local testing only. The echo endpoint accepts anything and forgets it immediately.

## Development

```sh
node --test
```

Node runs the TypeScript directly through type stripping - there is no build step. `tsconfig.json` is for editor support; because the project has zero dependencies, no `@types/node` is bundled, so editors show `node:` imports untyped unless you install it locally.

## Layout

```
src/cli.ts      argument parsing and command dispatch
src/schema.ts   schema types and validation (check)
src/build.ts    HTML generation and file output
src/client.ts   the inline JavaScript shipped in the page
src/theme.ts    color palettes and CSS variables
src/server.ts   static server and submission echo endpoint
test/           node:test suites and fixtures
examples/       real, valid form schemas
```

## License

MIT
