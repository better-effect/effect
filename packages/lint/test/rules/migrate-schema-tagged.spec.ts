import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from '@rstest/core';
import plugin from '../../src/lint.plugin.ts';
import { migrateSchemaRule } from '../../src/rules/migrate-schema.ts';
import { rulesOf, runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';

const lines = (...rows: readonly string[]): string => rows.join('\n');
const HEAD = "import { Schema } from 'effect';";
const withHead = (...rows: readonly string[]): string => lines(HEAD, ...rows);
const CIRCLE = "const Circle = Schema.TaggedStruct('Circle', { radius: aField });";
const SQUARE = "const Square = Schema.TaggedStruct('Square', { side: aField });";
const KIND_CIRCLE = "const Circle = z.object({ kind: z.literal('Circle'), radius: aField });";
const KIND_SQUARE = "const Square = z.object({ kind: z.literal('Square'), side: aField });";
const KIND_SHAPE = "const Shape = z.discriminatedUnion('kind', [Circle, Square]);";

const kept = (name: string, messageIds: readonly string[], ...rows: string[]): InvalidCase => ({
  name,
  code: withHead(...rows),
  errors: messageIds.map((messageId) => report(messageId)),
  output: null,
});
const unmapped = (name: string, row: string): InvalidCase => kept(name, ['fallbackTagged'], row);
const onTheWire = (name: string, ...rows: string[]): InvalidCase =>
  kept(name, ['fallbackTaggedWire'], ...rows);

const valid: ValidCase[] = [
  {
    name: '[TSU-01] [regression] a union of schemas with no tag is not reported @DL-118',
    code: withHead('export const Id = Schema.Union([One, Schema.Number]);'),
  },
  {
    name: '[TSU-02] [regression] a TaggedStruct that is not from effect is not reported @DL-118',
    code: lines('const Schema = { TaggedStruct: make };', CIRCLE),
  },
];

const rewritten: InvalidCase[] = [
  {
    name: '[TSU-03] a tagged struct gets kind as its first field @DL-118',
    code: withHead("const Circle = Schema.TaggedStruct('Circle', { radius: Schema.String });"),
    errors: [report('autoTaggedStruct'), report('autoString')],
    output: withHead("const Circle = z.object({ kind: z.literal('Circle'), radius: z.string() });"),
  },
  {
    name: '[TSU-04] a tagged struct with no fields @DL-118',
    code: withHead("const Dot = Schema.TaggedStruct('Dot', {});"),
    errors: [report('autoTaggedStruct')],
    output: withHead("const Dot = z.object({ kind: z.literal('Dot') });"),
  },
  {
    name: '[TSU-05] a union of tagged structs keeps the order of its members @DL-118',
    code: withHead(CIRCLE, SQUARE, 'const Shape = Schema.Union([Circle, Square]);'),
    errors: [report('autoTaggedStruct'), report('autoTaggedStruct'), report('autoTaggedUnion')],
    output: withHead(KIND_CIRCLE, KIND_SQUARE, KIND_SHAPE),
  },
  {
    name: '[TSU-06] a union piped into toTaggedUnion @DL-118',
    code: withHead(
      CIRCLE,
      SQUARE,
      "const Shape = Schema.Union([Circle, Square]).pipe(Schema.toTaggedUnion('_tag'));",
    ),
    errors: [report('autoTaggedStruct'), report('autoTaggedStruct'), report('autoTaggedUnion')],
    output: withHead(KIND_CIRCLE, KIND_SQUARE, KIND_SHAPE),
  },
  {
    name: '[TSU-07] a TaggedUnion writes one object for each case @DL-118',
    code: withHead(
      "const Shape = Schema.TaggedUnion({ Circle: { radius: aField }, 'big-dot': {} });",
    ),
    errors: [report('autoTaggedUnion')],
    output: withHead(
      "const Shape = z.discriminatedUnion('kind', [z.object({ kind: z.literal('Circle'), radius: aField }), z.object({ kind: z.literal('big-dot') })]);",
    ),
  },
  {
    name: '[TSU-08] the types of a tagged schema do not keep it from the rewrite @DL-118',
    code: withHead(
      CIRCLE,
      'export type Circle = typeof Circle.Type;',
      'export const area = (circle: Circle): number => size(circle);',
    ),
    errors: [report('autoTaggedStruct'), report('autoSchemaType')],
    output: withHead(
      KIND_CIRCLE,
      'export type Circle = z.infer<typeof Circle>;',
      'export const area = (circle: Circle): number => size(circle);',
    ),
  },
];

const notMapped: InvalidCase[] = [
  unmapped('[TSU-09] a computed tag @DL-118', 'const A = Schema.TaggedStruct(tag, { a: aField });'),
  unmapped('[TSU-10] a spread field @DL-118', "const A = Schema.TaggedStruct('A', { ...fields });"),
  unmapped('[TSU-11] fields held in a name @DL-118', "const A = Schema.TaggedStruct('A', fields);"),
  unmapped(
    '[TSU-12] a field that is already named kind @DL-118',
    "const A = Schema.TaggedStruct('A', { kind: aField });",
  ),
  unmapped('[TSU-13] a TaggedStruct used as a value @DL-118', 'const make = Schema.TaggedStruct;'),
  unmapped(
    '[TSU-14] a TaggedUnion with a computed case @DL-118',
    'const A = Schema.TaggedUnion({ [tag]: { a: aField } });',
  ),
  unmapped(
    '[TSU-15] a union that is told apart by another key @DL-118',
    "const A = Schema.Union([One, Two]).pipe(Schema.toTaggedUnion('type'));",
  ),
  kept(
    '[TSU-16] two members with one tag @DL-118',
    ['fallbackTaggedWire', 'fallbackTaggedWire', 'fallbackTagged'],
    CIRCLE,
    "const Other = Schema.TaggedStruct('Circle', { side: aField });",
    'const Shape = Schema.Union([Circle, Other]);',
  ),
  kept(
    '[TSU-17] one member that is not mapped keeps the whole union @DL-118',
    ['fallbackTaggedWire', 'fallbackTagged', 'fallbackTagged'],
    CIRCLE,
    'const Other = Schema.TaggedStruct(tag, { side: aField });',
    'const Shape = Schema.Union([Circle, Other]);',
  ),
];

const onWire: InvalidCase[] = [
  {
    name: '[TSU-18] a tagged schema that the file decodes @DL-56',
    code: withHead(CIRCLE, 'const read = Schema.decodeUnknownEffect(Circle);'),
    errors: [report('fallbackTaggedWire'), report('autoDecode')],
    output: withHead(CIRCLE, 'const read = decode(Circle);'),
    followUp: true,
  },
  onTheWire(
    '[TSU-19] a tagged schema that the file encodes @DL-56',
    CIRCLE,
    'const write = Schema.encodeUnknownEffect(Circle);',
  ),
  onTheWire('[TSU-20] an exported tagged schema @DL-56', `export ${CIRCLE}`),
  onTheWire('[TSU-21] a tagged schema in an export list @DL-56', CIRCLE, 'export { Circle };'),
  onTheWire('[TSU-22] a tagged schema given to a function @DL-56', CIRCLE, 'register(Circle);'),
  onTheWire('[TSU-23] a tagged schema whose member is read @DL-56', CIRCLE, 'use(Circle.fields);'),
  kept(
    '[TSU-24] the members of an exported union stay with it @DL-56',
    ['fallbackTaggedWire', 'fallbackTaggedWire', 'fallbackTaggedWire'],
    CIRCLE,
    SQUARE,
    'export const Shape = Schema.Union([Circle, Square]);',
  ),
  kept(
    '[TSU-25] a union with a decoded member stays with it @DL-56',
    ['fallbackTaggedWire', 'fallbackTaggedWire', 'fallbackTaggedWire'],
    CIRCLE,
    SQUARE,
    'const Shape = Schema.Union([Circle, Square]);',
    'const write = Schema.encodeUnknownEffect(Square);',
  ),
];

runRuleCases(
  'migrate-schema',
  migrateSchemaRule,
  { valid, invalid: [...rewritten, ...notMapped, ...onWire] },
  { hosts: ['eslint', 'oxlint'] },
);

function migrated(code: string): string {
  const config: Linter.Config = {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { be: { rules: rulesOf(plugin) } },
    rules: {
      'be/migrate-schema': 'error',
      'be/migrate-imports': 'error',
      'be/migrate-pipe': 'error',
    },
  };
  return new Linter().verifyAndFix(code, [config], { filename: 'src/shape.ts' }).output;
}

const FINAL = lines(
  "import { z } from 'zod/mini';",
  "const Shape = z.discriminatedUnion('kind', [z.object({ kind: z.literal('Circle'), radius: z.string() }), z.object({ kind: z.literal('Dot') })]);",
  'export type Shape = z.infer<typeof Shape>;',
);

describe('migrate-schema on a whole module with a tagged union', () => {
  it.each([
    [
      '[TSU-26] a TaggedUnion',
      'Schema.TaggedUnion({ Circle: { radius: Schema.String }, Dot: {} })',
    ],
    [
      '[TSU-27] inline members in a piped union',
      "Schema.Union([Schema.TaggedStruct('Circle', { radius: Schema.String }), Schema.TaggedStruct('Dot', {})]).pipe(Schema.toTaggedUnion('_tag'))",
    ],
  ])('%s is migrated in repeated passes @DL-118', (_name, schema) => {
    const code = withHead(`const Shape = ${schema};`, 'export type Shape = typeof Shape.Type;');
    expect(migrated(code)).toBe(FINAL);
  });
});
