import type { Field, FieldType, FormSchema } from './schema.ts';
import { jsonForScript } from './html.ts';

interface FieldMeta {
  name: string;
  label: string;
  type: FieldType;
  required: boolean;
  multiple: boolean;
  min: number | string | null;
  max: number | string | null;
  minLength: number | null;
  maxLength: number | null;
  pattern: string | null;
}

const STRING_TYPES: readonly FieldType[] = ['text', 'email', 'url', 'textarea'];

export function fieldMeta(field: Field): FieldMeta {
  const meta: FieldMeta = {
    name: field.name,
    label: field.label,
    type: field.type,
    required: field.required === true,
    multiple: field.type === 'checkbox' && Array.isArray(field.options) && field.options.length > 0,
    min: null,
    max: null,
    minLength: null,
    maxLength: null,
    pattern: null,
  };
  if (field.type === 'number' || field.type === 'date') {
    meta.min = field.min ?? null;
    meta.max = field.max ?? null;
  } else if (STRING_TYPES.includes(field.type)) {
    meta.minLength = typeof field.min === 'number' ? field.min : null;
    meta.maxLength = typeof field.max === 'number' ? field.max : null;
  }
  if (typeof field.pattern === 'string' && STRING_TYPES.includes(field.type)) {
    meta.pattern = field.pattern;
  }
  return meta;
}

/**
 * Pure helpers shipped inside the generated page. They are written as plain
 * JavaScript so the exact text that runs in the browser can be evaluated in
 * tests (see test/client.test.ts).
 */
export const CLIENT_HELPERS = String.raw`
function ffMailto(to, subject, body) {
  var parts = [];
  if (subject) parts.push('subject=' + encodeURIComponent(subject));
  if (body) parts.push('body=' + encodeURIComponent(body));
  return 'mailto:' + encodeURIComponent(to) + (parts.length ? '?' + parts.join('&') : '');
}
function ffIsEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
function ffIsUrl(value) {
  try {
    var parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch (error) {
    return false;
  }
}
function ffIsDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}
function ffIsEmpty(value) {
  if (value === '' || value === false || value === null || value === undefined) return true;
  if (Object.prototype.toString.call(value) === '[object Array]') return value.length === 0;
  return false;
}
function ffCheck(field, value) {
  if (ffIsEmpty(value)) {
    if (!field.required) return '';
    if (field.type === 'radio' || field.type === 'select') return 'Please select an option.';
    if (field.type === 'checkbox') return field.multiple ? 'Please select at least one option.' : 'Please check this box to continue.';
    return 'This field is required.';
  }
  if (field.type === 'email') {
    return ffIsEmail(value) ? '' : 'Enter a valid email address.';
  }
  if (field.type === 'url') {
    return ffIsUrl(value) ? '' : 'Enter a valid URL, including https://.';
  }
  if (field.type === 'date') {
    if (!ffIsDate(value)) return 'Enter a valid date.';
    if (field.min !== null && value < field.min) return 'Date must be on or after ' + field.min + '.';
    if (field.max !== null && value > field.max) return 'Date must be on or before ' + field.max + '.';
    return '';
  }
  if (field.type === 'number') {
    var number = Number(value);
    if (!isFinite(number)) return 'Enter a valid number.';
    if (field.min !== null && number < field.min) return 'Must be at least ' + field.min + '.';
    if (field.max !== null && number > field.max) return 'Must be at most ' + field.max + '.';
    return '';
  }
  if (typeof value === 'string') {
    if (field.minLength !== null && value.length < field.minLength) return 'Must be at least ' + field.minLength + ' characters.';
    if (field.maxLength !== null && value.length > field.maxLength) return 'Must be at most ' + field.maxLength + ' characters.';
    if (field.pattern) {
      try {
        if (!new RegExp(field.pattern).test(value)) return 'This value does not match the expected format.';
      } catch (error) {
        return '';
      }
    }
  }
  return '';
}
function ffBody(fields, data) {
  var lines = [];
  for (var i = 0; i < fields.length; i++) {
    var field = fields[i];
    var value = data[field.name];
    if (ffIsEmpty(value)) continue;
    lines.push(field.label + ': ' + (Object.prototype.toString.call(value) === '[object Array]' ? value.join(', ') : value));
  }
  return lines.join('\n');
}
`.trim();

const CLIENT_WIRING = String.raw`
var form = document.getElementById('ff-form');
var status = document.getElementById('ff-status');
if (form) {
  var controls = function (name) {
    return form.querySelectorAll('[name="' + name + '"]');
  };

  var readValue = function (field) {
    var elements = controls(field.name);
    var i;
    if (field.type === 'checkbox' && field.multiple) {
      var values = [];
      for (i = 0; i < elements.length; i++) {
        if (elements[i].checked) values.push(elements[i].value);
      }
      return values;
    }
    if (field.type === 'radio') {
      for (i = 0; i < elements.length; i++) {
        if (elements[i].checked) return elements[i].value;
      }
      return '';
    }
    if (elements.length === 0) return '';
    if (field.type === 'checkbox') return elements[0].checked;
    return elements[0].value;
  };

  var markInvalid = function (field, invalid) {
    var targets;
    if (field.type === 'radio' || (field.type === 'checkbox' && field.multiple)) {
      targets = [document.getElementById('ff-' + field.name)];
    } else {
      targets = controls(field.name);
    }
    for (var i = 0; i < targets.length; i++) {
      var element = targets[i];
      if (!element) continue;
      if (invalid) element.setAttribute('aria-invalid', 'true');
      else element.removeAttribute('aria-invalid');
    }
  };

  var showError = function (field, message) {
    var element = document.getElementById('ff-' + field.name + '-error');
    if (element) {
      element.textContent = message;
      element.hidden = message === '';
    }
    markInvalid(field, message !== '');
    return message !== '';
  };

  var firstControl = function (field) {
    var elements = controls(field.name);
    if (elements.length > 0) return elements[0];
    return document.getElementById('ff-' + field.name);
  };

  var submitMailto = function (data) {
    window.location.href = ffMailto(SUBMIT.to, TITLE, ffBody(FIELDS, data));
    status.textContent = 'Opening your email app with the answers.';
  };

  var submitEndpoint = function (data) {
    status.textContent = 'Submitting...';
    fetch(SUBMIT.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ form: TITLE, submittedAt: new Date().toISOString(), fields: data })
    }).then(function (response) {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      status.textContent = 'Submitted. Thank you.';
      form.reset();
    }).catch(function (error) {
      status.textContent = 'Submission failed (' + error.message + '). Please try again.';
    });
  };

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var data = {};
    var firstInvalid = null;
    for (var i = 0; i < FIELDS.length; i++) {
      var field = FIELDS[i];
      var value = readValue(field);
      data[field.name] = value;
      if (showError(field, ffCheck(field, value)) && !firstInvalid) firstInvalid = field;
    }
    if (firstInvalid) {
      var element = firstControl(firstInvalid);
      if (element && element.focus) element.focus();
      return;
    }
    if (SUBMIT.mode === 'mailto') submitMailto(data);
    else submitEndpoint(data);
  });

  var clearOnEdit = function (event) {
    var target = event.target;
    if (!target || !target.name) return;
    for (var i = 0; i < FIELDS.length; i++) {
      if (FIELDS[i].name === target.name) {
        showError(FIELDS[i], '');
        return;
      }
    }
  };
  form.addEventListener('input', clearOnEdit);
  form.addEventListener('change', clearOnEdit);
}
`.trim();

function indent(code: string, spaces: number): string {
  const pad = ' '.repeat(spaces);
  return code
    .split('\n')
    .map((line) => (line === '' ? line : pad + line))
    .join('\n');
}

export function clientScript(schema: FormSchema): string {
  const meta = schema.fields.map(fieldMeta);
  const submit =
    schema.submit.mode === 'mailto'
      ? { mode: 'mailto', to: schema.submit.to }
      : { mode: 'endpoint', url: schema.submit.url };
  return [
    '(function () {',
    "  'use strict';",
    `  var TITLE = ${jsonForScript(schema.title)};`,
    `  var FIELDS = ${jsonForScript(meta)};`,
    `  var SUBMIT = ${jsonForScript(submit)};`,
    '',
    indent(CLIENT_HELPERS, 2),
    '',
    indent(CLIENT_WIRING, 2),
    '})();',
  ].join('\n');
}
