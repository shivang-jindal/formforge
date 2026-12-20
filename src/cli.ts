#!/usr/bin/env node
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { buildFile, loadSchemaFile, SchemaError } from './build.ts';
import { buildReport, renderTextReport } from './report.ts';
import { createStaticServer } from './server.ts';
import { isTheme } from './theme.ts';
import type { Issue } from './schema.ts';

const USAGE = `formforge - build standalone HTML forms from JSON

Usage:
  formforge build <form.json> [--out <dir>] [--theme light|dark]
  formforge check <form.json>
  formforge serve <dir> [--port <port>] [--save <file>]
  formforge report <submissions.jsonl> [--json]
  formforge --help
  formforge --version

Commands:
  build   Generate a standalone HTML form (with inline validation) from a JSON schema.
  check   Validate a form schema and report precise errors.
  serve   Serve built forms locally and echo POST submissions to the terminal.
  report  Summarize a submissions file saved by "serve --save".

Options:
  --out <dir>      Output directory for build (default: next to the input file)
  --theme <name>   Theme of the generated form: light or dark (default: light)
  --port <port>    Port for the local server (default: 4500)
  --save <file>    Append each accepted submission to <file> as one JSON line
  --json           With report: print the summary as JSON
  -h, --help       Show this help
  -v, --version    Show the version

Schema:
  {
    "title": "Contact us",
    "description": "Optional intro text",
    "fields": [
      { "name": "email", "label": "Email", "type": "email", "required": true }
    ],
    "submit": { "mode": "mailto", "to": "team@example.com" }
  }
  Field types: text, email, textarea, select, radio, checkbox, number, date, url.
  Submit modes: mailto (needs "to") or endpoint (needs "url").
`;

interface ParsedFlags {
  positionals: string[];
  flags: Record<string, string>;
  error?: string;
}

function parseFlags(args: string[], allowed: readonly string[], booleans: readonly string[] = []): ParsedFlags {
  const positionals: string[] = [];
  const flags: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      const name = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
      if (booleans.includes(name)) {
        if (eq !== -1) return { positionals, flags, error: `option --${name} does not take a value` };
        flags[name] = 'true';
        continue;
      }
      if (!allowed.includes(name)) return { positionals, flags, error: `unknown option --${name}` };
      let value: string;
      if (eq !== -1) {
        value = arg.slice(eq + 1);
      } else {
        const next = args[i + 1];
        if (next === undefined || next.startsWith('--')) return { positionals, flags, error: `option --${name} needs a value` };
        value = next;
        i++;
      }
      flags[name] = value;
    } else if (arg.startsWith('-') && arg !== '-') {
      return { positionals, flags, error: `unknown option ${arg}` };
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

function usageError(message: string): number {
  console.error(`formforge: ${message}`);
  console.error('Run "formforge --help" for usage.');
  return 2;
}

function formatIssue(file: string, issue: Issue): string {
  return issue.path ? `${file}: ${issue.path}: ${issue.message}` : `${file}: ${issue.message}`;
}

function reportSchemaError(file: string, error: SchemaError): void {
  for (const issue of error.issues) console.error(formatIssue(file, issue));
  console.error(`${error.issues.length} error${error.issues.length === 1 ? '' : 's'} in ${file}`);
}

async function readVersion(): Promise<string> {
  try {
    const pkgPath = fileURLToPath(new URL('../package.json', import.meta.url));
    const pkg = JSON.parse(await readFile(pkgPath, 'utf8')) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

async function main(argv: string[]): Promise<number> {
  if (argv.length === 0) {
    console.error(USAGE);
    return 2;
  }
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE);
    return 0;
  }
  if (argv[0] === '--version' || argv[0] === '-v') {
    console.log(await readVersion());
    return 0;
  }

  const command = argv[0]!;
  const rest = argv.slice(1);

  if (command === 'check') {
    const parsed = parseFlags(rest, []);
    if (parsed.error) return usageError(parsed.error);
    if (parsed.positionals.length !== 1) return usageError('check needs exactly one form file');
    const file = parsed.positionals[0]!;
    try {
      const schema = await loadSchemaFile(file);
      const count = schema.fields.length;
      console.log(`${file}: OK - ${count} field${count === 1 ? '' : 's'}, ${schema.submit.mode} submit`);
      return 0;
    } catch (error) {
      if (error instanceof SchemaError) {
        reportSchemaError(file, error);
        return 1;
      }
      console.error(`formforge: ${error instanceof Error ? error.message : String(error)}`);
      return 1;
    }
  }

  if (command === 'build') {
    const parsed = parseFlags(rest, ['out', 'theme']);
    if (parsed.error) return usageError(parsed.error);
    if (parsed.positionals.length !== 1) return usageError('build needs exactly one form file');
    const file = parsed.positionals[0]!;
    const theme = parsed.flags.theme ?? 'light';
    if (!isTheme(theme)) return usageError(`--theme must be "light" or "dark" (got "${theme}")`);
    try {
      const result = await buildFile(file, { out: parsed.flags.out, theme });
      console.log(`wrote ${result.outputPath}`);
      return 0;
    } catch (error) {
      if (error instanceof SchemaError) {
        reportSchemaError(file, error);
        return 1;
      }
      console.error(`formforge: ${error instanceof Error ? error.message : String(error)}`);
      return 1;
    }
  }

  if (command === 'report') {
    const parsed = parseFlags(rest, [], ['json']);
    if (parsed.error) return usageError(parsed.error);
    if (parsed.positionals.length !== 1) return usageError('report needs exactly one submissions file');
    const file = parsed.positionals[0]!;
    let text: string;
    try {
      text = await readFile(file, 'utf8');
    } catch (error) {
      console.error(`formforge: cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`);
      return 1;
    }
    const report = buildReport(text);
    if (parsed.flags.json !== undefined) console.log(JSON.stringify(report, null, 2));
    else process.stdout.write(renderTextReport(report));
    return 0;
  }

  if (command === 'serve') {    const parsed = parseFlags(rest, ['port', 'save']);
    if (parsed.error) return usageError(parsed.error);
    if (parsed.positionals.length > 1) return usageError('serve takes at most one directory');
    const dir = parsed.positionals[0] ?? '.';
    const portValue = parsed.flags.port ?? '4500';
    const port = Number(portValue);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      return usageError(`--port must be an integer between 0 and 65535 (got "${portValue}")`);
    }
    try {
      const info = await stat(dir);
      if (!info.isDirectory()) {
        console.error(`formforge: cannot serve ${dir} - not a directory`);
        return 1;
      }
    } catch {
      console.error(`formforge: cannot serve ${dir} - directory not found`);
      return 1;
    }
    const server = createStaticServer({ root: dir, savePath: parsed.flags.save });
    return await new Promise<number>((resolvePromise) => {
      server.once('error', (error: Error & { code?: string }) => {
        if (error.code === 'EADDRINUSE') {
          console.error(`formforge: port ${port} is already in use - pick another with --port`);
        } else {
          console.error(`formforge: cannot start server: ${error.message}`);
        }
        resolvePromise(1);
      });
      server.listen(port, () => {
        const address = server.address();
        const actualPort = typeof address === 'object' && address !== null ? address.port : port;
        console.log(`formforge serve: http://localhost:${actualPort}/ (root: ${dir})`);
        console.log('POST submissions are printed here. Press Ctrl+C to stop.');
      });
      server.once('close', () => resolvePromise(0));
    });
  }

  if (command.startsWith('-')) return usageError(`unknown option ${command}`);
  return usageError(`unknown command "${command}"`);
}

main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    console.error(`formforge: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
