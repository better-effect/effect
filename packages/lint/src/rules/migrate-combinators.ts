import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isInsideEffectGenerator, resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { emittedName } from '../kit/emitted-names.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { hasPendingInnerUse, isOwnedCallbackReturn } from '../kit/ownership.ts';
import { guideUrl } from '../mapping.ts';
import {
  generatedImportStyle,
  relativeModuleSpecifier,
  sourceRelativePath,
} from '../kit/generated.ts';
import { planCombinator } from './migrate-combinators/plans.ts';
import type { FailureInfo, Plan } from './migrate-combinators/plans.ts';
import { newClassOf, textOf } from './migrate-combinators/suggest.ts';
import { opNameAt, withOpName } from '../kit/op-naming.ts';
import { messagesOf } from '../catalogue.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Members that migrate-gen rewrites itself when they are the operand of `yield*`. */
const GENERATOR_LEAVES: ReadonlySet<string> = new Set(['succeed', 'sync', 'fail']);

/** Rewrites data-first value combinators and constructors (map, tap, succeed, ...) outside generators. */
export const migrateCombinatorsRule: YagniRule = defineYagniRule({
  name: 'migrate-combinators',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    docs: {
      description: 'Replace Effect value combinators with better-effect combinators and ops.',
      url: guideUrl('combinators'),
    },
    messages: messagesOf('migrate-combinators'),
  },
  defaultOptions: [],
  createOnce: (context) => {
    let bindings: Bindings = new Map();
    let program: NodeRecord = {};
    const sourceCode = () => context.sourceCode;

    const memberOfCall = (node: unknown): string | undefined => {
      if (!isRecord(node) || node['type'] !== 'CallExpression') return undefined;
      const callee = node['callee'];
      if (!isRecord(callee)) return undefined;
      if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') {
        return undefined;
      }
      const used = resolveEffectMember(asNode(callee), bindings);
      return used?.module === 'Effect' ? used.member : undefined;
    };

    /** The argument and class of `Effect.fail(new X(...))`, when `node` is that call. */
    const failureOf = (node: unknown): FailureInfo | undefined => {
      if (memberOfCall(node) !== 'fail' || !isRecord(node)) return undefined;
      const args = node['arguments'] as readonly NodeRecord[];
      const arg = args[0];
      if (args.length !== 1 || arg === undefined || arg['type'] === 'SpreadElement') {
        return undefined;
      }
      return { klass: newClassOf(arg), text: textOf(sourceCode(), arg) };
    };

    /** Fix that replaces `range` with `text`; `withFlip` also adds the import of the generated `flip` helper. */
    const replacing =
      (range: readonly [number, number], text: string, withFlip = false) =>
      (fixer: Fixer): ReturnType<Fixer['replaceTextRange']>[] => {
        const edits = [fixer.replaceTextRange([range[0], range[1]], text)];
        if (!withFlip || importsFlip()) return edits;
        const specifier = relativeModuleSpecifier(
          sourceRelativePath(context.filename, context.cwd),
          'src/migrated/flip.ts',
          generatedImportStyle(context.sourceCode),
        );
        const line = `import { flip } from '${specifier}';`;
        const imports = (program['body'] as readonly NodeRecord[]).filter(
          (statement) => statement['type'] === 'ImportDeclaration',
        );
        const last = imports[imports.length - 1];
        edits.push(
          last === undefined
            ? fixer.replaceTextRange([0, 0], `${line}\n`)
            : fixer.replaceTextRange([rangeOf(last)[1], rangeOf(last)[1]], `\n${line}`),
        );
        return edits;
      };

    const importsFlip = (): boolean =>
      (program['body'] as readonly NodeRecord[]).some(
        (statement) =>
          statement['type'] === 'ImportDeclaration' &&
          (statement['specifiers'] as readonly NodeRecord[]).some(
            (specifier) => isRecord(specifier['local']) && specifier['local']['name'] === 'flip',
          ),
      );

    const insideRunner = (call: NodeRecord): boolean => {
      const member = memberOfCall(parentOf(call));
      return member !== undefined && member.startsWith('run');
    };

    /** The op text named at its definition (SP-15): span wrapper, binding, property key, else the site name. */
    const namedOp = (messageId: string, text: string, call: NodeRecord): string => {
      if (messageId !== 'autoOp' && messageId !== 'autoBody') return text;
      return withOpName(text, opNameAt(call, context.filename, context.sourceCode.text));
    };

    /** Calls another rule owns or that must stay as written. */
    const isSkipped = (node: Node, call: NodeRecord, member: string): boolean => {
      if (isOwnedCallbackReturn(node, bindings)) return true;
      const parent = parentOf(call);
      if (member === 'fail' && memberOfCall(parent) === 'andThen') return true;
      if (member === 'flip' && insideRunner(call)) return true;
      return (
        isInsideEffectGenerator(node, bindings) &&
        GENERATOR_LEAVES.has(member) &&
        parent?.['type'] === 'YieldExpression'
      );
    };

    /** Reports a planned rewrite, or the pending-inner-use diagnostic when it would drop an unawaited use. */
    const reportPlanned = (
      node: Node,
      call: NodeRecord,
      plan: Extract<Plan, { readonly kind: 'report' }>,
    ): void => {
      const text = namedOp(plan.messageId, plan.source, call);
      const parts = plan.parts;
      const pending =
        parts === undefined
          ? hasPendingInnerUse(node, bindings)
          : parts.some((part) => hasPendingInnerUse(asNode(part), bindings, true));
      if (pending) context.report({ node, messageId: 'pendingInner' });
      else {
        context.report({
          node,
          messageId: plan.messageId,
          fix: replacing(rangeOf(call), text, plan.messageId === 'autoFlip'),
        });
      }
    };

    const reportRename = (node: Node, callee: NodeRecord, member: string): void => {
      if (hasPendingInnerUse(node, bindings)) {
        context.report({ node, messageId: 'pendingInner' });
        return;
      }
      const [calleeStart, calleeEnd] = rangeOf(callee);
      context.report({
        node,
        messageId: 'autoCombinator',
        fix: (fixer) =>
          fixer.replaceTextRange([calleeStart, calleeEnd], emittedName(context.sourceCode, member)),
      });
    };

    const check = (node: Node): void => {
      const call = asRecord(node);
      const callee = call['callee'];
      const member = memberOfCall(call);
      if (member === undefined || !isRecord(callee)) return;
      if (isSkipped(node, call, member)) return;
      const plan = planCombinator({
        code: sourceCode(),
        member,
        args: call['arguments'] as readonly NodeRecord[],
        failureOf,
      });
      if (plan === undefined) return;
      if (plan.kind === 'fallback') context.report({ node, messageId: 'fallbackCombinator' });
      else if (plan.kind === 'rename') reportRename(node, callee, plan.member);
      else reportPlanned(node, call, plan);
    };

    return {
      Program(root: Node): void {
        program = asRecord(root);
        bindings = collectBindingsWithGlobals(
          context.sourceCode,
          root as unknown as ESTree.Program,
        );
      },
      CallExpression: check,
    };
  },
});
