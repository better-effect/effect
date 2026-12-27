import type { Fixer, Node } from '@oxlint/plugins';
import { asRecord, isHostNode, isRecord, nodesOf, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { emittedName } from '../kit/emitted-names.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { guideURL } from '../mapping.ts';
import { messagesOf } from '../catalogue.ts';
import { withLineBreak } from './migrate-imports/support.ts';
import { canThrow } from './migrate-schema/can-throw.ts';
import { annotatedRange, chainOf, errorOption, planChain } from './migrate-schema/chain.ts';
import type { Annotation, Chain } from './migrate-schema/chain.ts';
import { filterCheck, filterParts } from './migrate-schema/filter.ts';
import { collectFormatters, isIssueRead } from './migrate-schema/formatter.ts';
import type { Formatter } from './migrate-schema/formatter.ts';
import { isInsideModelClass, isModelClass } from './migrate-schema/model-class.ts';
import { siblingRewrite } from './migrate-schema/model-siblings.ts';
import {
  SYNC_DECODE_MEMBERS,
  TRANSFORM_MEMBERS,
  containsTransform,
  isCheckArgument,
  isSchemaErrorParam,
  nameOf,
  schemaConsts,
  schemaMember,
  singleStringProperty,
} from './migrate-schema/model.ts';
import type { Bindings } from './migrate-schema/model.ts';
import { isInsideKept, isKeptName, planTagged } from './migrate-schema/tagged.ts';
import { isTaggedMember } from './migrate-schema/tagged-shape.ts';
import type { SchemaFile, TaggedMember } from './migrate-schema/tagged-shape.ts';
import { childOf, isProgramNode, listOf } from '../kit/node-guards.ts';

const ISSUE_COMMENT = '/* may expose rejected input, e.g. secrets */';

export const migrateSchemaRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'migrate-schema',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [],
      docs: {
        description:
          'Replace Effect Schema with zod/mini values and @better-effect/schema decoding.',
        url: guideURL('rule-migrate-schema'),
      },
      messages: messagesOf('migrate-schema'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let bindings: Bindings = new Map();
      let consts: ReadonlySet<string> = new Set();
      let formatters: ReadonlyMap<string, Formatter> = new Map();
      const source = (): string => context.sourceCode.text;
      const taggedFile = (): SchemaFile => ({ sourceCode: context.sourceCode, bindings });
      const fixRange = (
        node: Node | NodeRecord,
        messageId: string,
        range: readonly [number, number],
        replacement: string,
      ): void => {
        if (!isHostNode(node) || isInsideModelClass(asRecord(node), bindings)) return;
        if (isInsideKept(taggedFile(), asRecord(node))) return;
        context.report({
          node,
          messageId,
          fix: (fixer: Fixer) => fixer.replaceTextRange([range[0], range[1]], replacement),
        });
      };
      const note = (node: Node | NodeRecord, messageId: string): void => {
        if (!isHostNode(node) || isInsideModelClass(asRecord(node), bindings)) return;
        context.report({ node, messageId });
      };
      const noteModelClass = (node: NodeRecord): void => {
        if (!isHostNode(node)) return;
        const rewrite = siblingRewrite(context.sourceCode, node, bindings);
        if (rewrite === undefined) {
          context.report({ node, messageId: 'fallbackModelClass' });
          return;
        }
        const [start, end] = rewrite.range;
        context.report({
          node,
          messageId: 'autoModelClass',
          fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], rewrite.text),
        });
      };

      const annotatePrimitive = (chain: Chain, annotation: Annotation): void => {
        const type = annotation.last.name === 'annotateKey' ? 'autoMissingKey' : 'autoAnnotate';
        fixRange(
          annotation.last.call,
          type,
          annotatedRange(chain, annotation),
          `z.string(${errorOption(annotation)})`,
        );
      };
      const annotateStruct = (chain: Chain, annotation: Annotation): void => {
        const args = nodesOf(chain.head['arguments']);
        const [shape] = args;
        if (shape === undefined || args.length !== 1 || annotation.message === undefined) {
          note(chain.top, 'fallbackAnnotate');
          return;
        }
        const [start, end] = rangeOf(shape);
        const shapeText = source().slice(start, end);
        fixRange(
          annotation.last.call,
          'autoAnnotate',
          annotatedRange(chain, annotation),
          `z.object(${shapeText}, { error: ${annotation.message} })`,
        );
      };
      const visitHead = (head: NodeRecord, struct: boolean): void => {
        const chain = chainOf(head);
        const plan = planChain(source(), chain);
        if (plan.kind === 'plain') {
          if (struct) {
            const callee = childOf(head, 'callee');
            if (callee === undefined) return;
            fixRange(head, 'autoStruct', rangeOf(callee), 'z.object');
          } else {
            fixRange(head, 'autoString', rangeOf(head), 'z.string()');
          }
        } else if (plan.kind === 'annotate') {
          if (struct && plan.annotation.missing === undefined)
            annotateStruct(chain, plan.annotation);
          else if (struct) note(chain.top, 'fallbackAnnotate');
          else annotatePrimitive(chain, plan.annotation);
        } else if (plan.kind === 'fallback' || !containsTransform(plan.call, bindings)) {
          note(chain.top, 'fallbackAnnotate');
        }
      };

      const renameCallee = (call: NodeRecord, messageId: string, name: string): void => {
        const callee = childOf(call, 'callee');
        if (callee === undefined) return;
        fixRange(call, messageId, rangeOf(callee), name);
      };
      const visitNonEmpty = (call: NodeRecord): void => {
        if (!isCheckArgument(call)) return;
        const args = listOf(call['arguments']);
        const message =
          args.length === 1 ? singleStringProperty(source(), args[0], 'message') : undefined;
        if (args.length > 1 || (args.length === 1 && message === undefined)) {
          note(call, 'fallbackAnnotate');
          return;
        }
        const options = message === undefined ? '' : `, { error: ${message} }`;
        fixRange(call, 'autoNonEmpty', rangeOf(call), `z.minLength(1${options})`);
      };
      const reportUnparsedFilter = (call: NodeRecord, throws: boolean): void => {
        const check = filterCheck(source(), call);
        const rewritten = throws ? 'autoFilterCheckThrows' : 'autoFilterCheck';
        if (check === undefined) note(call, throws ? 'fallbackFilterThrows' : 'fallbackFilter');
        else fixRange(call, rewritten, rangeOf(call), check);
      };
      const visitFilter = (call: NodeRecord): void => {
        const args = nodesOf(call['arguments']);
        const [first] = args;
        const throws = first !== undefined && canThrow(call);
        const parts = args.length === 1 ? filterParts(source(), first) : undefined;
        if (first === undefined || parts === undefined) {
          reportUnparsedFilter(call, throws);
          return;
        }
        const callee = childOf(call, 'callee');
        if (callee === undefined) {
          note(call, throws ? 'fallbackFilterThrows' : 'fallbackFilter');
          return;
        }
        const calleeEnd = rangeOf(callee)[1];
        const between = source().slice(calleeEnd, rangeOf(first)[0]);
        fixRange(
          call,
          throws ? 'autoFilterThrows' : 'autoFilter',
          rangeOf(call),
          `z.refine${between}${parts.fn}, { error: ${parts.message} })`,
        );
      };
      const visitSchemaCall = (call: NodeRecord, member: string): void => {
        if (member === 'Struct') visitHead(call, true);
        else if (member === 'optionalKey') renameCallee(call, 'autoOptionalKey', 'z.optional');
        else if (member === 'isNonEmpty') visitNonEmpty(call);
        else if (member === 'makeFilter') visitFilter(call);
        else if (member === 'decodeUnknownEffect') {
          renameCallee(call, 'autoDecode', emittedName(context.sourceCode, 'decode'));
        } else if (SYNC_DECODE_MEMBERS.has(member)) note(call, 'fallbackDecodeSync');
      };

      const visitTagged = (member: NodeRecord, used: TaggedMember): void => {
        const plan = planTagged(taggedFile(), member, used);
        if (plan === undefined) return;
        if (plan.kind === 'report') note(member, plan.messageId);
        else fixRange(member, plan.messageId, plan.range, plan.text);
      };
      const convertedName = (name: unknown): string | undefined => {
        const base = nameOf(name);
        const isConverted =
          base !== undefined && consts.has(base) && !isKeptName(taggedFile(), name);
        return isConverted ? base : undefined;
      };

      const visitFormatterUse = (call: NodeRecord): void => {
        const callee = nameOf(call['callee']);
        const args = listOf(call['arguments']);
        const [issue] = args;
        if (callee === undefined || formatters.get(callee)?.removable !== true) return;
        if (!isIssueRead(issue)) return;
        const object = childOf(issue, 'object');
        if (object === undefined) return;
        const [objectStart, objectEnd] = rangeOf(object);
        const issues = `${source().slice(objectStart, objectEnd)}.issues`;
        const parent = parentOf(call);
        const isIssuesRead =
          parent?.['type'] === 'MemberExpression' &&
          parent['object'] === call &&
          nameOf(parent['property']) === 'issues';
        if (isIssuesRead) {
          fixRange(parent, 'autoIssueRead', [rangeOf(call)[0], rangeOf(parent)[1]], issues);
          return;
        }
        const format = emittedName(context.sourceCode, 'formatIssues');
        const text = `${format}(${issues}, { includeInput: true }) ${ISSUE_COMMENT}`;
        fixRange(call, 'autoIssueFormat', rangeOf(call), text);
      };
      const visitIssueRead = (member: NodeRecord): void => {
        const object = member['object'];
        const parent = parentOf(member);
        const callee = parent === undefined ? undefined : nameOf(parent['callee']);
        const isFormatted = callee !== undefined && formatters.has(callee);
        if (!isRecord(object) || object['type'] !== 'Identifier' || isFormatted) return;
        if (!isSchemaErrorParam(object, bindings)) return;
        const property = childOf(member, 'property');
        if (property === undefined) return;
        fixRange(member, 'autoErrorIssues', rangeOf(property), 'issues');
      };

      return {
        Program(program: Node): void {
          const root = asRecord(program);
          if (!isProgramNode(program)) return;
          bindings = collectBindingsWithGlobals(context.sourceCode, program);
          consts = schemaConsts(root, bindings);
          formatters = collectFormatters(context.sourceCode, root, bindings);
          for (const formatter of formatters.values()) {
            const [start, end] = rangeOf(formatter.declaration);
            if (formatter.removable) {
              fixRange(
                formatter.declaration,
                'autoIssueFormatter',
                [start, withLineBreak(source(), end)],
                '',
              );
            } else {
              note(formatter.declaration, 'fallbackIssueFormatter');
            }
          }
        },
        CallExpression(node: Node): void {
          const call = asRecord(node);
          const callee = call['callee'];
          if (
            isRecord(callee) &&
            callee['type'] === 'Identifier' &&
            isModelClass(callee, bindings)
          ) {
            noteModelClass(callee);
          }
          const member = schemaMember(callee, bindings, 'Schema');
          if (member === undefined) visitFormatterUse(call);
          else visitSchemaCall(call, member);
        },
        MemberExpression(node: Node): void {
          const member = asRecord(node);
          const used = schemaMember(member, bindings, 'Schema');
          if (used === 'String') visitHead(member, false);
          else if (isTaggedMember(used)) visitTagged(member, used);
          else if (used !== undefined && TRANSFORM_MEMBERS.has(used))
            note(member, 'fallbackTransform');
          else if (isModelClass(member, bindings)) noteModelClass(member);
          else if (isIssueRead(member)) visitIssueRead(member);
        },
        TSQualifiedName(node: Node): void {
          const name = asRecord(node);
          if (schemaMember(name, bindings, 'Schema') === 'SchemaError') {
            fixRange(name, 'autoSchemaError', rangeOf(name), 'ParseError');
          }
        },
        TSTypeQuery(node: Node): void {
          const query = asRecord(node);
          const target = query['exprName'];
          if (!isRecord(target) || target['type'] !== 'TSQualifiedName') return;
          const base = convertedName(target['left']);
          const kind = nameOf(target['right']);
          if (base === undefined) return;
          if (kind !== 'Type' && kind !== 'Encoded') return;
          const helper = kind === 'Type' ? 'infer' : 'input';
          fixRange(query, 'autoSchemaType', rangeOf(query), `z.${helper}<typeof ${base}>`);
        },
      };
    },
  }),
);
