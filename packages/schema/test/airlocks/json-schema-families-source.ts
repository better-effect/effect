export const JSON_SCHEMA_FIXTURE_SOURCE = `import { Ajv } from 'ajv';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { toStandardJsonSchema } from '@valibot/to-json-schema';
import { z as zod } from 'zod';
import { toJSONSchema, z as mini } from 'zod/mini';
import {
  array,
  check,
  date,
  integer,
  isoTimestamp,
  maxLength,
  maxValue,
  minLength,
  minValue,
  nullable,
  number,
  object,
  optional,
  parseJson,
  picklist,
  pipe,
  record,
  regex,
  safeParse,
  string,
  tuple,
  union,
  transform,
} from 'valibot';
import { run } from '@better-effect/core';
import { decode, jsonSchema } from '../../src/index.ts';

const cases = [
  { id: 'JS01', samples: ['ab', 'abc', 'a', 'abcd'] },
  { id: 'JS02', samples: ['😀', '😀😀', '😀😀😀', '😀😀😀😀'] },
  { id: 'JS03', samples: [{ name: 'Ada' }, { name: 'Ada', nick: 'A' }, {}, { name: 1 }, null, { name: 'Ada', extra: 1 }] },
  { id: 'JS04', samples: [1, 9, 0, 10, 1.5] },
  { id: 'JS05', samples: [['ab'], ['ab', 'cd'], [], ['a'], ['ab', 'cd', 'ef']] },
  { id: 'JS06', samples: ['a', 'b', 'c'] },
  { id: 'JS07', samples: ['ab', null, 1] },
  { id: 'JS08', samples: ['12', 12] },
  { id: 'JS09', samples: ['2024-01-02T03:04:05Z', 'nope'] },
  { id: 'JS10', samples: ['ab', 'a'] },
  { id: 'JS11', samples: [] },
  { id: 'JS12', samples: [['ab', 1], ['ab', 1, 2]] },
  { id: 'JS13', samples: [{ '1': 'a' }] },
  { id: 'JS14', samples: [] },
  { id: 'JS15', samples: ['{"a":1}', { a: 1 }] },
  { id: 'JS16', samples: ['aaa', 'bbb'] },
] as const;

const DATE_CODEC = {
  decode: (text: string) => new Date(text),
  encode: (date: Date) => date.toISOString(),
};

function caseFor(family: 'zod' | 'zod-mini' | 'valibot', id: string) {
  if (family === 'zod') {
    let schema;
    switch (id) {
      case 'JS01': case 'JS02': schema = zod.string().min(2).max(3); break;
      case 'JS03': schema = zod.object({ name: zod.string(), nick: zod.string().optional() }); break;
      case 'JS04': schema = zod.number().int().min(1).max(9); break;
      case 'JS05': schema = zod.array(zod.string().min(2).max(3)).min(1).max(2); break;
      case 'JS06': schema = zod.enum(['a', 'b']); break;
      case 'JS07': schema = zod.string().nullable(); break;
      case 'JS08': schema = zod.string().transform(Number); break;
      case 'JS09': schema = zod.codec(zod.iso.datetime(), zod.date(), DATE_CODEC); break;
      case 'JS10': schema = zod.string().refine((value) => value.length >= 2); break;
      case 'JS11': schema = zod.date(); break;
      case 'JS12': schema = zod.tuple([zod.string().min(2).max(3), zod.number()]); break;
      default: schema = zod.string();
    }
    return { standard: schema, accepts: (value: unknown) => schema.safeParse(value).success };
  }
  if (family === 'zod-mini') {
    let schema;
    switch (id) {
      case 'JS01': case 'JS02': schema = mini.string().check(mini.minLength(2), mini.maxLength(3)); break;
      case 'JS03': schema = mini.object({ name: mini.string(), nick: mini.optional(mini.string()) }); break;
      case 'JS04': schema = mini.number().check(mini.int(), mini.minimum(1), mini.maximum(9)); break;
      case 'JS05': schema = mini.array(mini.string().check(mini.minLength(2), mini.maxLength(3))).check(mini.minLength(1), mini.maxLength(2)); break;
      case 'JS06': schema = mini.enum(['a', 'b']); break;
      case 'JS07': schema = mini.nullable(mini.string()); break;
      case 'JS08': schema = mini.pipe(mini.string(), mini.transform(Number)); break;
      case 'JS09': schema = mini.codec(mini.iso.datetime(), mini.date(), DATE_CODEC); break;
      case 'JS10': schema = mini.string().check(mini.refine((value) => value.length >= 2)); break;
      case 'JS11': schema = mini.date(); break;
      case 'JS12': schema = mini.tuple([mini.string().check(mini.minLength(2), mini.maxLength(3)), mini.number()]); break;
      default: schema = mini.string();
    }
    return { standard: toJSONSchema(schema), accepts: (value: unknown) => schema.safeParse(value).success };
  }
  let schema;
  switch (id) {
    case 'JS01': case 'JS02': schema = pipe(string(), minLength(2), maxLength(3)); break;
    case 'JS03': schema = object({ name: string(), nick: optional(string()) }); break;
    case 'JS04': schema = pipe(number(), integer(), minValue(1), maxValue(9)); break;
    case 'JS05': schema = pipe(array(pipe(string(), minLength(2), maxLength(3))), minLength(1), maxLength(2)); break;
    case 'JS06': schema = picklist(['a', 'b']); break;
    case 'JS07': schema = nullable(string()); break;
    case 'JS08': schema = pipe(string(), transform(Number)); break;
    case 'JS09': schema = pipe(string(), isoTimestamp(), transform((text) => new Date(text))); break;
    case 'JS10': schema = pipe(string(), check((value) => value.length >= 2)); break;
    case 'JS11': schema = date(); break;
    case 'JS12': schema = tuple([pipe(string(), minLength(2), maxLength(3)), number()]); break;
    // @ts-expect-error -- the key type of record is text; the case asks the converter about a number key
    case 'JS13': schema = record(number(), string()); break;
    case 'JS14': schema = union([] as const); break;
    case 'JS15': schema = pipe(string(), parseJson(), object({ a: number() })); break;
    default: schema = pipe(string(), regex(/^a+$/i));
  }
  return { standard: toStandardJsonSchema(schema), accepts: (value: unknown) => safeParse(schema, value).success };
}

const rows: unknown[] = [];
for (const family of ['zod', 'zod-mini', 'valibot'] as const) {
  for (const entry of cases) {
    if (family !== 'valibot' && Number(entry.id.slice(2)) >= 13) continue;
    if (entry.id === 'JS14' && family === 'valibot') {
      for (const target of ['draft-2020-12', 'draft-07'] as const) {
        const documents: unknown[] = [];
        const compileErrors: string[] = [];
        let strict: { kind: string; message?: string } = { kind: 'same' };
        for (const schema of [union([] as const), picklist([] as const)]) {
          const wrapped = toStandardJsonSchema(schema);
          try {
            const document = jsonSchema(wrapped, { target });
            documents.push(document);
            const strictDocument = jsonSchema(wrapped, { target, strict: true });
            if (JSON.stringify(strictDocument) !== JSON.stringify(document)) strict = { kind: 'throws', message: 'the strict document differs' };
            const ajv = target === 'draft-2020-12' ? new Ajv2020({ strict: false, validateFormats: false }) : new Ajv({ strict: false, validateFormats: false });
            try { ajv.compile(document); } catch (error) { compileErrors.push(error instanceof Error ? error.message : String(error)); }
          } catch (error) {
            strict = { kind: 'throws', message: error instanceof Error ? error.message : String(error) };
          }
        }
        rows.push({ family, id: entry.id, target, built: documents.length === 2, document: documents, strict, samples: [], compileErrors });
      }
      continue;
    }
    let built: ReturnType<typeof caseFor> | undefined;
    let buildError: string | undefined;
    try { built = caseFor(family, entry.id); } catch (error) { buildError = error instanceof Error ? error.message : String(error); }
    for (const target of ['draft-2020-12', 'draft-07'] as const) {
      let document: ReturnType<typeof jsonSchema> | undefined;
      let strict: { kind: string; message?: string } = { kind: 'same' };
      let compileError: string | undefined;
      if (built !== undefined) {
        try { document = jsonSchema(built.standard, { target }); } catch (error) { buildError = error instanceof Error ? error.message : String(error); }
        try { jsonSchema(built.standard, { target, strict: true }); } catch (error) { strict = { kind: 'throws', message: error instanceof Error ? error.message : String(error) }; }
      }
      const ajv = target === 'draft-2020-12' ? new Ajv2020({ strict: false, validateFormats: false }) : new Ajv({ strict: false, validateFormats: false });
      let validate: ReturnType<typeof ajv.compile> | undefined;
      if (document !== undefined) {
        try { validate = ajv.compile(document); } catch (error) { compileError = error instanceof Error ? error.message : String(error); }
      }
      const samples = entry.samples.map((value) => ({ value, valid: built?.accepts(value) ?? false, matches: validate?.(value) === true }));
      rows.push({ family, id: entry.id, target, built: buildError === undefined, ...(document === undefined ? {} : { document }), strict: buildError === undefined ? strict : { kind: 'build-error', message: buildError }, samples, ...(compileError === undefined ? {} : { compileErrors: [compileError] }) });
    }
  }
}

const sameObject = zod.string();
const sameMini = mini.string();
const sameValibot = string();
const wrappedMini = toJSONSchema(sameMini);
const wrappedValibot = toStandardJsonSchema(sameValibot);
const shared = [
  { family: 'zod', works: (await run(decode(sameObject)('x'), {})).kind === 'ok', document: jsonSchema(sameObject) },
  { family: 'zod-mini', works: (await run(decode(wrappedMini)('x'), {})).kind === 'ok', document: jsonSchema(wrappedMini) },
  { family: 'valibot', works: (await run(decode(wrappedValibot)('x'), {})).kind === 'ok', document: jsonSchema(wrappedValibot) },
];
const bareErrors = [sameMini, sameValibot].map((schema) => {
  try {
    // @ts-expect-error -- the raw validator lacks the Standard JSON Schema wrapper
    jsonSchema(schema);
    return { name: '', message: '' };
  }
  catch (error) { return { name: error instanceof Error ? error.name : '', message: error instanceof Error ? error.message : String(error) }; }
});
console.log(JSON.stringify({ rows, shared, bareErrors }));
`;
