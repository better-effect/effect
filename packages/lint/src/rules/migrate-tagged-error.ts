import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { emittedName } from '../kit/emitted-names.ts';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import type { EffectBinding, EffectMember } from '../kit/effect-bindings.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { guideUrl } from '../mapping.ts';
import { messagesOf } from '../catalogue.ts';
import { coreNames } from '../kit/core-ops.ts';
import { isComparedRead, isTagKey, renameTagRead } from '../kit/failure-provenance.ts';
import { plainClassRewrite } from './migrate-tagged-error/data-class.ts';
import {
  failureClassNames,
  failureTypeNames,
  isProvenFailure,
} from './migrate-tagged-error/reads.ts';
import type { FailureScope } from './migrate-tagged-error/reads.ts';
import {
  closingInsertion,
  EMPTY_UNIVERSE,
  tagUniverse,
} from './migrate-tagged-error/switch-default.ts';
import type { TagUniverse } from './migrate-tagged-error/switch-default.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Options of `migrate-tagged-error`. */
export interface MigrateTaggedErrorOptions {
  /** Close a rewritten tag switch that covers every failure class of its union with `default: return x satisfies never;` (T-1598). */
  readonly closeTagSwitch: boolean;
}

/** Default options: the rule alone leaves a switch as it is. */
export const DEFAULT_MIGRATE_TAGGED_ERROR_OPTIONS: MigrateTaggedErrorOptions = Object.freeze({
  closeTagSwitch: false,
});

function resolve(node: unknown, bindings: Bindings): EffectMember | undefined {
  if (!isRecord(node)) return undefined;
  const type = node['type'];
  if (type !== 'MemberExpression' && type !== 'Identifier') return undefined;
  return resolveEffectMember(asNode(node), bindings);
}

function className(klass: NodeRecord): string | undefined {
  const id = klass['id'];
  return isRecord(id) && typeof id['name'] === 'string' ? id['name'] : undefined;
}

/** Name that a class gets as tag: its own name, or the const it is assigned to. */
function tagName(klass: NodeRecord): string | undefined {
  const own = className(klass);
  if (own !== undefined) return own;
  const parent = parentOf(klass);
  if (parent === undefined || parent['type'] !== 'VariableDeclarator') return undefined;
  const id = parent['id'];
  return isRecord(id) && id['type'] === 'Identifier' && typeof id['name'] === 'string'
    ? id['name']
    : undefined;
}

/** True for the callee `JSON.stringify`. */
function isJsonStringify(callee: unknown): boolean {
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression' || callee['computed'] === true) {
    return false;
  }
  const { object, property } = callee;
  return (
    isRecord(object) &&
    object['type'] === 'Identifier' &&
    object['name'] === 'JSON' &&
    isRecord(property) &&
    property['name'] === 'stringify'
  );
}

/** True when `used` is `Data.<member>`. */
function isDataMember(used: EffectMember | undefined, member: string): boolean {
  return used?.module === 'Data' && used.member === member;
}

/** True for a heritage callee that is itself a call of `Schema.TaggedError`. */
function isSchemaTaggedError(callee: unknown, bindings: Bindings): boolean {
  if (!isRecord(callee) || callee['type'] !== 'CallExpression') return false;
  const inner = resolve(callee['callee'], bindings);
  return inner?.module === 'Schema' && inner.member === 'TaggedError';
}

/** Rewrites Effect tagged errors and data classes into `NamedError(tag)` classes and plain classes. */
export const migrateTaggedErrorRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'migrate-tagged-error',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [
        {
          type: 'object',
          properties: { closeTagSwitch: { type: 'boolean' } },
          additionalProperties: false,
        },
      ],
      docs: {
        description:
          'Replace Effect tagged error and data classes with NamedError and plain classes.',
        url: guideUrl('tagged-errors'),
      },
      messages: messagesOf('migrate-tagged-error'),
    },
    defaultOptions: [DEFAULT_MIGRATE_TAGGED_ERROR_OPTIONS],
    createOnce: (context) => {
      let closeTagSwitch = false;
      let universe: TagUniverse = EMPTY_UNIVERSE;
      let bindings: Bindings = new Map();
      let scope: FailureScope = {
        classes: new Set(),
        types: new Set(),
        bindings,
        names: new Map(),
      };
      const replaceRange = (
        node: Node,
        messageId: string,
        start: number,
        end: number,
        text: string,
      ): void => {
        context.report({
          node,
          messageId,
          fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], text),
        });
      };
      const plainClass = (
        klass: NodeRecord,
        superClass: NodeRecord,
        tag: string | undefined,
        messageId: string,
      ): void => {
        const rewrite = plainClassRewrite(klass, superClass, tag, context.sourceCode);
        const node = asNode(superClass);
        if (rewrite === undefined) {
          context.report({ node, messageId: 'fallbackDataFields' });
          return;
        }
        const [start, end] = rewrite.range;
        replaceRange(node, messageId, start, end, rewrite.text);
        if (tag === undefined) context.report({ node, messageId: 'noteEquality' });
      };
      const visitTaggedClass = (klass: NodeRecord, superClass: NodeRecord): void => {
        const args = superClass['arguments'];
        const tag =
          Array.isArray(args) && args.length === 1 && isRecord(args[0]) ? args[0] : undefined;
        if (tag === undefined) {
          context.report({ node: asNode(superClass), messageId: 'fallbackDataFields' });
          return;
        }
        plainClass(klass, superClass, context.sourceCode.getText(asNode(tag)), 'autoTaggedClass');
      };
      const visitCallHeritage = (klass: NodeRecord, superClass: NodeRecord): void => {
        const callee = superClass['callee'];
        const used = resolve(callee, bindings);
        if (isDataMember(used, 'TaggedError') && isRecord(callee)) {
          const [start, end] = rangeOf(callee);
          replaceRange(
            asNode(superClass),
            'autoTaggedError',
            start,
            end,
            emittedName(context.sourceCode, 'NamedError'),
          );
        } else if (isDataMember(used, 'TaggedClass')) {
          visitTaggedClass(klass, superClass);
        } else if (isSchemaTaggedError(callee, bindings)) {
          context.report({ node: asNode(superClass), messageId: 'fallbackSchemaError' });
        }
      };
      const visitBareHeritage = (klass: NodeRecord, superClass: NodeRecord): void => {
        const used = resolve(superClass, bindings);
        if (isDataMember(used, 'Class')) {
          plainClass(klass, superClass, undefined, 'autoDataClass');
          return;
        }
        if (!isDataMember(used, 'Error')) return;
        const name = tagName(klass);
        if (name === undefined) {
          context.report({ node: asNode(superClass), messageId: 'fallbackAnonymous' });
          return;
        }
        const [start, end] = rangeOf(superClass);
        replaceRange(
          asNode(superClass),
          'autoDataError',
          start,
          end,
          `${emittedName(context.sourceCode, 'NamedError')}('${name}')`,
        );
      };
      const visitClass = (node: Node): void => {
        const klass = asRecord(node);
        const superClass = klass['superClass'];
        if (!isRecord(superClass)) return;
        if (superClass['type'] === 'CallExpression') visitCallHeritage(klass, superClass);
        else visitBareHeritage(klass, superClass);
      };
      return {
        before(): void {
          const [options] = readOptions<readonly [MigrateTaggedErrorOptions]>(context, [
            DEFAULT_MIGRATE_TAGGED_ERROR_OPTIONS,
          ]);
          closeTagSwitch = options.closeTagSwitch;
        },
        Program(program: Node): void {
          bindings = collectBindingsWithGlobals(
            context.sourceCode,
            program as unknown as ESTree.Program,
          );
          const names = coreNames(program);
          const classes = failureClassNames(program, bindings, names);
          scope = { classes, types: failureTypeNames(program, classes), bindings, names };
          universe = tagUniverse(program, classes);
        },
        MemberExpression(node: Node): void {
          const member = asRecord(node);
          const property = member['property'];
          if (!isRecord(property) || !isTagKey(property, member['computed'])) return;
          if (!isComparedRead(member) || !isProvenFailure(member['object'], scope)) return;
          const [start, end, text] = renameTagRead(context.sourceCode.text, member, property);
          const close = closeTagSwitch
            ? closingInsertion(member, universe, context.sourceCode.text)
            : undefined;
          if (close === undefined) {
            replaceRange(asNode(property), 'autoErrorTagRead', start, end, text);
            return;
          }
          context.report({
            node: asNode(property),
            messageId: 'autoErrorTagRead',
            fix: (fixer: Fixer) => [
              fixer.replaceTextRange([start, end], text),
              fixer.insertTextAfterRange([close[0], close[0]], close[1]),
            ],
          });
        },
        CallExpression(node: Node): void {
          const call = asRecord(node);
          const args = call['arguments'];
          if (!isJsonStringify(call['callee']) || !Array.isArray(args)) return;
          if (isProvenFailure(args[0], scope)) context.report({ node, messageId: 'noteErrorWire' });
        },
        ClassDeclaration: visitClass,
        ClassExpression: visitClass,
      };
    },
  }),
);
