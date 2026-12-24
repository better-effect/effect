import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, nodesOf, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isInsideEffectGenerator, resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { emittedName } from '../kit/emitted-names.ts';
import { importLineEdit } from '../kit/edits.ts';
import { bindingsOfProgram } from '../kit/global-bindings.ts';
import { visibleVariable } from '../kit/node-guards.ts';
import type { ScopeVariable } from '../kit/core-callee.ts';
import { scopeOf } from '../kit/imports.ts';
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

const GENERATOR_LEAVES: ReadonlySet<string> = new Set(['succeed', 'sync', 'fail']);

const KEPT_CALLBACK_RETURNS: ReadonlySet<string> = new Set(['succeed', 'fail', 'flip', 'tap']);

const POSITION_SENSITIVE_COMMENT: RegExp = Object.freeze(
  /^\s*(?:@ts-|(?:eslint|oxlint|rslint|biome|prettier|oxfmt)-)/,
);

const LINE_TERMINATOR: RegExp = Object.freeze(/[\n\r\u2028\u2029]/);

const NAME_CHARACTER: RegExp = Object.freeze(/[\p{ID_Continue}$]/u);

const isValueImport = (variable: ScopeVariable): boolean => {
  const definition: unknown = variable.defs[0];
  if (!isRecord(definition) || definition['type'] !== 'ImportBinding') return false;
  const specifier = definition['node'];
  const declaration = definition['parent'];
  return (
    !(isRecord(specifier) && specifier['importKind'] === 'type') &&
    !(isRecord(declaration) && declaration['importKind'] === 'type')
  );
};

const joinsToken = (before: string, after: string): boolean =>
  (NAME_CHARACTER.test(before) && NAME_CHARACTER.test(after)) || (before === '/' && after === '/');

export const migrateCombinatorsRule: YagniRule = Object.freeze(
  defineYagniRule({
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

      const failureOf = (node: unknown): FailureInfo | undefined => {
        if (memberOfCall(node) !== 'fail' || !isRecord(node)) return undefined;
        const args = nodesOf(node['arguments']);
        const arg = args[0];
        if (args.length !== 1 || arg === undefined || arg['type'] === 'SpreadElement') {
          return undefined;
        }
        return { klass: newClassOf(arg), text: textOf(sourceCode(), arg) };
      };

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
          edits.push(importLineEdit(fixer, asNode(program), line));
          return edits;
        };

      const importsFlip = (): boolean =>
        nodesOf(program['body']).some(
          (statement) =>
            statement['type'] === 'ImportDeclaration' &&
            nodesOf(statement['specifiers']).some(
              (specifier) => isRecord(specifier['local']) && specifier['local']['name'] === 'flip',
            ),
        );

      const insideRunner = (call: NodeRecord): boolean => {
        const member = memberOfCall(parentOf(call));
        return member?.startsWith('run') === true;
      };

      const withName = (text: string, call: NodeRecord): string =>
        withOpName(text, opNameAt(call, context.filename, context.sourceCode.text));

      const namedOp = (messageId: string, text: string, call: NodeRecord): string =>
        messageId === 'autoOp' || messageId === 'autoBody' ? withName(text, call) : text;

      const isSkipped = (node: Node, call: NodeRecord, member: string): boolean => {
        if (KEPT_CALLBACK_RETURNS.has(member) && isOwnedCallbackReturn(node, bindings)) {
          return true;
        }
        const parent = parentOf(call);
        if (member === 'fail' && memberOfCall(parent) === 'andThen') return true;
        if (member === 'flip' && insideRunner(call)) return true;
        return (
          isInsideEffectGenerator(node, bindings) &&
          GENERATOR_LEAVES.has(member) &&
          parent?.['type'] === 'YieldExpression'
        );
      };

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

      const shadowed = (node: Node, name: string): boolean => {
        const variable = visibleVariable(scopeOf(context, asRecord(node)), name);
        return variable !== undefined && variable.defs.length > 0 && !isValueImport(variable);
      };

      const calleeComments = (start: number, end: number): readonly string[] | undefined => {
        const texts: string[] = [];
        for (const comment of sourceCode().getAllComments()) {
          if (comment.range[0] < start || comment.range[1] > end) continue;
          const sensitive =
            comment.type === 'Line' ||
            LINE_TERMINATOR.test(comment.value) ||
            POSITION_SENSITIVE_COMMENT.test(comment.value);
          if (sensitive) return undefined;
          texts.push(sourceCode().text.slice(comment.range[0], comment.range[1]));
        }
        return texts;
      };

      const renamedCallee = (name: string, start: number, end: number): string | undefined => {
        const comments = calleeComments(start, end);
        if (comments === undefined) return undefined;
        const text = [...comments.map((comment) => `${comment} `), name].join('');
        const before = sourceCode().text.charAt(start - 1);
        return joinsToken(before, text.charAt(0)) ? ` ${text}` : text;
      };

      const reportRename = (
        node: Node,
        callee: NodeRecord,
        plan: Extract<Plan, { readonly kind: 'rename' }>,
      ): void => {
        if (hasPendingInnerUse(node, bindings)) {
          context.report({ node, messageId: 'pendingInner' });
          return;
        }
        const [calleeStart, calleeEnd] = rangeOf(callee);
        const name = emittedName(context.sourceCode, plan.member);
        const text = shadowed(node, name) ? undefined : renamedCallee(name, calleeStart, calleeEnd);
        if (text === undefined) {
          context.report({ node, messageId: 'fallbackCombinator' });
          return;
        }
        context.report({
          node,
          messageId: plan.messageId,
          fix: (fixer) => fixer.replaceTextRange([calleeStart, calleeEnd], text),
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
          args: nodesOf(call['arguments']),
          failureOf,
          nameOp: (text) => withName(text, call),
        });
        if (plan === undefined) return;
        if (plan.kind === 'fallback') context.report({ node, messageId: 'fallbackCombinator' });
        else if (plan.kind === 'rename') reportRename(node, callee, plan);
        else reportPlanned(node, call, plan);
      };

      return {
        Program(root: Node): void {
          program = asRecord(root);
          bindings = bindingsOfProgram(context.sourceCode, root);
        },
        CallExpression: check,
      };
    },
  }),
);
