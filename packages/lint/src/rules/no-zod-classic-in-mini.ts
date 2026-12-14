import type { Node } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { asNode, asRecord, identifierName, isRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { miniSchemaKind } from '../kit/zod-schema-calls.ts';
import type { SchemaKind } from '../kit/zod-schema-calls.ts';
import {
  CLASSIC_ZOD_SPECIFIERS,
  MINI_ZOD_SPECIFIERS,
  miniValueBindings,
  valueImportsFrom,
} from '../kit/zod-imports.ts';

const LENGTH_FORM_MIN = 'schema.check(z.minLength(n))';
const BOUND_FORM_MIN = 'schema.check(z.gte(n))';
const SIZE_FORM_MIN = 'schema.check(z.minSize(n))';
const UNKNOWN_FORM_MIN =
  'schema.check(z.minLength(n)) on a string and an array, schema.check(z.gte(n)) on a number, a bigint and a date, schema.check(z.minSize(n)) on a set, a map and a file';
const LENGTH_FORM_MAX = 'schema.check(z.maxLength(n))';
const BOUND_FORM_MAX = 'schema.check(z.lte(n))';
const SIZE_FORM_MAX = 'schema.check(z.maxSize(n))';
const UNKNOWN_FORM_MAX =
  'schema.check(z.maxLength(n)) on a string and an array, schema.check(z.lte(n)) on a number, a bigint and a date, schema.check(z.maxSize(n)) on a set, a map and a file';

function sameFormForEveryKind(form: string): Readonly<Record<SchemaKind, string>> {
  return Object.freeze({ length: form, bound: form, size: form, unknown: form });
}

export const CLASSIC_ZOD_METHOD_FORMS: Readonly<
  Record<string, Readonly<Record<SchemaKind, string>>>
> = Object.freeze({
  min: Object.freeze({
    length: LENGTH_FORM_MIN,
    bound: BOUND_FORM_MIN,
    size: SIZE_FORM_MIN,
    unknown: UNKNOWN_FORM_MIN,
  }),
  max: Object.freeze({
    length: LENGTH_FORM_MAX,
    bound: BOUND_FORM_MAX,
    size: SIZE_FORM_MAX,
    unknown: UNKNOWN_FORM_MAX,
  }),
  optional: Object.freeze(sameFormForEveryKind('z.optional(schema)')),
  nullable: Object.freeze(sameFormForEveryKind('z.nullable(schema)')),
  default: Object.freeze(sameFormForEveryKind('z._default(schema, value)')),
  refine: Object.freeze(sameFormForEveryKind('schema.check(z.refine(predicate))')),
  transform: Object.freeze(sameFormForEveryKind('z.pipe(schema, z.transform(fn))')),
});

function formOf(method: string, kind: SchemaKind): string | undefined {
  if (!Object.hasOwn(CLASSIC_ZOD_METHOD_FORMS, method)) return undefined;
  return CLASSIC_ZOD_METHOD_FORMS[method]?.[kind];
}

export const noZodClassicInMiniRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-zod-classic-in-mini',
    meta: {
      type: 'problem',
      schema: [],
      docs: {
        description:
          'Report a classic zod import next to zod/mini, and a classic method on a mini schema.',
      },
      messages: messagesOf('no-zod-classic-in-mini'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let bindings: ReadonlyMap<string, string> = new Map();
      return {
        Program(program: Node): void {
          bindings = miniValueBindings(program);
          if (valueImportsFrom(program, MINI_ZOD_SPECIFIERS).length === 0) return;
          for (const { source, declaration } of valueImportsFrom(program, CLASSIC_ZOD_SPECIFIERS)) {
            context.report({
              node: asNode(declaration),
              messageId: 'classicImportBesideMini',
              data: { source },
            });
          }
        },
        CallExpression(node: Node): void {
          const callee = asRecord(node)['callee'];
          if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return;
          if (callee['computed'] === true) return;
          const method = identifierName(callee['property']);
          if (method === undefined || !isRecord(callee['property'])) return;
          const kind = miniSchemaKind(context, bindings, callee['object']);
          const form = kind === undefined ? undefined : formOf(method, kind);
          if (form === undefined) return;
          context.report({
            node: asNode(callee['property']),
            messageId: 'classicMethodOnMini',
            data: { method, form },
          });
        },
      };
    },
  }),
);
