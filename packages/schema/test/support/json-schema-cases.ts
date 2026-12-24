import { ok } from 'node:assert/strict';

export type Family = 'zod' | 'zod-mini' | 'valibot';
export type Target = 'draft-2020-12' | 'draft-07';

export interface Sample {
  readonly value: unknown;
  readonly accepted: boolean;
}

export interface ExpectedDocument {
  readonly 'draft-2020-12': unknown;
  readonly 'draft-07'?: unknown;
}

export type ExpectedStrict =
  | { readonly kind: 'same' }
  | { readonly kind: 'throws'; readonly message: string }
  | { readonly kind: 'build-error'; readonly message: string };

export interface CaseSpec {
  readonly id: string;
  readonly title: string;
  readonly source: string;
  readonly families: readonly Family[];
  readonly samples: readonly Sample[];
  readonly sampleAcceptance?: Readonly<Partial<Record<Family, readonly boolean[]>>>;
  readonly documentAcceptance?: Readonly<Partial<Record<Family, readonly boolean[]>>>;
  readonly expected: Readonly<Record<Family, ExpectedDocument>>;
  readonly strict: Readonly<Record<Family, ExpectedStrict>>;
}

export interface ReportRow {
  readonly family: Family;
  readonly id: string;
  readonly target: Target;
  readonly built: boolean;
  readonly document?: unknown;
  readonly strict: ExpectedStrict;
  readonly samples: readonly {
    readonly value: unknown;
    readonly valid: boolean;
    readonly matches: boolean;
  }[];
  readonly compileErrors?: readonly string[];
}

export interface SharedRow {
  readonly family: Family;
  readonly works: boolean;
  readonly document?: unknown;
}

export interface Report {
  readonly rows: readonly ReportRow[];
  readonly shared: readonly SharedRow[];
  readonly bareErrors: readonly { readonly name: string; readonly message: string }[];
}

const TEXT = { type: 'string', minLength: 2, maxLength: 3 };
const OBJECT = {
  type: 'object',
  properties: { name: { type: 'string' }, nick: { type: 'string' } },
  required: ['name'],
};
const CASES: readonly CaseSpec[] = [
  {
    id: 'JS01',
    title: 'text length',
    source: 'D-33',
    families: ['zod', 'zod-mini', 'valibot'],
    samples: [
      { value: 'ab', accepted: true },
      { value: 'abc', accepted: true },
      { value: 'a', accepted: false },
      { value: 'abcd', accepted: false },
    ],
    expected: {
      zod: { 'draft-2020-12': TEXT },
      'zod-mini': { 'draft-2020-12': TEXT },
      valibot: { 'draft-2020-12': TEXT },
    },
    strict: { zod: { kind: 'same' }, 'zod-mini': { kind: 'same' }, valibot: { kind: 'same' } },
  },
  {
    id: 'JS02',
    title: 'string length counts code points or UTF-16 units',
    source: 'B-Schema-schema06-13',
    families: ['zod', 'zod-mini', 'valibot'],
    sampleAcceptance: { valibot: [true, false, false, false] },
    documentAcceptance: { valibot: [false, true, true, false] },
    samples: [
      { value: '😀', accepted: false },
      { value: '😀😀', accepted: true },
      { value: '😀😀😀', accepted: true },
      { value: '😀😀😀😀', accepted: false },
    ],
    expected: {
      zod: { 'draft-2020-12': TEXT },
      'zod-mini': { 'draft-2020-12': TEXT },
      valibot: { 'draft-2020-12': TEXT },
    },
    strict: { zod: { kind: 'same' }, 'zod-mini': { kind: 'same' }, valibot: { kind: 'same' } },
  },
  {
    id: 'JS03',
    title: 'object required and optional properties',
    source: 'D-33',
    families: ['zod', 'zod-mini', 'valibot'],
    samples: [
      { value: { name: 'Ada' }, accepted: true },
      { value: { name: 'Ada', nick: 'A' }, accepted: true },
      { value: {}, accepted: false },
      { value: { name: 1 }, accepted: false },
      { value: null, accepted: false },
      { value: { name: 'Ada', extra: 1 }, accepted: true },
    ],
    expected: {
      zod: { 'draft-2020-12': OBJECT },
      'zod-mini': { 'draft-2020-12': OBJECT },
      valibot: { 'draft-2020-12': OBJECT },
    },
    strict: { zod: { kind: 'same' }, 'zod-mini': { kind: 'same' }, valibot: { kind: 'same' } },
  },
  {
    id: 'JS04',
    title: 'integer range',
    source: 'D-33',
    families: ['zod', 'zod-mini', 'valibot'],
    samples: [
      { value: 1, accepted: true },
      { value: 9, accepted: true },
      { value: 0, accepted: false },
      { value: 10, accepted: false },
      { value: 1.5, accepted: false },
    ],
    expected: {
      zod: { 'draft-2020-12': { type: 'integer', minimum: 1, maximum: 9 } },
      'zod-mini': { 'draft-2020-12': { type: 'integer', minimum: 1, maximum: 9 } },
      valibot: { 'draft-2020-12': { type: 'integer', minimum: 1, maximum: 9 } },
    },
    strict: { zod: { kind: 'same' }, 'zod-mini': { kind: 'same' }, valibot: { kind: 'same' } },
  },
  {
    id: 'JS05',
    title: 'array item count',
    source: 'D-33',
    families: ['zod', 'zod-mini', 'valibot'],
    samples: [
      { value: ['ab'], accepted: true },
      { value: ['ab', 'cd'], accepted: true },
      { value: [], accepted: false },
      { value: ['a'], accepted: false },
      { value: ['ab', 'cd', 'ef'], accepted: false },
    ],
    expected: {
      zod: { 'draft-2020-12': { type: 'array', items: TEXT, minItems: 1, maxItems: 2 } },
      'zod-mini': { 'draft-2020-12': { type: 'array', items: TEXT, minItems: 1, maxItems: 2 } },
      valibot: { 'draft-2020-12': { type: 'array', items: TEXT, minItems: 1, maxItems: 2 } },
    },
    strict: { zod: { kind: 'same' }, 'zod-mini': { kind: 'same' }, valibot: { kind: 'same' } },
  },
  {
    id: 'JS06',
    title: 'literal choices',
    source: 'D-33',
    families: ['zod', 'zod-mini', 'valibot'],
    samples: [
      { value: 'a', accepted: true },
      { value: 'b', accepted: true },
      { value: 'c', accepted: false },
    ],
    expected: {
      zod: { 'draft-2020-12': { type: 'string', enum: ['a', 'b'] } },
      'zod-mini': { 'draft-2020-12': { type: 'string', enum: ['a', 'b'] } },
      valibot: { 'draft-2020-12': { type: 'string', enum: ['a', 'b'] } },
    },
    strict: { zod: { kind: 'same' }, 'zod-mini': { kind: 'same' }, valibot: { kind: 'same' } },
  },
  {
    id: 'JS07',
    title: 'nullable text',
    source: 'D-33',
    families: ['zod', 'zod-mini', 'valibot'],
    samples: [
      { value: 'ab', accepted: true },
      { value: null, accepted: true },
      { value: 1, accepted: false },
    ],
    expected: {
      zod: { 'draft-2020-12': { type: ['string', 'null'] } },
      'zod-mini': { 'draft-2020-12': { type: ['string', 'null'] } },
      valibot: { 'draft-2020-12': { anyOf: [{ type: 'string' }, { type: 'null' }] } },
    },
    strict: { zod: { kind: 'same' }, 'zod-mini': { kind: 'same' }, valibot: { kind: 'same' } },
  },
  {
    id: 'JS08',
    title: 'transform input side',
    source: 'D-33',
    families: ['zod', 'zod-mini', 'valibot'],
    samples: [
      { value: '12', accepted: true },
      { value: 12, accepted: false },
    ],
    expected: {
      zod: { 'draft-2020-12': { type: 'string' } },
      'zod-mini': { 'draft-2020-12': {} },
      valibot: { 'draft-2020-12': { type: 'string' } },
    },
    strict: {
      zod: { kind: 'same' },
      'zod-mini': {
        kind: 'build-error',
        message: 'Transforms cannot be represented in JSON Schema',
      },
      valibot: { kind: 'same' },
    },
  },
  {
    id: 'JS09',
    title: 'ISO timestamp codec',
    source: 'D-33',
    families: ['zod', 'zod-mini', 'valibot'],
    documentAcceptance: { valibot: [true, true] },
    samples: [
      { value: '2024-01-02T03:04:05Z', accepted: true },
      { value: 'nope', accepted: false },
    ],
    expected: {
      zod: { 'draft-2020-12': { type: 'string', format: 'date-time' } },
      'zod-mini': { 'draft-2020-12': {} },
      valibot: { 'draft-2020-12': { type: 'string', format: 'date-time' } },
    },
    strict: {
      zod: { kind: 'same' },
      'zod-mini': { kind: 'build-error', message: 'Date cannot be represented in JSON Schema' },
      valibot: { kind: 'same' },
    },
  },
  {
    id: 'JS10',
    title: 'custom check',
    source: 'D-33',
    families: ['zod', 'zod-mini', 'valibot'],
    documentAcceptance: { zod: [true, true], 'zod-mini': [true, true], valibot: [true, true] },
    samples: [
      { value: 'ab', accepted: true },
      { value: 'a', accepted: false },
    ],
    expected: {
      zod: { 'draft-2020-12': { type: 'string' } },
      'zod-mini': { 'draft-2020-12': { type: 'string' } },
      valibot: { 'draft-2020-12': {} },
    },
    strict: {
      zod: { kind: 'same' },
      'zod-mini': { kind: 'same' },
      valibot: {
        kind: 'throws',
        message: 'The "check" action cannot be converted to JSON Schema.',
      },
    },
  },
  {
    id: 'JS11',
    title: 'date schema',
    source: 'D-33',
    families: ['zod', 'zod-mini', 'valibot'],
    samples: [],
    expected: {
      zod: { 'draft-2020-12': {} },
      'zod-mini': { 'draft-2020-12': {} },
      valibot: { 'draft-2020-12': {} },
    },
    strict: {
      zod: { kind: 'throws', message: 'Date cannot be represented in JSON Schema' },
      'zod-mini': { kind: 'build-error', message: 'Date cannot be represented in JSON Schema' },
      valibot: { kind: 'throws', message: 'The "date" schema cannot be converted to JSON Schema.' },
    },
  },
  {
    id: 'JS12',
    title: 'tuple arity',
    source: 'D-33',
    families: ['zod', 'zod-mini', 'valibot'],
    sampleAcceptance: { valibot: [true, true] },
    samples: [
      { value: ['ab', 1], accepted: true },
      { value: ['ab', 1, 2], accepted: false },
    ],
    expected: {
      zod: {
        'draft-2020-12': {
          type: 'array',
          prefixItems: [TEXT, { type: 'number' }],
          items: false,
          minItems: 2,
          maxItems: 2,
        },
        'draft-07': {
          type: 'array',
          items: [TEXT, { type: 'number' }],
          additionalItems: false,
          minItems: 2,
          maxItems: 2,
        },
      },
      'zod-mini': {
        'draft-2020-12': {
          type: 'array',
          prefixItems: [TEXT, { type: 'number' }],
          items: false,
          minItems: 2,
          maxItems: 2,
        },
        'draft-07': {
          type: 'array',
          items: [TEXT, { type: 'number' }],
          additionalItems: false,
          minItems: 2,
          maxItems: 2,
        },
      },
      valibot: {
        'draft-2020-12': { type: 'array', prefixItems: [TEXT, { type: 'number' }], minItems: 2 },
        'draft-07': { type: 'array', items: [TEXT, { type: 'number' }], minItems: 2 },
      },
    },
    strict: { zod: { kind: 'same' }, 'zod-mini': { kind: 'same' }, valibot: { kind: 'same' } },
  },
  {
    id: 'JS13',
    title: 'number record key',
    source: 'Q-B-schema06-03',
    families: ['valibot'],
    documentAcceptance: { valibot: [true] },
    samples: [{ value: { '1': 'a' }, accepted: false }],
    expected: {
      zod: { 'draft-2020-12': {} },
      'zod-mini': { 'draft-2020-12': {} },
      valibot: { 'draft-2020-12': {} },
    },
    strict: {
      zod: { kind: 'same' },
      'zod-mini': { kind: 'same' },
      valibot: {
        kind: 'throws',
        message:
          'The "record" schema with the "number" schema for the key cannot be converted to JSON Schema.',
      },
    },
  },
  {
    id: 'JS14',
    title: 'empty union and picklist documents',
    source: 'Q-B-schema06-03',
    families: ['valibot'],
    samples: [],
    expected: {
      zod: { 'draft-2020-12': [] },
      'zod-mini': { 'draft-2020-12': [] },
      valibot: { 'draft-2020-12': [{ anyOf: [] }, { enum: [], type: 'string' }] },
    },
    strict: { zod: { kind: 'same' }, 'zod-mini': { kind: 'same' }, valibot: { kind: 'same' } },
  },
  {
    id: 'JS15',
    title: 'parsed JSON describes incoming text',
    source: 'Q-B-schema06-03',
    families: ['valibot'],
    samples: [
      { value: '{"a":1}', accepted: true },
      { value: { a: 1 }, accepted: false },
    ],
    expected: {
      zod: { 'draft-2020-12': {} },
      'zod-mini': { 'draft-2020-12': {} },
      valibot: { 'draft-2020-12': { type: 'string' } },
    },
    strict: { zod: { kind: 'same' }, 'zod-mini': { kind: 'same' }, valibot: { kind: 'same' } },
  },
  {
    id: 'JS16',
    title: 'case insensitive pattern',
    source: 'Q-B-schema06-03',
    families: ['valibot'],
    documentAcceptance: { valibot: [true, true] },
    samples: [
      { value: 'aaa', accepted: true },
      { value: 'bbb', accepted: false },
    ],
    expected: {
      zod: { 'draft-2020-12': {} },
      'zod-mini': { 'draft-2020-12': {} },
      valibot: { 'draft-2020-12': {} },
    },
    strict: {
      zod: { kind: 'same' },
      'zod-mini': { kind: 'same' },
      valibot: { kind: 'throws', message: 'RegExp flags are not supported by JSON Schema.' },
    },
  },
];

export const JSON_SCHEMA_CASES = CASES;
export const STRICTER_DOCUMENTS: readonly {
  readonly family: Family;
  readonly id: string;
  readonly value: unknown;
}[] = [{ family: 'valibot', id: 'JS02', value: '😀' }];
export const JSON_SCHEMA_FAMILIES: readonly Family[] = ['zod', 'zod-mini', 'valibot'];
export const JSON_SCHEMA_TARGETS: readonly Target[] = ['draft-2020-12', 'draft-07'];
export const TO_JSON_SCHEMA_VERSION = '1.8.0';
export const AJV_VERSION = '8.20.0';

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFamily(value: unknown): value is Family {
  return value === 'zod' || value === 'zod-mini' || value === 'valibot';
}

function isTarget(value: unknown): value is Target {
  return value === 'draft-2020-12' || value === 'draft-07';
}

function isStrict(value: unknown): value is ExpectedStrict {
  return (
    isRecord(value) &&
    (value['kind'] === 'same' ||
      ((value['kind'] === 'throws' || value['kind'] === 'build-error') &&
        typeof value['message'] === 'string'))
  );
}

function isSample(
  value: unknown,
): value is Sample & { readonly valid: boolean; readonly matches: boolean } {
  return (
    isRecord(value) && typeof value['valid'] === 'boolean' && typeof value['matches'] === 'boolean'
  );
}

function isShared(value: unknown): value is SharedRow {
  return isRecord(value) && isFamily(value['family']) && typeof value['works'] === 'boolean';
}

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function isOptionalStringArray(value: unknown): boolean {
  return value === undefined || isStringArray(value);
}

function isRow(value: unknown): value is ReportRow {
  if (
    !isRecord(value) ||
    !isFamily(value['family']) ||
    typeof value['id'] !== 'string' ||
    !isTarget(value['target']) ||
    typeof value['built'] !== 'boolean' ||
    !isStrict(value['strict'])
  )
    return false;
  const samples = value['samples'];
  return (
    Array.isArray(samples) &&
    samples.every(isSample) &&
    isOptionalStringArray(value['compileErrors'])
  );
}

function isBareError(value: unknown): value is { readonly name: string; readonly message: string } {
  return (
    isRecord(value) && typeof value['name'] === 'string' && typeof value['message'] === 'string'
  );
}

function isReport(value: unknown): value is Report {
  return (
    isRecord(value) &&
    Array.isArray(value['rows']) &&
    value['rows'].every(isRow) &&
    Array.isArray(value['shared']) &&
    value['shared'].every(isShared) &&
    Array.isArray(value['bareErrors']) &&
    value['bareErrors'].every(isBareError)
  );
}

export function readReport(text: string): Report {
  const parsed: unknown = JSON.parse(text);
  ok(isReport(parsed), `not a JSON Schema report: ${text}`);
  return parsed;
}
