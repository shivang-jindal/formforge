import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSchema, validateSchema } from '../src/schema.ts';

function validForm(): Record<string, unknown> {
  return {
    title: 'Contact us',
    fields: [{ name: 'email', label: 'Email', type: 'email', required: true }],
    submit: { mode: 'mailto', to: 'team@example.com' },
  };
}

function paths(issues: { path: string }[]): string[] {
  return issues.map((issue) => issue.path);
}

function withFields(fields: unknown): Record<string, unknown> {
  return { ...validForm(), fields };
}

test('accepts a valid schema', () => {
  assert.deepEqual(checkSchema(validForm()), []);
});

test('accepts every supported field type', () => {
  const form = withFields([
    { name: 'a', label: 'A', type: 'text' },
    { name: 'b', label: 'B', type: 'email' },
    { name: 'c', label: 'C', type: 'textarea' },
    { name: 'd', label: 'D', type: 'select', options: ['x'] },
    { name: 'e', label: 'E', type: 'radio', options: ['x'] },
    { name: 'f', label: 'F', type: 'checkbox' },
    { name: 'g', label: 'G', type: 'number', min: 1, max: 5 },
    { name: 'h', label: 'H', type: 'date', min: '2020-01-01', max: '2025-12-31' },
    { name: 'i', label: 'I', type: 'url' },
  ]);
  assert.deepEqual(checkSchema(form), []);
});

test('rejects unknown keys instead of silently ignoring typos', () => {
  const field = withFields([{ name: 'a', label: 'A', type: 'text', requird: true }]);
  const fieldIssues = checkSchema(field);
  assert.ok(
    fieldIssues.some((issue) => issue.path === 'fields[0].requird' && /unknown key/.test(issue.message)),
    JSON.stringify(fieldIssues),
  );

  const top = { ...validForm(), titel: 'Oops' };
  assert.ok(paths(checkSchema(top)).includes('titel'));

  const submit = { ...validForm(), submit: { mode: 'mailto', to: 'a@b.co', urll: 'x' } };
  assert.ok(paths(checkSchema(submit)).includes('submit.urll'));
});

test('rejects a non-object schema', () => {
  assert.deepEqual(checkSchema('nope'), [{ path: '', message: 'schema must be a JSON object' }]);
});

test('reports a missing title', () => {
  const form = validForm();
  delete form.title;
  assert.ok(paths(checkSchema(form)).includes('title'));
});

test('reports an empty fields array', () => {
  assert.ok(paths(checkSchema(withFields([]))).includes('fields'));
});

test('reports an unknown field type with the allowed list', () => {
  const issues = checkSchema(withFields([{ name: 'phone', label: 'Phone', type: 'phone' }]));
  const issue = issues.find((candidate) => candidate.path === 'fields[0].type');
  assert.ok(issue);
  assert.match(issue.message, /unknown type "phone"/);
  assert.match(issue.message, /text, email, textarea/);
});

test('reports duplicate field names', () => {
  const issues = checkSchema(
    withFields([
      { name: 'email', label: 'Email', type: 'email' },
      { name: 'email', label: 'Backup email', type: 'email' },
    ]),
  );
  const issue = issues.find((candidate) => candidate.path === 'fields[1].name');
  assert.ok(issue);
  assert.match(issue.message, /duplicate field name "email"/);
});

test('reports a select without options', () => {
  const issues = checkSchema(withFields([{ name: 'topic', label: 'Topic', type: 'select' }]));
  assert.match(issues[0]!.message, /select fields need an options array/);
  assert.equal(issues[0]!.path, 'fields[0].options');
});

test('reports a radio with an empty options array', () => {
  const issues = checkSchema(withFields([{ name: 'pick', label: 'Pick', type: 'radio', options: [] }]));
  assert.match(issues[0]!.message, /radio fields need at least one option/);
});

test('reports an invalid pattern regex', () => {
  const issues = checkSchema(withFields([{ name: 'code', label: 'Code', type: 'text', pattern: '(' }]));
  const issue = issues.find((candidate) => candidate.path === 'fields[0].pattern');
  assert.ok(issue);
  assert.match(issue.message, /invalid regular expression/);
});

test('reports options on a field type that has no options', () => {
  const issues = checkSchema(withFields([{ name: 'title', label: 'Title', type: 'text', options: ['x'] }]));
  assert.match(issues[0]!.message, /options are only supported for select, radio and checkbox/);
});

test('reports a field name that is not identifier-safe', () => {
  const issues = checkSchema(withFields([{ name: '1 bad name', label: 'Bad', type: 'text' }]));
  assert.equal(issues[0]!.path, 'fields[0].name');
});

test('reports a mailto submit without a to address', () => {
  const form = { ...validForm(), submit: { mode: 'mailto' } };
  assert.match(checkSchema(form)[0]!.message, /mailto submissions need a "to" email address/);
});

test('reports an endpoint submit without a url', () => {
  const form = { ...validForm(), submit: { mode: 'endpoint' } };
  assert.match(checkSchema(form)[0]!.message, /endpoint submissions need a "url"/);
});

test('reports an endpoint url that is not http(s)', () => {
  const form = { ...validForm(), submit: { mode: 'endpoint', url: 'ftp://example.com/hook' } };
  assert.match(checkSchema(form)[0]!.message, /url must use http or https/);
});

test('reports min greater than max', () => {
  const issues = checkSchema(withFields([{ name: 'age', label: 'Age', type: 'number', min: 10, max: 5 }]));
  assert.match(issues[0]!.message, /min must be less than or equal to max/);
});

test('reports a date bound that is not YYYY-MM-DD', () => {
  const issues = checkSchema(withFields([{ name: 'day', label: 'Day', type: 'date', min: '01/01/2020' }]));
  assert.match(issues[0]!.message, /min must be a date string \(YYYY-MM-DD\)/);
});

test('validateSchema returns the typed schema when valid', () => {
  const result = validateSchema(validForm());
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.schema.title, 'Contact us');
});

test('validateSchema returns issues when invalid', () => {
  const result = validateSchema({ title: '' });
  assert.equal(result.ok, false);
  if (!result.ok) assert.ok(result.issues.length >= 2);
});
