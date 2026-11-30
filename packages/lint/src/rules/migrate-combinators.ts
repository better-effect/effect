import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isInsideEffectGenerator, resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { depKey } from '../kit/names.ts';
import { hasPendingInnerUse, isOwnedCallbackReturn } from '../kit/ownership.ts';
import { guideUrl } from '../mapping.ts';
import {
  generatedImportStyle,
  relativeModuleSpecifier,
  sourceRelativePath,
} from '../kit/generated.ts';
import {
  callbackBody,
  filterBody,
  isFunctionNode,
  looksLikeEffect,
  sequenceBody,
} from './migrate-combinators/bodies.ts';
import { failureTypeOf, newClassOf, textOf } from './migrate-combinators/suggest.ts';
import { bindingNameOf, siteNameOf, withOpName } from './migrate-combinators/naming.ts';
import { messagesOf } from '../catalogue.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Members that migrate-gen rewrites itself when they are the operand of `yield*`. */
const GENERATOR_LEAVES: ReadonlySet<string> = new Set(['succeed', 'sync', 'fail']);

/** Wraps expressions that would read as a block or a comma list when used as an arrow body. */
function bodyText(text: string, node: NodeRecord): string {
  const type = node['type'];
  return type === 'ObjectExpression' ||
    type === 'SequenceExpression' ||
    type === 'AssignmentExpression'
    ? `(${text})`
    : text;
}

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
    const failureOf = (
      node: unknown,
    ): { readonly klass: string | undefined; readonly text: string } | undefined => {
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

    /** The op text named at its definition (SP-15): binding, property or function name, else the site name. */
    const namedOp = (messageId: string, text: string, call: NodeRecord): string => {
      if (messageId !== 'autoOp' && messageId !== 'autoBody') return text;
      const name =
        bindingNameOf(call) ??
        siteNameOf(
          context.filename,
          context.sourceCode.text.slice(0, rangeOf(call)[0]).split('\n').length,
        );
      return withOpName(text, name);
    };

    const check = (node: Node): void => {
      const call = asRecord(node);
      const callee = call['callee'];
      const member = memberOfCall(call);
      if (member === undefined || !isRecord(callee)) return;
      const args = call['arguments'] as readonly NodeRecord[];
      const code = sourceCode();
      const [a, b, c] = args;
      if (isOwnedCallbackReturn(node, bindings)) return;
      const parent = parentOf(call);
      if (member === 'fail' && memberOfCall(parent) === 'andThen') return;
      if (
        isInsideEffectGenerator(node, bindings) &&
        GENERATOR_LEAVES.has(member) &&
        parent?.['type'] === 'YieldExpression'
      ) {
        return;
      }
      if (member === 'flip' && insideRunner(call)) return;
      const range = rangeOf(call);
      const [calleeStart, calleeEnd] = rangeOf(callee);
      const report = (messageId: string, source: string, parts?: readonly NodeRecord[]): void => {
        const text = namedOp(messageId, source, call);
        const pending =
          parts === undefined
            ? hasPendingInnerUse(node, bindings)
            : parts.some((part) => hasPendingInnerUse(asNode(part), bindings, true));
        if (pending) context.report({ node, messageId: 'pendingInner' });
        else
          context.report({
            node,
            messageId,
            fix: replacing(range, text, messageId === 'autoFlip'),
          });
      };
      const fallback = (): void => {
        context.report({ node, messageId: 'fallbackCombinator' });
      };

      if ((member === 'map' || member === 'tap') && args.length === 2) {
        if (hasPendingInnerUse(node, bindings)) context.report({ node, messageId: 'pendingInner' });
        else {
          context.report({
            node,
            messageId: 'autoCombinator',
            fix: (fixer) => fixer.replaceTextRange([calleeStart, calleeEnd], member),
          });
        }
      } else if (
        (member === 'as' && args.length === 2) ||
        (member === 'asVoid' && args.length === 1)
      ) {
        if (a === undefined) return;
        const value =
          member === 'as' && b !== undefined ? bodyText(textOf(code, b), b) : 'undefined';
        report('autoCombinator', `map(${textOf(code, a)}, () => ${value})`);
      } else if (member === 'provideService' && args.length === 3) {
        const tag = b?.['type'] === 'Identifier' ? String(b['name']) : undefined;
        if (a === undefined || b === undefined || c === undefined || tag === undefined) {
          fallback();
          return;
        }
        report(
          'autoCombinator',
          `provide(${textOf(code, a)}, { ${depKey(tag)}: ${textOf(code, c)} })`,
        );
      } else if (member === 'succeed' && args.length === 1 && a !== undefined) {
        report('autoOp', `op()(async () => ${bodyText(textOf(code, a), a)})`);
      } else if (member === 'sync' && args.length === 1 && a !== undefined) {
        const body = isFunctionNode(a) ? a['body'] : undefined;
        const params = isFunctionNode(a) ? (a['params'] as readonly unknown[]) : [];
        let text: string;
        if (a['type'] === 'ArrowFunctionExpression' && params.length === 0 && isRecord(body)) {
          text =
            body['type'] === 'BlockStatement'
              ? textOf(code, body)
              : bodyText(textOf(code, body), body);
        } else {
          text = `${a['type'] === 'Identifier' || a['type'] === 'MemberExpression' ? textOf(code, a) : `(${textOf(code, a)})`}()`;
        }
        report('autoOp', `op()(async () => ${text})`);
      } else if (member === 'ignore' && args.length === 1 && a !== undefined) {
        report('autoCombinator', `orElse(${textOf(code, a)}, () => undefined)`);
      } else if (member === 'orDie' && args.length === 1 && a !== undefined) {
        report('autoCombinator', `orElse(${textOf(code, a)}, (e) => { throw e; })`);
      } else if (member === 'fail' && args.length === 1 && a !== undefined) {
        const failure = failureTypeOf(a);
        const spec = failure === undefined ? '' : `<{ errors: ${failure} }>`;
        report('autoOp', `op${spec}()(async ({ fail }) => fail(${textOf(code, a)}))`);
      } else if (member === 'die' && args.length === 1 && a !== undefined) {
        report('autoOp', `op()(async () => { throw ${textOf(code, a)}; })`);
      } else if (member === 'flip' && args.length === 1 && a !== undefined) {
        report('autoFlip', `flip(${textOf(code, a)})`);
      } else if ((member === 'andThen' || member === 'flatMap') && args.length === 2) {
        if (a === undefined || b === undefined || args.some((x) => x['type'] === 'SpreadElement')) {
          fallback();
          return;
        }
        if (isFunctionNode(b)) {
          const body = b['body'];
          if (isRecord(body) && body['type'] !== 'BlockStatement' && !looksLikeEffect(body)) {
            report('autoCombinator', `map(${textOf(code, a)}, ${textOf(code, b)})`);
            return;
          }
          const text = callbackBody(code, a, b);
          if (text === undefined) fallback();
          else report('autoBody', text, [a, b]);
        } else if (member === 'andThen') {
          const failure = failureOf(b);
          report(
            'autoBody',
            sequenceBody(code, a, b, failure),
            failure === undefined ? [a, b] : [a],
          );
        } else fallback();
      } else if (member === 'filterOrFail' && args.length === 3) {
        const text =
          a === undefined || b === undefined || c === undefined
            ? undefined
            : filterBody(code, a, b, c);
        if (text === undefined) fallback();
        else report('autoBody', text);
      }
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
