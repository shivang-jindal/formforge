import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const FIXTURES = fileURLToPath(new URL('./fixtures/', import.meta.url));

function fixture(name: string): string {
  return join(FIXTURES, name);
}

function run(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

test('--help prints usage and exits 0', () => {
  const result = run(['--help']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage:/);
  assert.match(result.stdout, /formforge build <form.json>/);
});

test('--version prints the package version', () => {
  const result = run(['--version']);
  assert.equal(result.status, 0);
  assert.match(result.stdout.trim(), /^\d+\.\d+\.\d+$/);
});

test('check accepts a valid schema', () => {
  const result = run(['check', fixture('contact.json')]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /OK - 3 fields, mailto submit/);
});

test('check reports precise errors and exits 1', () => {
  const result = run(['check', fixture('invalid-duplicate.json')]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /fields\[1\]\.name: duplicate field name "email"/);
  assert.match(result.stderr, /1 error in/);
});

test('check reports a missing file and exits 1', () => {
  const result = run(['check', fixture('nope.json')]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /cannot read .*nope\.json/);
});

test('build writes an HTML file and exits 0', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'formforge-cli-'));
  try {
    const out = join(dir, 'forms');
    const result = run(['build', fixture('contact.json'), '--out', out, '--theme', 'dark']);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /wrote /);
    const markup = await readFile(join(out, 'contact.html'), 'utf8');
    assert.ok(markup.startsWith('<!doctype html>'));
    assert.ok(markup.includes('data-theme="dark"'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('build rejects an unknown theme and exits 2', () => {
  const result = run(['build', fixture('contact.json'), '--theme', 'neon']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--theme must be "light" or "dark"/);
});

test('unknown commands exit 2', () => {
  const result = run(['publish']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /unknown command "publish"/);
});

test('no arguments prints usage and exits 2', () => {
  const result = run([]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Usage:/);
});
