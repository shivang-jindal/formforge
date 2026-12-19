import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { CLIENT_HELPERS } from '../src/client.ts';

interface Helpers {
  ffMailto(to: string, subject: string, body: string): string;
  ffCheck(field: Record<string, unknown>, value: unknown): string;
  ffBody(fields: { name: string; label: string }[], data: Record<string, unknown>): string;
  ffIsEmail(value: string): boolean;
  ffIsUrl(value: string): boolean;
}

/** Evaluate the exact helper source that ships inside the generated page. */
function helpers(): Helpers {
  const context = vm.createContext({ URL });
  const exported = vm.runInContext(
    `${CLIENT_HELPERS}\n;({ ffMailto: ffMailto, ffCheck: ffCheck, ffBody: ffBody, ffIsEmail: ffIsEmail, ffIsUrl: ffIsUrl })`,
    context,
  );
  return exported as Helpers;
}

function meta(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'x',
    label: 'X',
    type: 'text',
    required: false,
    multiple: false,
    min: null,
    max: null,
    minLength: null,
    maxLength: null,
    pattern: null,
    ...overrides,
  };
}

test('ffMailto encodes the address, subject and body', () => {
  const url = helpers().ffMailto('team+forms@example.com', 'Contact us', 'Name: A&B\nMessage: hi there');
  assert.ok(url.startsWith('mailto:team%2Bforms%40example.com?'));
  const params = new URLSearchParams(url.slice(url.indexOf('?') + 1));
  assert.equal(params.get('subject'), 'Contact us');
  assert.equal(params.get('body'), 'Name: A&B\nMessage: hi there');
  assert.ok(!url.includes(' '));
  assert.ok(!url.includes('\n'));
});

test('ffMailto omits an empty subject and body', () => {
  assert.equal(helpers().ffMailto('a@b.co', '', ''), 'mailto:a%40b.co');
});

test('ffMailto encodes unicode as UTF-8 percent escapes', () => {
  const url = helpers().ffMailto('a@b.co', 'Héllo', 'Zoë & co');
  assert.ok(url.includes('%C3%A9'));
  assert.ok(!url.includes('ë'));
});

test('ffCheck requires a value when the field is required', () => {
  const h = helpers();
  assert.equal(h.ffCheck(meta({ required: true }), ''), 'This field is required.');
  assert.equal(h.ffCheck(meta(), ''), '');
});

test('ffCheck gives select and radio their own required message', () => {
  const h = helpers();
  assert.equal(h.ffCheck(meta({ type: 'select', required: true }), ''), 'Please select an option.');
  assert.equal(h.ffCheck(meta({ type: 'radio', required: true }), ''), 'Please select an option.');
});

test('ffCheck validates emails', () => {
  const h = helpers();
  assert.equal(h.ffCheck(meta({ type: 'email' }), 'not-an-email'), 'Enter a valid email address.');
  assert.equal(h.ffCheck(meta({ type: 'email' }), 'ada@example.com'), '');
  assert.equal(h.ffIsEmail('ada@example.com'), true);
  assert.equal(h.ffIsEmail('ada@example'), false);
});

test('ffCheck validates urls including the protocol', () => {
  const h = helpers();
  assert.equal(h.ffCheck(meta({ type: 'url' }), 'example.com'), 'Enter a valid URL, including https://.');
  assert.equal(h.ffCheck(meta({ type: 'url' }), 'ftp://example.com'), 'Enter a valid URL, including https://.');
  assert.equal(h.ffCheck(meta({ type: 'url' }), 'https://example.com/a?b=c'), '');
  assert.equal(h.ffIsUrl('https://example.com'), true);
});

test('ffCheck enforces number bounds', () => {
  const h = helpers();
  const field = meta({ type: 'number', min: 1, max: 10 });
  assert.equal(h.ffCheck(field, '0'), 'Must be at least 1.');
  assert.equal(h.ffCheck(field, '11'), 'Must be at most 10.');
  assert.equal(h.ffCheck(field, '5'), '');
  assert.equal(h.ffCheck(field, 'abc'), 'Enter a valid number.');
});

test('ffCheck enforces date bounds', () => {
  const h = helpers();
  const field = meta({ type: 'date', min: '2020-01-01', max: '2020-12-31' });
  assert.equal(h.ffCheck(field, '2019-12-31'), 'Date must be on or after 2020-01-01.');
  assert.equal(h.ffCheck(field, '2021-01-01'), 'Date must be on or before 2020-12-31.');
  assert.equal(h.ffCheck(field, '2020-06-15'), '');
});

test('ffCheck enforces length bounds and patterns', () => {
  const h = helpers();
  assert.equal(h.ffCheck(meta({ minLength: 3 }), 'ab'), 'Must be at least 3 characters.');
  assert.equal(h.ffCheck(meta({ maxLength: 3 }), 'abcd'), 'Must be at most 3 characters.');
  assert.equal(h.ffCheck(meta({ pattern: '^\\d+$' }), 'abc'), 'This value does not match the expected format.');
  assert.equal(h.ffCheck(meta({ pattern: '^\\d+$' }), '123'), '');
});

test('ffCheck enforces a pattern on email and url fields too', () => {
  const h = helpers();
  const email = meta({ type: 'email', pattern: '@example\\.com$' });
  assert.equal(h.ffCheck(email, 'ada@other.org'), 'This value does not match the expected format.');
  assert.equal(h.ffCheck(email, 'ada@example.com'), '');
  const url = meta({ type: 'url', pattern: '^https://example\\.com' });
  assert.equal(h.ffCheck(url, 'https://other.com'), 'This value does not match the expected format.');
  assert.equal(h.ffCheck(url, 'https://example.com/x'), '');
});

test('ffCheck requires a single checkbox to be checked', () => {
  const h = helpers();
  assert.equal(h.ffCheck(meta({ type: 'checkbox', required: true }), false), 'Please check this box to continue.');
  assert.equal(h.ffCheck(meta({ type: 'checkbox', required: true }), true), '');
});

test('ffCheck requires at least one option in a checkbox group', () => {
  const h = helpers();
  const field = meta({ type: 'checkbox', multiple: true, required: true });
  assert.equal(h.ffCheck(field, []), 'Please select at least one option.');
  assert.equal(h.ffCheck(field, ['A']), '');
});

test('ffBody skips empty values and joins arrays', () => {
  const body = helpers().ffBody(
    [
      { name: 'name', label: 'Name' },
      { name: 'tools', label: 'Tools' },
      { name: 'notes', label: 'Notes' },
      { name: 'ok', label: 'OK' },
    ],
    { name: 'Ada', tools: ['a', 'b'], notes: '', ok: true },
  );
  assert.equal(body, 'Name: Ada\nTools: a, b\nOK: true');
});
