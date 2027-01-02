import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from '@rstest/core';
import { keepingComments } from '../../src/kit/keep-comments.ts';
import plugin from '../../src/lint.plugin.ts';
import { migrateSchemaRule } from '../../src/rules/migrate-schema.ts';
import { rulesOf, runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';

const lines = (...rows: readonly string[]): string => rows.join('\n');
const HEAD = "import { Schema } from 'effect';";
const ZOD = "import { z } from 'zod/mini';";
const BUILDER = "import { z } from './builder';";
const withHead = (...rows: readonly string[]): string => lines(HEAD, ...rows);
const CIRCLE = "const Circle = Schema.TaggedStruct('Circle', { radius: aField });";
const SQUARE = "const Square = Schema.TaggedStruct('Square', { side: aField });";
const SHAPE = 'const Shape = Schema.Union([Circle, Square]);';
const KIND_CIRCLE = "const Circle = z.object({ kind: z.literal('Circle'), radius: aField });";
const KIND_SQUARE = "const Square = z.object({ kind: z.literal('Square'), side: aField });";
const KIND_SHAPE = "const Shape = z.discriminatedUnion('kind', [Circle, Square]);";
const KIND_DOT = "const Dot = z.object({ kind: z.literal('Dot') });";
const EXPECT_ERROR = `// ${['@ts', 'expect-error'].join('-')} old`;
const DISABLE_RULE = `// ${['eslint', 'disable-next-line'].join('-')} be/migrate-schema`;

const rewritten = (name: string, from: string, to: string, count = 1): InvalidCase => ({
  name,
  code: from,
  errors: Array.from({ length: count }, () => report('autoTaggedStruct')),
  output: to,
});
const kept = (name: string, messageIds: readonly string[], ...rows: string[]): InvalidCase => ({
  name,
  code: lines(...rows),
  errors: messageIds.map((messageId) => report(messageId)),
  output: null,
});
const WIRE = 'fallbackTaggedWire';
const UNMAPPED = 'fallbackTagged';
const WHOLE_UNION = [WIRE, WIRE, WIRE];

const valid: ValidCase[] = [
  {
    name: '[TSU-28] [regression] a z from another module makes no tagged member @DL-118',
    code: lines(HEAD, BUILDER, KIND_DOT, 'const Shape = Schema.Union([Dot]);'),
  },
  {
    name: '[TSU-29] [regression] a local z makes no tagged member @DL-118',
    code: withHead('const z = make();', KIND_DOT, 'const Shape = Schema.Union([Dot]);'),
  },
  {
    name: '[TSU-30] [regression] a parameter and a nested var hide the import @DL-118',
    code: withHead(
      "const make = (Schema: Maker) => Schema.TaggedStruct('A', {});",
      "function pick() { if (ready) { var Schema = other; } return Schema.TaggedStruct('A', {}); }",
    ),
  },
  {
    name: '[TSU-31] [regression] the words in a string and in a comment @DL-118',
    code: withHead('const note = "Schema.TaggedStruct(\'A\', {})"; // Schema.TaggedUnion({})'),
  },
  {
    name: '[TSU-32] [regression] a destructured member is not resolved @DL-118',
    code: withHead('const { TaggedUnion } = Schema;'),
  },
  {
    name: '[TSU-33] [regression] a union with no members @DL-118',
    code: withHead('const Never = Schema.Union([]);'),
  },
];

const imports: InvalidCase[] = [
  rewritten(
    '[TSU-34] a renamed import @DL-118',
    lines("import { Schema as S } from 'effect';", "const Dot = S.TaggedStruct('Dot', {});"),
    lines("import { Schema as S } from 'effect';", KIND_DOT),
  ),
  rewritten(
    '[TSU-35] a namespace import of effect @DL-118',
    lines("import * as E from 'effect';", "const Dot = E.Schema.TaggedStruct('Dot', {});"),
    lines("import * as E from 'effect';", KIND_DOT),
  ),
  rewritten(
    '[TSU-36] a namespace import of effect/Schema @DL-118',
    lines("import * as S from 'effect/Schema';", "const Dot = S.TaggedStruct('Dot', {});"),
    lines("import * as S from 'effect/Schema';", KIND_DOT),
  ),
  rewritten(
    '[CME-29] a computed read with a literal key @DL-118',
    withHead("const A = Schema['TaggedStruct']('A', {});"),
    withHead("const A = z.object({ kind: z.literal('A') });"),
  ),
];

const layouts: InvalidCase[] = [
  rewritten(
    '[TSU-37] parentheses around the tag and the fields @DL-118',
    withHead("const Circle = Schema.TaggedStruct(('Circle'), ({ radius: aField }));"),
    withHead(KIND_CIRCLE),
  ),
  {
    name: '[TSU-38] parentheses around the array and a member @DL-118',
    code: withHead(CIRCLE, SQUARE, 'const Shape = Schema.Union(([(Circle), Square]));'),
    errors: [report('autoTaggedStruct'), report('autoTaggedStruct'), report('autoTaggedUnion')],
    output: withHead(
      KIND_CIRCLE,
      KIND_SQUARE,
      "const Shape = z.discriminatedUnion('kind', [(Circle), Square]);",
    ),
  },
  rewritten(
    '[TSU-39] a comment in the replaced text stays in the file @DL-118',
    withHead("const Circle = Schema.TaggedStruct(/* old */ 'Circle', { radius: aField });"),
    withHead(`/* old */ ${KIND_CIRCLE}`),
  ),
  rewritten(
    '[TSU-40] code with no semicolons @DL-118',
    withHead("const Dot = Schema.TaggedStruct('Dot', {})", ';[1].forEach(use)'),
    withHead("const Dot = z.object({ kind: z.literal('Dot') })", ';[1].forEach(use)'),
  ),
  rewritten(
    '[TSU-41] two schemas in one statement @DL-118',
    withHead("const A = Schema.TaggedStruct('A', {}), B = Schema.TaggedStruct('B', {});"),
    withHead(
      "const A = z.object({ kind: z.literal('A') }), B = z.object({ kind: z.literal('B') });",
    ),
    2,
  ),
  {
    name: '[TSU-42] a file that is converted in part and has no zod import yet @DL-118',
    code: withHead(KIND_CIRCLE, SQUARE, SHAPE),
    errors: [report('autoTaggedStruct'), report('autoTaggedUnion')],
    output: withHead(KIND_CIRCLE, KIND_SQUARE, KIND_SHAPE),
  },
  {
    name: '[TSU-43] a file that is converted in part and imports zod @DL-118',
    code: lines(HEAD, ZOD, KIND_CIRCLE, SQUARE, SHAPE),
    errors: [report('autoTaggedStruct'), report('autoTaggedUnion')],
    output: lines(HEAD, ZOD, KIND_CIRCLE, KIND_SQUARE, KIND_SHAPE),
  },
  {
    name: '[TSU-44] a tagged schema inside a field is reported on its own @DL-118',
    code: withHead(
      "const Outer = Schema.TaggedStruct('Outer', { inner: Schema.TaggedStruct('Inner', {}) });",
    ),
    errors: [report('autoTaggedStruct'), report(WIRE)],
    output: withHead(
      "const Outer = z.object({ kind: z.literal('Outer'), inner: Schema.TaggedStruct('Inner', {}) });",
    ),
    followUp: true,
  },
];

const wrapped: InvalidCase[] = [
  kept(
    '[TSU-45] a type wrapper on the tag, on the fields and type arguments @DL-118',
    [UNMAPPED, UNMAPPED, UNMAPPED],
    HEAD,
    "const A = Schema.TaggedStruct('A' as const, { a: aField });",
    "const B = Schema.TaggedStruct('B', { a: aField } satisfies Fields);",
    "const C = Schema.TaggedStruct<'C', Fields>('C', { a: aField });",
  ),
  kept(
    '[TSU-46] a type wrapper and an optional chain on the schema @DL-118',
    [WIRE, WIRE],
    HEAD,
    "const A = Schema.TaggedStruct('A', {}) as Loose;",
    "const B = Schema?.TaggedStruct('B', {});",
  ),
  kept(
    '[TSU-47] a type wrapper on the array of a union @DL-118',
    [WIRE, WIRE],
    HEAD,
    CIRCLE,
    SQUARE,
    'const Shape = Schema.Union([Circle, Square] as const);',
  ),
  kept(
    '[TSU-48] a type wrapper on one member keeps the other @DL-118',
    [WIRE, WIRE],
    HEAD,
    CIRCLE,
    SQUARE,
    'const Shape = Schema.Union([Circle!, Square]);',
  ),
  kept(
    '[TSU-49] a missing argument and a union with no cases @DL-118',
    [UNMAPPED, UNMAPPED],
    HEAD,
    "const A = Schema.TaggedStruct('A');",
    'const B = Schema.TaggedUnion({});',
  ),
];

const otherUnions: InvalidCase[] = [
  kept(
    '[TSU-62] a union with options keeps its members @DL-118',
    [WIRE, WIRE, UNMAPPED],
    HEAD,
    CIRCLE,
    SQUARE,
    "const Shape = Schema.Union([Circle, Square], { mode: 'oneOf' });",
  ),
  kept(
    '[TSU-63] toTaggedUnion called on the union keeps the union and its members @DL-118',
    [WIRE, WIRE, UNMAPPED, WIRE],
    HEAD,
    CIRCLE,
    SQUARE,
    "const Shape = Schema.toTaggedUnion('_tag')(Schema.Union([Circle, Square]));",
  ),
];

const dropped: InvalidCase[] = [
  kept(
    '[TSU-50] a directive in one member keeps the whole union @DL-118',
    WHOLE_UNION,
    HEAD,
    'const Circle = Schema.TaggedStruct(',
    `  ${EXPECT_ERROR}`,
    "  'Circle', { radius: aField });",
    SQUARE,
    SHAPE,
  ),
  kept(
    '[TSU-51] a directive in the union keeps its members @DL-118',
    WHOLE_UNION,
    HEAD,
    CIRCLE,
    SQUARE,
    'const Shape = Schema.Union(',
    `  ${EXPECT_ERROR}`,
    '  [Circle, Square]);',
  ),
  kept(
    '[TSU-52] a directive in the pipe keeps the union and its members @DL-118',
    WHOLE_UNION,
    HEAD,
    CIRCLE,
    SQUARE,
    'const Shape = Schema.Union([Circle, Square]).pipe(',
    `  ${EXPECT_ERROR}`,
    "  Schema.toTaggedUnion('_tag'));",
  ),
  kept(
    '[TSU-53] a member that hides an import of the same name @DL-118',
    [WIRE, WIRE],
    HEAD,
    "import { Dot } from '@better-effect/core';",
    'function shapes() {',
    "  const Dot = Schema.TaggedStruct('Dot', {});",
    '  const Shape = Schema.Union([Dot]);',
    '}',
  ),
  kept('[TSU-54] a z from another module @DL-118', [WIRE], HEAD, BUILDER, CIRCLE),
  kept(
    '[TSU-55] a z that only a type import gives @DL-118',
    [WIRE],
    HEAD,
    "import type { z } from 'zod/mini';",
    CIRCLE,
  ),
  kept('[TSU-56] a local z in the outer scope @DL-118', [WIRE], HEAD, 'const z = 1;', CIRCLE),
  kept(
    '[TSU-57] a z in the inner scope @DL-118',
    [WIRE],
    HEAD,
    "const make = (z: string) => { const Dot = Schema.TaggedStruct('Dot', {}); };",
  ),
];

const keptText: InvalidCase[] = [
  kept(
    '[TSU-58] a tagged schema with a new name @DL-56',
    [WIRE],
    HEAD,
    CIRCLE,
    'const O = Circle;',
  ),
  kept(
    '[TSU-59] a reported schema keeps the text of its fields and of its type @DL-56',
    [WIRE],
    HEAD,
    "export const Circle = Schema.TaggedStruct('Circle', { radius: Schema.String });",
    'export type Circle = typeof Circle.Type;',
  ),
  kept(
    '[TSU-60] a reported piped union keeps the text of its type @DL-56',
    WHOLE_UNION,
    HEAD,
    CIRCLE,
    SQUARE,
    "export const Shape = Schema.Union([Circle, Square]).pipe(Schema.toTaggedUnion('_tag'));",
    'export type Shape = typeof Shape.Type;',
  ),
  kept(
    '[TSU-64] a tagged schema in a const with a type annotation @DL-56',
    [WIRE],
    HEAD,
    "const Circle: Loose = Schema.TaggedStruct('Circle', { radius: aField });",
  ),
  kept(
    '[TSU-65] a tagged schema held by let @DL-56',
    [WIRE],
    HEAD,
    "let Circle = Schema.TaggedStruct('Circle', { radius: aField });",
  ),
  kept(
    '[TSU-66] a tagged schema as the default export @DL-56',
    [WIRE],
    HEAD,
    "export default Schema.TaggedStruct('A', {});",
  ),
  kept(
    '[TSU-67] a field that is already named _tag @DL-118',
    [UNMAPPED],
    HEAD,
    "const A = Schema.TaggedStruct('A', { _tag: aField });",
  ),
  kept(
    '[TSU-68] a union with a schema that has no tag keeps its tagged member @DL-56',
    [WIRE],
    HEAD,
    CIRCLE,
    'const Shape = Schema.Union([Circle, Schema.Number]);',
  ),
];

runRuleCases(
  'migrate-schema tagged forms',
  keepingComments(migrateSchemaRule),
  {
    valid,
    invalid: [...imports, ...layouts, ...wrapped, ...otherUnions, ...dropped, ...keptText],
  },
  { hosts: ['eslint', 'oxlint'] },
);

describe('migrate-schema on a tagged union with a disabled report', () => {
  it('[TSU-61] a disabled report on one member keeps the whole union @DL-118', () => {
    const code = withHead(DISABLE_RULE, CIRCLE, SQUARE, SHAPE);
    const config: Linter.Config = {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      linterOptions: { reportUnusedDisableDirectives: 'off' },
      plugins: { be: { rules: rulesOf(plugin) } },
      rules: { 'be/migrate-schema': 'error' },
    };
    const result = new Linter().verifyAndFix(code, [config], { filename: 'src/shape.ts' });
    expect(result.output).toBe(code);
    expect(result.messages.map(({ messageId }) => messageId)).toStrictEqual([WIRE, WIRE]);
  });
});
