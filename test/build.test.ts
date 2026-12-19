import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFile, renderHtml, SchemaError } from '../src/build.ts';
import { escapeHtml, jsonForScript } from '../src/html.ts';
import { PALETTES } from '../src/theme.ts';
import type { FormSchema } from '../src/schema.ts';

function fixture(name: string): string {
  return fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
}

function baseSchema(overrides: Partial<FormSchema> = {}): FormSchema {
  return {
    title: 'Contact us',
    fields: [{ name: 'email', label: 'Email', type: 'email', required: true }],
    submit: { mode: 'mailto', to: 'team@example.com' },
    ...overrides,
  };
}

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

test('text colors meet 4.5:1 contrast in both themes', () => {
  for (const [name, palette] of Object.entries(PALETTES)) {
    assert.ok(contrast(palette.fg, palette.bg) >= 4.5, `${name}: fg on bg is ${contrast(palette.fg, palette.bg).toFixed(2)}`);
    assert.ok(contrast(palette.muted, palette.bg) >= 4.5, `${name}: muted on bg is ${contrast(palette.muted, palette.bg).toFixed(2)}`);
    assert.ok(contrast(palette.muted, palette.panel) >= 4.5, `${name}: muted on panel is ${contrast(palette.muted, palette.panel).toFixed(2)}`);
    assert.ok(contrast(palette.error, palette.bg) >= 4.5, `${name}: error on bg is ${contrast(palette.error, palette.bg).toFixed(2)}`);
    assert.ok(contrast(palette.accentFg, palette.accent) >= 4.5, `${name}: button text is ${contrast(palette.accentFg, palette.accent).toFixed(2)}`);
    assert.ok(contrast(palette.border, palette.fieldBg) >= 3, `${name}: border on field bg is ${contrast(palette.border, palette.fieldBg).toFixed(2)}`);
  }
});

test('escapeHtml escapes every HTML-sensitive character', () => {
  assert.equal(escapeHtml(`<a href="x">Tom & Jerry's</a>`), '&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;');
});

test('jsonForScript escapes script-closing sequences', () => {
  const output = jsonForScript('</script><script>alert(1)</script>');
  assert.ok(!output.includes('</script>'));
  assert.ok(output.includes('\\u003c/script>'));
});

test('renders the title, description and submit button', () => {
  const html = renderHtml(baseSchema({ description: 'Say hello.' }));
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(html.includes('<title>Contact us</title>'));
  assert.ok(html.includes('<h1>Contact us</h1>'));
  assert.ok(html.includes('<p class="description">Say hello.</p>'));
  assert.ok(html.includes('<button class="submit" type="submit">Submit</button>'));
});

test('defaults to the light theme and switches to dark on request', () => {
  const light = renderHtml(baseSchema());
  const dark = renderHtml(baseSchema(), { theme: 'dark' });
  assert.ok(light.includes('data-theme="light"'));
  assert.ok(dark.includes('data-theme="dark"'));
  assert.ok(dark.includes(`--bg: ${PALETTES.dark.bg};`));
});

test('escapes HTML in the title and description', () => {
  const html = renderHtml(
    baseSchema({
      title: '<script>alert(1)</script>',
      description: '"><img src=x onerror=alert(2)>',
    }),
  );
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('&quot;&gt;&lt;img src=x onerror=alert(2)&gt;'));
});

test('escapes labels, options and help text', () => {
  const html = renderHtml(
    baseSchema({
      fields: [
        {
          name: 'pick',
          label: '<b>Pick one</b>',
          type: 'select',
          options: ['<i>one</i>', '"quoted"'],
          help: '<u>hint</u>',
        },
      ],
    }),
  );
  assert.ok(html.includes('&lt;b&gt;Pick one&lt;/b&gt;'));
  assert.ok(html.includes('&lt;i&gt;one&lt;/i&gt;'));
  assert.ok(html.includes('&quot;quoted&quot;'));
  assert.ok(html.includes('&lt;u&gt;hint&lt;/u&gt;'));
  assert.ok(!html.includes('<b>Pick one</b>'));
  assert.ok(!html.includes('<i>one</i>'));
});

test('hostile strings cannot break out of the inline script', () => {
  const html = renderHtml(
    baseSchema({
      title: '</script><script>alert(1)</script>',
      fields: [
        { name: 'note', label: '</script><script>alert(2)</script>', type: 'text', help: '</script>' },
        { name: 'code', label: 'Code', type: 'text', pattern: '</script><script>alert(3)</script>' },
      ],
    }),
  );
  assert.equal((html.match(/<script>/g) ?? []).length, 1);
  assert.equal((html.match(/<\/script>/g) ?? []).length, 1);
});

test('wires required state and aria-describedby to help and error ids', () => {
  const html = renderHtml(
    baseSchema({ fields: [{ name: 'email', label: 'Email', type: 'email', required: true, help: 'We reply fast.' }] }),
  );
  assert.match(html, /id="ff-email" name="email" type="email" aria-describedby="ff-email-help ff-email-error" required/);
  assert.ok(html.includes('<p class="help" id="ff-email-help">We reply fast.</p>'));
  assert.ok(html.includes('<p class="error" id="ff-email-error" hidden></p>'));
});

test('renders select fields with a placeholder and all options', () => {
  const markup = renderHtml(baseSchema({ fields: [{ name: 'topic', label: 'Topic', type: 'select', options: ['A', 'B'] }] }));
  assert.ok(markup.includes('<select id="ff-topic" name="topic"'));
  assert.ok(markup.includes('<option value="">Choose an option</option>'));
  assert.ok(markup.includes('<option value="A">A</option>'));
  assert.ok(markup.includes('<option value="B">B</option>'));
});

test('renders radio groups as a fieldset with a legend', () => {
  const markup = renderHtml(baseSchema({ fields: [{ name: 'role', label: 'Role', type: 'radio', required: true, options: ['Dev', 'Ops'] }] }));
  assert.ok(markup.includes('<fieldset class="field group" id="ff-role"'));
  assert.ok(markup.includes('<legend class="label">Role<span class="req" aria-hidden="true"> *</span></legend>'));
  assert.ok(markup.includes('type="radio" name="role" value="Dev" required'));
});

test('renders a checkbox group with options and a single checkbox without', () => {
  const group = renderHtml(baseSchema({ fields: [{ name: 'tools', label: 'Tools', type: 'checkbox', options: ['A', 'B'] }] }));
  assert.ok(group.includes('<fieldset class="field group" id="ff-tools"'));
  assert.ok(group.includes('type="checkbox" name="tools" value="A"'));
  const single = renderHtml(baseSchema({ fields: [{ name: 'terms', label: 'I agree', type: 'checkbox' }] }));
  assert.ok(single.includes('<input id="ff-terms" type="checkbox" name="terms" value="yes"'));
  assert.ok(!single.includes('<fieldset'));
});

test('applies number and date bounds as min/max attributes', () => {
  const markup = renderHtml(
    baseSchema({
      fields: [
        { name: 'age', label: 'Age', type: 'number', min: 0, max: 60 },
        { name: 'day', label: 'Day', type: 'date', min: '2020-01-01', max: '2020-12-31' },
      ],
    }),
  );
  assert.ok(markup.includes('type="number" aria-describedby="ff-age-error" min="0" max="60"'));
  assert.ok(markup.includes('type="date" aria-describedby="ff-day-error" min="2020-01-01" max="2020-12-31"'));
});

test('applies length bounds to text inputs and textareas', () => {
  const markup = renderHtml(
    baseSchema({
      fields: [
        { name: 'name', label: 'Name', type: 'text', min: 2, max: 80 },
        { name: 'notes', label: 'Notes', type: 'textarea', max: 500 },
      ],
    }),
  );
  assert.ok(markup.includes('minlength="2" maxlength="80"'));
  assert.ok(markup.includes('<textarea id="ff-notes" name="notes" rows="4" aria-describedby="ff-notes-error" maxlength="500"></textarea>'));
});

test('embeds the pattern as JSON in the script, not as a raw HTML attribute', () => {
  const markup = renderHtml(baseSchema({ fields: [{ name: 'code', label: 'Code', type: 'text', pattern: '^\\d+$' }] }));
  assert.ok(!markup.includes('pattern="'));
  assert.ok(markup.includes('"pattern":"^\\\\d+$"'));
});

test('embeds mailto submit configuration', () => {
  const markup = renderHtml(baseSchema());
  assert.ok(markup.includes('"mode":"mailto","to":"team@example.com"'));
  assert.ok(markup.includes('ffMailto(SUBMIT.to, TITLE'));
});

test('embeds endpoint submit configuration and posts JSON', () => {
  const markup = renderHtml(baseSchema({ submit: { mode: 'endpoint', url: 'https://example.com/hook' } }));
  assert.ok(markup.includes('"mode":"endpoint","url":"https://example.com/hook"'));
  assert.ok(markup.includes('fetch(SUBMIT.url'));
  assert.ok(markup.includes('JSON.stringify({ form: TITLE, submittedAt: new Date().toISOString(), fields: data })'));
});

test('never uses alert()', () => {
  assert.ok(!renderHtml(baseSchema()).includes('alert('));
});

test('the inline script is syntactically valid for every field type', () => {
  const markup = renderHtml({
    title: 'Everything',
    fields: [
      { name: 'a', label: 'A', type: 'text', required: true, min: 1, max: 5, pattern: '^x' },
      { name: 'b', label: 'B', type: 'email', help: 'h' },
      { name: 'c', label: 'C', type: 'textarea', max: 10 },
      { name: 'd', label: 'D', type: 'select', options: ['x', 'y'] },
      { name: 'e', label: 'E', type: 'radio', options: ['x'] },
      { name: 'f', label: 'F', type: 'checkbox', options: ['x', 'y'] },
      { name: 'g', label: 'G', type: 'checkbox' },
      { name: 'h', label: 'H', type: 'number', min: 0, max: 9 },
      { name: 'i', label: 'I', type: 'date', min: '2020-01-01' },
      { name: 'j', label: 'J', type: 'url' },
    ],
    submit: { mode: 'endpoint', url: 'https://example.com/submit' },
  });
  const script = markup.split('<script>')[1]!.split('</script>')[0]!;
  assert.doesNotThrow(() => new vm.Script(script));
});

test('buildFile writes <name>.html into the output directory', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'formforge-build-'));
  try {
    const out = join(dir, 'forms');
    const result = await buildFile(fixture('contact.json'), { out, theme: 'dark' });
    assert.equal(result.outputPath, join(out, 'contact.html'));
    const markup = await readFile(result.outputPath, 'utf8');
    assert.ok(markup.startsWith('<!doctype html>'));
    assert.ok(markup.includes('data-theme="dark"'));
    assert.ok(markup.includes('Contact us'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('buildFile rejects an invalid schema with issues', async () => {
  await assert.rejects(buildFile(fixture('invalid-duplicate.json')), (error: unknown) => {
    assert.ok(error instanceof SchemaError);
    assert.ok(error.issues.some((issue) => /duplicate field name "email"/.test(issue.message)));
    return true;
  });
});
