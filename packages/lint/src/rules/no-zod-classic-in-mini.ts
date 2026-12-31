import type { Fixer, Node } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { asNode, isRecord, span } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { keyName } from '../kit/failure-provenance.ts';
import { unwrapped } from '../kit/local-binding.ts';
import { miniSchemaKind } from '../kit/zod-schema-calls.ts';
import type { SchemaKind } from '../kit/zod-schema-calls.ts';
import {
  MINI_ZOD_SPECIFIERS,
  miniValueBindings,
  reportClassicImports,
  valueImportsFrom,
} from '../kit/zod-imports.ts';
import { miniReplacement } from './no-zod-classic-in-mini/fix.ts';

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

function fixOf(
  call: NodeRecord,
  text: string | undefined,
): { readonly fix?: (fixer: Fixer) => ReturnType<Fixer['replaceTextRange']> } {
  if (text === undefined) return {};
  return { fix: (fixer: Fixer) => fixer.replaceTextRange(span(call), text) };
}

export const noZodClassicInMiniRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-zod-classic-in-mini',
    meta: {
      type: 'problem',
      fixable: 'code',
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
          reportClassicImports(context, program, 'classicImportBesideMini');
        },
        CallExpression(node: Node): void {
          const call = unwrapped(node);
          if (call === undefined) return;
          const callee = unwrapped(call['callee']);
          if (callee?.['type'] !== 'MemberExpression') return;
          const method = keyName(callee);
          if (method === undefined || !isRecord(callee['property'])) return;
          const kind = miniSchemaKind(context, bindings, callee['object']);
          if (kind === undefined) return;
          const form = formOf(method, kind);
          if (form === undefined) return;
          const text = miniReplacement(context, { bindings, call, method, kind });
          context.report({
            node: asNode(callee['property']),
            messageId: 'classicMethodOnMini',
            data: { method, form },
            ...fixOf(call, text),
          });
        },
      };
    },
  }),
);
