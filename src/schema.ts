export const FIELD_TYPES = [
  'text',
  'email',
  'textarea',
  'select',
  'radio',
  'checkbox',
  'number',
  'date',
  'url',
] as const;

export type FieldType = (typeof FIELD_TYPES)[number];

export interface Field {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: string[];
  min?: number | string;
  max?: number | string;
  pattern?: string;
  help?: string;
}

export interface SubmitConfig {
  mode: 'mailto' | 'endpoint';
  to?: string;
  url?: string;
}

export interface FormSchema {
  title: string;
  description?: string;
  fields: Field[];
  submit: SubmitConfig;
}

export interface Issue {
  path: string;
  message: string;
}

export type SchemaResult =
  | { ok: true; schema: FormSchema }
  | { ok: false; issues: Issue[] };

export const NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

const STRING_TYPES: readonly FieldType[] = ['text', 'email', 'url', 'textarea'];
const OPTION_TYPES: readonly FieldType[] = ['select', 'radio', 'checkbox'];
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const FIELD_KEYS = [
  'name',
  'label',
  'type',
  'required',
  'options',
  'min',
  'max',
  'pattern',
  'help',
] as const;
export const FORM_KEYS = ['title', 'description', 'fields', 'submit'] as const;
export const SUBMIT_KEYS = ['mode', 'to', 'url'] as const;

function unknownKey(key: string, allowed: readonly string[]): string {
  return `unknown key "${key}" (allowed: ${allowed.join(', ')})`;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function checkField(field: unknown, index: number, names: Set<string>, issues: Issue[]): void {
  const path = `fields[${index}]`;
  const add = (key: string, message: string): void => {
    issues.push({ path: key ? `${path}.${key}` : path, message });
  };

  if (!isRecord(field)) {
    add('', 'field must be an object');
    return;
  }

  for (const key of Object.keys(field)) {
    if (!(FIELD_KEYS as readonly string[]).includes(key)) add(key, unknownKey(key, FIELD_KEYS));
  }

  if (typeof field.name !== 'string' || !NAME_PATTERN.test(field.name)) {
    add('name', 'name must start with a letter and contain only letters, digits, "_" or "-" (max 64 characters)');
  } else if (names.has(field.name)) {
    add('name', `duplicate field name "${field.name}"`);
  } else {
    names.add(field.name);
  }

  if (!isNonEmptyString(field.label)) {
    add('label', 'label is required and must be a non-empty string');
  }

  let type: FieldType | null = null;
  if (typeof field.type !== 'string' || !(FIELD_TYPES as readonly string[]).includes(field.type)) {
    add('type', `unknown type ${JSON.stringify(field.type)} (expected one of: ${FIELD_TYPES.join(', ')})`);
  } else {
    type = field.type as FieldType;
  }

  if (field.required !== undefined && typeof field.required !== 'boolean') {
    add('required', 'required must be a boolean');
  }

  if (field.help !== undefined && typeof field.help !== 'string') {
    add('help', 'help must be a string');
  }

  if (field.options !== undefined) {
    if (!Array.isArray(field.options)) {
      add('options', 'options must be an array of strings');
    } else {
      const options = field.options;
      options.forEach((option, optionIndex) => {
        if (!isNonEmptyString(option)) {
          add(`options[${optionIndex}]`, 'option must be a non-empty string');
        }
      });
      const seen = new Set<string>();
      for (const option of options) {
        if (typeof option === 'string' && seen.has(option)) {
          add('options', `duplicate option "${option}"`);
        }
        if (typeof option === 'string') seen.add(option);
      }
      if (type !== null && !OPTION_TYPES.includes(type)) {
        add('options', 'options are only supported for select, radio and checkbox fields');
      } else if (type !== null && options.length === 0) {
        add('options', `${type} fields need at least one option`);
      }
    }
  } else if (type === 'select' || type === 'radio') {
    add('options', `${type} fields need an options array`);
  }

  const hasMin = field.min !== undefined;
  const hasMax = field.max !== undefined;
  if (type !== null && (hasMin || hasMax)) {
    if (type === 'number' || STRING_TYPES.includes(type)) {
      if (hasMin && (typeof field.min !== 'number' || !Number.isFinite(field.min))) {
        add('min', 'min must be a finite number for this field type');
      }
      if (hasMax && (typeof field.max !== 'number' || !Number.isFinite(field.max))) {
        add('max', 'max must be a finite number for this field type');
      }
      if (typeof field.min === 'number' && typeof field.max === 'number' && field.min > field.max) {
        add('min', 'min must be less than or equal to max');
      }
    } else if (type === 'date') {
      if (hasMin && (typeof field.min !== 'string' || !DATE_PATTERN.test(field.min))) {
        add('min', 'min must be a date string (YYYY-MM-DD) for date fields');
      }
      if (hasMax && (typeof field.max !== 'string' || !DATE_PATTERN.test(field.max))) {
        add('max', 'max must be a date string (YYYY-MM-DD) for date fields');
      }
      if (typeof field.min === 'string' && typeof field.max === 'string' && DATE_PATTERN.test(field.min) && DATE_PATTERN.test(field.max) && field.min > field.max) {
        add('min', 'min must be earlier than or equal to max');
      }
    } else {
      if (hasMin) add('min', `min is not supported for ${type} fields`);
      if (hasMax) add('max', `max is not supported for ${type} fields`);
    }
  }

  if (field.pattern !== undefined) {
    if (typeof field.pattern !== 'string') {
      add('pattern', 'pattern must be a string');
    } else {
      try {
        new RegExp(field.pattern);
      } catch (error) {
        add('pattern', `invalid regular expression: ${error instanceof Error ? error.message : String(error)}`);
      }
      if (type !== null && !STRING_TYPES.includes(type)) {
        add('pattern', 'pattern is only supported for text, email, url and textarea fields');
      }
    }
  }
}

function checkSubmit(submit: unknown, issues: Issue[]): void {
  if (!isRecord(submit)) {
    issues.push({ path: 'submit', message: 'submit is required and must be an object' });
    return;
  }
  const add = (key: string, message: string): void => {
    issues.push({ path: `submit.${key}`, message });
  };
  for (const key of Object.keys(submit)) {
    if (!(SUBMIT_KEYS as readonly string[]).includes(key)) add(key, unknownKey(key, SUBMIT_KEYS));
  }
  if (submit.mode !== 'mailto' && submit.mode !== 'endpoint') {
    add('mode', 'mode must be "mailto" or "endpoint"');
    return;
  }
  if (submit.mode === 'mailto') {
    if (!isNonEmptyString(submit.to)) {
      add('to', 'mailto submissions need a "to" email address');
    } else if (!EMAIL_PATTERN.test(submit.to)) {
      add('to', 'to must be an email address');
    }
  } else {
    if (!isNonEmptyString(submit.url)) {
      add('url', 'endpoint submissions need a "url"');
    } else {
      let url: URL | null = null;
      try {
        url = new URL(submit.url);
      } catch {
        url = null;
      }
      if (url === null) {
        add('url', 'url must be a valid absolute URL');
      } else if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        add('url', 'url must use http or https');
      }
    }
  }
}

export function checkSchema(raw: unknown): Issue[] {
  const issues: Issue[] = [];
  if (!isRecord(raw)) {
    return [{ path: '', message: 'schema must be a JSON object' }];
  }

  for (const key of Object.keys(raw)) {
    if (!(FORM_KEYS as readonly string[]).includes(key)) {
      issues.push({ path: key, message: unknownKey(key, FORM_KEYS) });
    }
  }

  if (!isNonEmptyString(raw.title)) {
    issues.push({ path: 'title', message: 'title is required and must be a non-empty string' });
  }
  if (raw.description !== undefined && typeof raw.description !== 'string') {
    issues.push({ path: 'description', message: 'description must be a string' });
  }

  if (!Array.isArray(raw.fields)) {
    issues.push({ path: 'fields', message: 'fields must be an array' });
  } else if (raw.fields.length === 0) {
    issues.push({ path: 'fields', message: 'fields must contain at least one field' });
  } else {
    const names = new Set<string>();
    raw.fields.forEach((field, index) => checkField(field, index, names, issues));
  }

  checkSubmit(raw.submit, issues);
  return issues;
}

export function validateSchema(raw: unknown): SchemaResult {
  const issues = checkSchema(raw);
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, schema: raw as FormSchema };
}
