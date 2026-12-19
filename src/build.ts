import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import type { Field, FormSchema, Issue } from './schema.ts';
import { validateSchema } from './schema.ts';
import { escapeHtml } from './html.ts';
import { clientScript } from './client.ts';
import { themeCss, type Theme } from './theme.ts';

export interface BuildOptions {
  out?: string;
  theme?: Theme;
}

export interface BuildResult {
  outputPath: string;
}

export class SchemaError extends Error {
  issues: Issue[];

  constructor(file: string, issues: Issue[]) {
    super(`${file}: invalid form schema (${issues.length} error${issues.length === 1 ? '' : 's'})`);
    this.name = 'SchemaError';
    this.issues = issues;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function loadSchemaFile(inputPath: string): Promise<FormSchema> {
  let text: string;
  try {
    text = await readFile(inputPath, 'utf8');
  } catch (error) {
    throw new Error(`cannot read ${inputPath}: ${errorMessage(error)}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new Error(`${inputPath}: invalid JSON - ${errorMessage(error)}`);
  }
  const result = validateSchema(raw);
  if (!result.ok) throw new SchemaError(inputPath, result.issues);
  return result.schema;
}

function describedBy(field: Field): string {
  const ids = [`ff-${field.name}-error`];
  if (field.help) ids.unshift(`ff-${field.name}-help`);
  return ids.join(' ');
}

function requiredMark(field: Field): string {
  return field.required ? '<span class="req" aria-hidden="true"> *</span>' : '';
}

function renderHelp(field: Field): string | null {
  if (!field.help) return null;
  return `<p class="help" id="ff-${field.name}-help">${escapeHtml(field.help)}</p>`;
}

function lengthAttrs(field: Field): string {
  const attrs: string[] = [];
  if (typeof field.min === 'number') attrs.push(` minlength="${field.min}"`);
  if (typeof field.max === 'number') attrs.push(` maxlength="${field.max}"`);
  return attrs.join('');
}

function inputExtraAttrs(field: Field): string {
  const attrs: string[] = [];
  if (field.type === 'number' || field.type === 'date') {
    if (field.min !== undefined) attrs.push(` min="${escapeHtml(String(field.min))}"`);
    if (field.max !== undefined) attrs.push(` max="${escapeHtml(String(field.max))}"`);
  } else {
    attrs.push(lengthAttrs(field));
  }
  if (field.type === 'email') attrs.push(' autocomplete="email"');
  if (field.type === 'url') attrs.push(' autocomplete="url"');
  return attrs.join('');
}

export function renderField(field: Field): string {
  const id = `ff-${field.name}`;
  const described = describedBy(field);
  const required = field.required ? ' required' : '';
  const reqMark = requiredMark(field);
  const help = renderHelp(field);
  const error = `<p class="error" id="${id}-error" hidden></p>`;
  const label = escapeHtml(field.label);
  const lines: string[] = [];

  if (field.type === 'radio' || (field.type === 'checkbox' && Array.isArray(field.options) && field.options.length > 0)) {
    lines.push(`<fieldset class="field group" id="${id}" aria-describedby="${described}">`);
    lines.push(`  <legend class="label">${label}${reqMark}</legend>`);
    if (help) lines.push(`  ${help}`);
    lines.push('  <div class="options">');
    for (const option of field.options ?? []) {
      lines.push(
        `    <label class="choice"><input type="${field.type}" name="${field.name}" value="${escapeHtml(option)}"${required}> <span>${escapeHtml(option)}</span></label>`,
      );
    }
    lines.push('  </div>');
    lines.push(`  ${error}`);
    lines.push('</fieldset>');
    return lines.join('\n');
  }

  if (field.type === 'checkbox') {
    lines.push('<div class="field">');
    lines.push(
      `  <label class="choice" for="${id}"><input id="${id}" type="checkbox" name="${field.name}" value="yes" aria-describedby="${described}"${required}> <span>${label}${reqMark}</span></label>`,
    );
    if (help) lines.push(`  ${help}`);
    lines.push(`  ${error}`);
    lines.push('</div>');
    return lines.join('\n');
  }

  lines.push('<div class="field">');
  lines.push(`  <label class="label" for="${id}">${label}${reqMark}</label>`);
  if (help) lines.push(`  ${help}`);

  if (field.type === 'textarea') {
    lines.push(`  <textarea id="${id}" name="${field.name}" rows="4" aria-describedby="${described}"${required}${lengthAttrs(field)}></textarea>`);
  } else if (field.type === 'select') {
    lines.push(`  <select id="${id}" name="${field.name}" aria-describedby="${described}"${required}>`);
    lines.push('    <option value="">Choose an option</option>');
    for (const option of field.options ?? []) {
      lines.push(`    <option value="${escapeHtml(option)}">${escapeHtml(option)}</option>`);
    }
    lines.push('  </select>');
  } else {
    lines.push(
      `  <input id="${id}" name="${field.name}" type="${field.type}" aria-describedby="${described}"${required}${inputExtraAttrs(field)}>`,
    );
  }

  lines.push(`  ${error}`);
  lines.push('</div>');
  return lines.join('\n');
}

const BASE_CSS = `* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--fg);
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  font-size: 16px;
  line-height: 1.5;
}
.wrap { max-width: 40rem; margin: 0 auto; padding: 2.5rem 1rem 4rem; }
h1 { font-size: clamp(1.5rem, 3vw + 1rem, 2rem); line-height: 1.2; margin: 0 0 0.5rem; }
.description { color: var(--muted); margin: 0 0 2rem; }
.field { margin: 0 0 1.5rem; }
fieldset.field { border: 0; padding: 0; margin-left: 0; margin-right: 0; min-width: 0; }
.label, legend.label { display: block; font-weight: 600; margin: 0 0 0.25rem; padding: 0; }
.req { color: var(--error); }
.help { color: var(--muted); font-size: 0.875rem; margin: 0 0 0.5rem; }
input[type="text"], input[type="email"], input[type="url"], input[type="number"], input[type="date"], textarea, select {
  width: 100%;
  padding: 0.625rem 0.75rem;
  font: inherit;
  color: var(--fg);
  background: var(--field-bg);
  border: 1px solid var(--border);
  border-radius: 8px;
}
textarea { resize: vertical; min-height: 6rem; }
input:focus-visible, textarea:focus-visible, select:focus-visible, button:focus-visible {
  outline: 3px solid var(--focus);
  outline-offset: 2px;
}
input[type="checkbox"], input[type="radio"] {
  width: 1.125rem;
  height: 1.125rem;
  margin: 0.2rem 0 0;
  accent-color: var(--accent);
  flex: none;
}
.options { display: grid; gap: 0.5rem; }
.choice { display: flex; gap: 0.5rem; align-items: flex-start; }
.submit {
  font: inherit;
  font-weight: 600;
  padding: 0.75rem 1.25rem;
  color: var(--accent-fg);
  background: var(--accent);
  border: 0;
  border-radius: 8px;
  cursor: pointer;
}
.submit:hover { text-decoration: underline; }
.status { margin: 1rem 0 0; color: var(--muted); }
.error { margin: 0.35rem 0 0; color: var(--error); font-size: 0.875rem; font-weight: 600; }
.error[hidden] { display: none; }
input[aria-invalid="true"], textarea[aria-invalid="true"], select[aria-invalid="true"] {
  border-color: var(--error);
  border-width: 2px;
}
.noscript { margin-top: 2rem; color: var(--muted); }
@media (max-width: 30rem) {
  .wrap { padding: 1.5rem 0.75rem 3rem; }
}`;

function indent(block: string, spaces: number): string {
  const pad = ' '.repeat(spaces);
  return block
    .split('\n')
    .map((line) => (line === '' ? line : pad + line))
    .join('\n');
}

export function renderHtml(schema: FormSchema, options: BuildOptions = {}): string {
  const theme = options.theme ?? 'light';
  const fields = schema.fields
    .map(renderField)
    .map((block) => indent(block, 6))
    .join('\n');

  const lines: string[] = [
    '<!doctype html>',
    `<html lang="en" data-theme="${theme}">`,
    '<head>',
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    `  <title>${escapeHtml(schema.title)}</title>`,
    '  <style>',
    indent(themeCss(), 4),
    '',
    indent(BASE_CSS, 4),
    '  </style>',
    '</head>',
    '<body>',
    '  <main class="wrap">',
    '    <header class="form-header">',
    `      <h1>${escapeHtml(schema.title)}</h1>`,
  ];
  if (schema.description) {
    lines.push(`      <p class="description">${escapeHtml(schema.description)}</p>`);
  }
  lines.push(
    '    </header>',
    '    <form id="ff-form" novalidate>',
    fields,
    '      <button class="submit" type="submit">Submit</button>',
    '      <p class="status" id="ff-status" role="status" aria-live="polite"></p>',
    '    </form>',
    '    <noscript>',
    '      <p class="noscript">This form needs JavaScript to validate and submit your answers. The fields are still readable without it.</p>',
    '    </noscript>',
    '  </main>',
    '  <script>',
    indent(clientScript(schema), 2),
    '  </script>',
    '</body>',
    '</html>',
    '',
  );
  return lines.join('\n');
}

export async function buildFile(inputPath: string, options: BuildOptions = {}): Promise<BuildResult> {
  const schema = await loadSchemaFile(inputPath);
  const html = renderHtml(schema, options);
  const outDir = resolve(options.out ?? dirname(inputPath));
  const outputPath = join(outDir, `${basename(inputPath, extname(inputPath))}.html`);
  try {
    await mkdir(outDir, { recursive: true });
    await writeFile(outputPath, html, 'utf8');
  } catch (error) {
    throw new Error(`cannot write ${outputPath}: ${errorMessage(error)}`);
  }
  return { outputPath };
}
