/**
 * Submission analytics for the JSONL file written by `serve --save`.
 *
 * Each line is `{ receivedAt, path, body }` where body is whatever the form
 * posted. The generated forms post `{ form, submittedAt, fields }`, but the
 * server accepts any JSON object, so plain bodies are treated as fields too.
 */

export interface ValueCount {
  value: string;
  count: number;
}

export interface FieldSummary {
  name: string;
  filled: number;
  unique: number;
  values: ValueCount[];
}

export interface FormSummary {
  path: string;
  count: number;
  first: string | null;
  last: string | null;
  fields: FieldSummary[];
}

export interface SubmissionsReport {
  total: number;
  skipped: number;
  forms: FormSummary[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A value that carries no answer: empty string, null, false, an empty array. */
function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined || value === false || value === '') return true;
  return Array.isArray(value) && value.length === 0;
}

function display(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function addValue(counts: Map<string, number>, value: unknown): void {
  // A multi-select answer counts each chosen option separately.
  for (const item of Array.isArray(value) ? value : [value]) {
    const text = display(item);
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }
}

interface FormAccumulator {
  path: string;
  count: number;
  first: string | null;
  last: string | null;
  fields: Map<string, { filled: number; values: Map<string, number> }>;
}

function stamp(value: unknown): string | null {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null;
}

/** Parses the saved JSONL text. Unreadable lines are counted, never fatal. */
export function buildReport(text: string): SubmissionsReport {
  const forms = new Map<string, FormAccumulator>();
  let total = 0;
  let skipped = 0;

  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    let record: unknown;
    try {
      record = JSON.parse(line);
    } catch {
      skipped++;
      continue;
    }
    if (!isRecord(record)) {
      skipped++;
      continue;
    }

    const body = isRecord(record.body) ? record.body : record;
    const fields = isRecord(body.fields) ? body.fields : body;
    const path = typeof record.path === 'string' && record.path !== '' ? record.path : '(unknown)';
    const received = stamp(record.receivedAt) ?? stamp(body.submittedAt);

    let form = forms.get(path);
    if (form === undefined) {
      form = { path, count: 0, first: null, last: null, fields: new Map() };
      forms.set(path, form);
    }
    form.count++;
    total++;
    if (received !== null) {
      if (form.first === null || received < form.first) form.first = received;
      if (form.last === null || received > form.last) form.last = received;
    }

    for (const [name, value] of Object.entries(fields)) {
      if (name === 'form' || name === 'submittedAt') continue;
      let field = form.fields.get(name);
      if (field === undefined) {
        field = { filled: 0, values: new Map() };
        form.fields.set(name, field);
      }
      if (isEmpty(value)) continue;
      field.filled++;
      addValue(field.values, value);
    }
  }

  const summaries: FormSummary[] = [...forms.values()]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((form) => ({
      path: form.path,
      count: form.count,
      first: form.first,
      last: form.last,
      fields: [...form.fields.entries()]
        .map(([name, field]) => ({
          name,
          filled: field.filled,
          unique: field.values.size,
          values: [...field.values.entries()]
            .map(([value, count]) => ({ value, count }))
            .sort((a, b) => b.count - a.count || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0)),
        }))
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
    }));

  return { total, skipped, forms: summaries };
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** Human-readable report. Top values are capped; --json keeps every value. */
export function renderTextReport(report: SubmissionsReport, topValues = 5): string {
  if (report.total === 0) {
    const skipped = report.skipped > 0 ? ` (${plural(report.skipped, 'unreadable line')} skipped)` : '';
    return `no submissions found${skipped}\n`;
  }
  const lines: string[] = [];
  const range =
    report.forms.length > 0 && report.forms.some((form) => form.first !== null)
      ? ` (${report.forms.map((form) => form.first).filter(Boolean).sort()[0]} to ${
          report.forms.map((form) => form.last).filter(Boolean).sort().at(-1)
        })`
      : '';
  lines.push(`submissions: ${report.total} across ${plural(report.forms.length, 'form')}${range}`);
  if (report.skipped > 0) lines.push(`skipped: ${plural(report.skipped, 'unreadable line')}`);

  for (const form of report.forms) {
    lines.push('');
    lines.push(`${form.path}  ${plural(form.count, 'submission')}`);
    if (form.fields.length === 0) {
      lines.push('  (no fields)');
      continue;
    }
    const nameWidth = Math.max(...form.fields.map((field) => field.name.length));
    for (const field of form.fields) {
      lines.push(`  ${field.name.padEnd(nameWidth)}  ${field.filled} filled  ${field.unique} unique`);
      for (const entry of field.values.slice(0, topValues)) {
        lines.push(`    ${entry.value}  (${entry.count})`);
      }
      if (field.values.length > topValues) {
        lines.push(`    ... ${field.values.length - topValues} more (use --json for all)`);
      }
    }
  }
  return `${lines.join('\n')}\n`;
}
