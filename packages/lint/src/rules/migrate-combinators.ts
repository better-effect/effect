import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isInsideEffectGenerator, resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { depKey } from '../kit/names.ts';
import { hasPendingAutoDescendant, isOwnedCallbackReturn } from '../kit/ownership.ts';
import { guideUrl } from '../mapping.ts';
import { newClassOf, opBlock, queryOf, renamed, textOf } from './migrate-combinators/suggest.ts';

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

function isFunctionNode(node: unknown): node is NodeRecord {
  return (
    isRecord(node) &&
    (node['type'] === 'ArrowFunctionExpression' || node['type'] === 'FunctionExpression')
  );
}

/** Rewrites data-first value combinators and constructors (map, tap, succeed, ...) outside generators. */
export const migrateCombinatorsRule: YagniRule = defineYagniRule({
  name: 'migrate-combinators',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Replace Effect value combinators with better-effect combinators and ops.',
      url: guideUrl('combinators'),
    },
    messages: {
      autoCombinator:
        'Replace this Effect combinator with its better-effect form; see `#combinators`.',
      suggestCombinator: 'This combinator can be rewritten into an op; see `#combinators`.',
      rewriteCombinator: 'Rewrite this combinator into an op.',
      manualFlatMap:
        '`flatMap` has no automatic migration: write a body with `use`; see `#combinators`.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let bindings: Bindings = new Map();
    const sourceCode = () => context.sourceCode;

    const isEffectCall = (node: unknown): boolean => {
      if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
      const callee = node['callee'];
      return (
        isRecord(callee) &&
        (callee['type'] === 'MemberExpression' || callee['type'] === 'Identifier') &&
        resolveEffectMember(asNode(callee), bindings)?.module === 'Effect'
      );
    };

    /** Suggestion text for the constructors that become an op body, or undefined for unsupported shapes. */
    const suggestionText = (member: string, args: readonly NodeRecord[]): string | undefined => {
      const code = sourceCode();
      const [a, b, c] = args;
      if (member === 'fail' && a !== undefined) {
        const klass = newClassOf(a);
        return klass === undefined
          ? undefined
          : opBlockInline(`<{ errors: ${klass} }>`, '{ fail }', `fail(${textOf(code, a)})`);
      }
      if (member === 'die' && a !== undefined) {
        return `op()(async () => { throw ${textOf(code, a)}; })`;
      }
      if (member === 'flip' && a !== undefined) {
        return `map(asResult(${textOf(code, a)}), (r) => (r.ok ? undefined : r.error))`;
      }
      if (member === 'filterOrFail' && a !== undefined && isFunctionNode(b) && isFunctionNode(c)) {
        const query = queryOf(a);
        const params = b['params'] as readonly NodeRecord[];
        const param = params[0];
        const predicate = b['body'] as NodeRecord;
        const failure = c['body'] as NodeRecord;
        const klass = newClassOf(failure);
        if (query === undefined || param?.['type'] !== 'Identifier' || params.length !== 1)
          return undefined;
        if (predicate['type'] === 'BlockStatement' || klass === undefined) return undefined;
        return opBlock(
          [`ErrorOf<${query}>`, klass],
          [`Deps<${query}>`],
          ['use', 'fail'],
          [
            `const v = await use(${textOf(code, a)});`,
            `if (!(${renamed(code, predicate, String(param['name']), 'v')})) return fail(${textOf(code, failure)});`,
            'return v;',
          ],
        );
      }
      if (member === 'andThen' && a !== undefined && b !== undefined) {
        const first = queryOf(a);
        if (first === undefined) return undefined;
        const errors = [`ErrorOf<${first}>`];
        const context2: string[] = ['use'];
        let last: string;
        const failed = isEffectCall(b) ? effectFailClass(b) : undefined;
        if (failed !== undefined) {
          errors.push(failed.klass);
          context2.push('fail');
          last = `return fail(${failed.text});`;
        } else {
          const second = queryOf(b);
          if (second === undefined) return undefined;
          errors.push(`ErrorOf<${second}>`);
          last = `return await use(${textOf(code, b)});`;
        }
        return opBlock(errors, [], context2, [`await use(${textOf(code, a)});`, last]);
      }
      return undefined;
    };

    const effectFailClass = (call: NodeRecord): { klass: string; text: string } | undefined => {
      const callee = call['callee'] as NodeRecord;
      const used = resolveEffectMember(asNode(callee), bindings);
      const args = call['arguments'] as readonly NodeRecord[];
      const arg = args[0];
      const klass = newClassOf(arg);
      if (used?.member !== 'fail' || arg === undefined || klass === undefined) return undefined;
      return { klass, text: textOf(sourceCode(), arg) };
    };

    const opBlockInline = (spec: string, ctx: string, expression: string): string =>
      `op${spec}()(async (${ctx}) => ${expression})`;

    const check = (node: Node): void => {
      const call = asRecord(node);
      const callee = call['callee'];
      if (
        !isRecord(callee) ||
        (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier')
      )
        return;
      const used = resolveEffectMember(asNode(callee), bindings);
      if (used?.module !== 'Effect') return;
      const member = used.member;
      const args = call['arguments'] as readonly NodeRecord[];
      const code = sourceCode();
      const [a, b, c] = args;
      if (isOwnedCallbackReturn(node, bindings)) return;
      const parent = parentOf(call);
      if (
        member === 'fail' &&
        parent?.['type'] === 'CallExpression' &&
        isRecord(parent['callee']) &&
        resolveEffectMember(asNode(parent['callee']), bindings)?.member === 'andThen'
      ) {
        return;
      }
      if (
        isInsideEffectGenerator(node, bindings) &&
        GENERATOR_LEAVES.has(member) &&
        parent?.['type'] === 'YieldExpression'
      ) {
        return;
      }
      const [start, end] = rangeOf(call);
      const [calleeStart, calleeEnd] = rangeOf(callee);
      const whole =
        (text: string): ((fixer: Fixer) => ReturnType<Fixer['replaceTextRange']>) =>
        (fixer) =>
          fixer.replaceTextRange([start, end], text);
      const auto = (fix: (fixer: Fixer) => ReturnType<Fixer['replaceTextRange']>): void => {
        if (hasPendingAutoDescendant(node, bindings))
          context.report({ node, messageId: 'autoCombinator' });
        else context.report({ node, messageId: 'autoCombinator', fix });
      };

      if ((member === 'map' || member === 'tap') && args.length === 2) {
        auto((fixer) => fixer.replaceTextRange([calleeStart, calleeEnd], member));
      } else if (
        (member === 'as' && args.length === 2) ||
        (member === 'asVoid' && args.length === 1)
      ) {
        if (a === undefined) return;
        const value =
          member === 'as' && b !== undefined ? bodyText(textOf(code, b), b) : 'undefined';
        auto(whole(`map(${textOf(code, a)}, () => ${value})`));
      } else if (member === 'provideService' && args.length === 3) {
        const tag = b?.['type'] === 'Identifier' ? String(b['name']) : undefined;
        if (a === undefined || b === undefined || c === undefined || tag === undefined) return;
        auto(whole(`provide(${textOf(code, a)}, { ${depKey(tag)}: ${textOf(code, c)} })`));
      } else if (member === 'succeed' && args.length === 1 && a !== undefined) {
        auto(whole(`op()(async () => ${bodyText(textOf(code, a), a)})`));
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
        auto(whole(`op()(async () => ${text})`));
      } else if (member === 'ignore' && args.length === 1 && a !== undefined) {
        auto(whole(`orElse(${textOf(code, a)}, () => undefined)`));
      } else if (member === 'orDie' && args.length === 1 && a !== undefined) {
        auto(whole(`orElse(${textOf(code, a)}, (e) => { throw e; })`));
      } else if (
        member === 'andThen' &&
        args.length === 2 &&
        a !== undefined &&
        isFunctionNode(b)
      ) {
        const body = b['body'];
        const plain = isRecord(body) && body['type'] !== 'BlockStatement' && !isEffectCall(body);
        if (plain) auto(whole(`map(${textOf(code, a)}, ${textOf(code, b)})`));
        else context.report({ node, messageId: 'manualFlatMap' });
      } else if (member === 'flatMap' && args.length === 2 && isFunctionNode(b)) {
        context.report({ node, messageId: 'manualFlatMap' });
      } else if (
        (member === 'andThen' && args.length === 2) ||
        ((member === 'fail' || member === 'die' || member === 'flip') && args.length === 1) ||
        (member === 'filterOrFail' && args.length === 3)
      ) {
        if (hasPendingAutoDescendant(node, bindings)) return;
        const text = suggestionText(member, args);
        context.report({
          node,
          messageId: 'suggestCombinator',
          ...(text === undefined
            ? {}
            : { suggest: [{ messageId: 'rewriteCombinator', fix: whole(text) }] }),
        });
      }
    };

    return {
      Program(program: Node): void {
        bindings = collectBindingsWithGlobals(
          context.sourceCode,
          program as unknown as ESTree.Program,
        );
      },
      CallExpression: check,
    };
  },
});
