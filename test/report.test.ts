import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildReport, renderTextReport } from '../src/report.ts';

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

function run(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const LINES = [
  { receivedAt: '2026-12-19T10:00:00.000Z', path: '/contact.html', body: { form: 'Contact', submittedAt: '2026-12-19T10:00:00.000Z', fields: { email: 'ada@example.com', message: 'Hi', topics: ['a', 'b'] } } },
  { receivedAt: '2026-12-19T11:00:00.000Z', path: '/contact.html', body: { form: 'Contact', fields: { email: 'ada@example.com', message: '', topics: ['b'] } } },
  { receivedAt: '2026-12-19T12:00:00.000Z', path: '/survey.html', body: { fields: { rating: 5 } } },
];

const TEXT = LINES.map((line) => JSON.stringify(line)).join('\n');

test('buildReport groups by form and summarizes fields', () => {
  const report = buildReport(TEXT);
  assert.equal(report.total, 3);
  assert.equal(report.skipped, 0);
  assert.deepEqual(report.forms.map((form) => form.path), ['/contact.html', '/survey.html']);

  const contact = report.forms[0]!;
  assert.equal(contact.count, 2);
  assert.equal(contact.first, '2026-12-19T10:00:00.000Z');
  assert.equal(contact.last, '2026-12-19T11:00:00.000Z');
  const email = contact.fields.find((field) => field.name === 'email')!;
  assert.equal(email.filled, 2);
  assert.equal(email.unique, 1);
  assert.deepEqual(email.values, [{ value: 'ada@example.com', count: 2 }]);

  const message = contact.fields.find((field) => field.name === 'message')!;
  assert.equal(message.filled, 1, 'empty strings are not answers');

  const topics = contact.fields.find((field) => field.name === 'topics')!;
  assert.equal(topics.filled, 2);
  assert.deepEqual(topics.values, [
    { value: 'b', count: 2 },
    { value: 'a', count: 1 },
  ]);

  // body without a fields object is treated as the fields themselves
  assert.deepEqual(report.forms[1]!.fields.map((field) => field.name), ['rating']);
});

test('buildReport survives blank, malformed and non-object lines', () => {
  const report = buildReport(`${TEXT}\n\nnot json\n[1,2]\n`);
  assert.equal(report.total, 3);
  assert.equal(report.skipped, 2);
});

test('buildReport counts false and empty arrays as unanswered', () => {
  const report = buildReport(
    JSON.stringify({ path: '/f', body: { fields: { agree: false, picks: [], name: 'x' } } }),
  );
  const fields = report.forms[0]!.fields;
  assert.equal(fields.find((field) => field.name === 'agree')!.filled, 0);
  assert.equal(fields.find((field) => field.name === 'picks')!.filled, 0);
  assert.equal(fields.find((field) => field.name === 'name')!.filled, 1);
});

test('renderTextReport prints a readable summary', () => {
  const text = renderTextReport(buildReport(TEXT));
  assert.match(text, /submissions: 3 across 2 forms/);
  assert.match(text, /\/contact\.html {2}2 submissions/);
  assert.match(text, /email +2 filled +1 unique/);
  assert.match(text, /ada@example\.com {2}\(2\)/);
});

test('renderTextReport caps long value lists and says so', () => {
  const many = Array.from({ length: 8 }, (_, index) =>
    JSON.stringify({ path: '/f', body: { fields: { pick: `v${index}` } } }),
  ).join('\n');
  const text = renderTextReport(buildReport(many), 3);
  assert.match(text, /\.\.\. 5 more \(use --json for all\)/);
});

test('renderTextReport handles an empty file', () => {
  assert.equal(renderTextReport(buildReport('')), 'no submissions found\n');
  assert.match(renderTextReport(buildReport('bad line\n')), /no submissions found \(1 unreadable line skipped\)/);
});

test('CLI: report prints text and --json prints the full structure', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'formforge-report-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'submissions.jsonl');
  await writeFile(file, `${TEXT}\n`);

  const text = run(['report', file]);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /submissions: 3 across 2 forms/);

  const json = run(['report', file, '--json']);
  assert.equal(json.status, 0, json.stderr);
  const parsed = JSON.parse(json.stdout) as { total: number; forms: { path: string }[] };
  assert.equal(parsed.total, 3);
  assert.deepEqual(parsed.forms.map((form) => form.path), ['/contact.html', '/survey.html']);
});

test('CLI: report rejects missing files, bad flags and extra arguments', () => {
  assert.equal(run(['report']).status, 2);
  assert.equal(run(['report', 'a.jsonl', 'b.jsonl']).status, 2);
  assert.equal(run(['report', 'a.jsonl', '--json=1']).status, 2);
  assert.equal(run(['report', 'does-not-exist.jsonl']).status, 1);
});

test('CLI: --help documents report', () => {
  assert.match(run(['--help']).stdout, /formforge report <submissions\.jsonl>/);
});
