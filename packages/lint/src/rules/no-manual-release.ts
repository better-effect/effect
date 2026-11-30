import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { createHandleMatcher } from '../kit/handles.ts';
import type { HandleMatcher } from '../kit/handles.ts';

/** Methods treated as a manual release of a lease, permit or resource handle. */
export const DEFAULT_RELEASE_METHODS: readonly string[] = [
  'release',
  'dispose',
  '[Symbol.dispose]',
  '[Symbol.asyncDispose]',
];

/** Options of `no-manual-release`. */
export interface NoManualReleaseOptions {
  /** Method names that count as a manual release (a custom list replaces the default). */
  readonly methods?: readonly string[];
}

/** Name the call invokes on its object: `release` for `h.release()`, `[Symbol.dispose]` for `h[Symbol.dispose]()`. */
function invokedMethod(callee: NodeRecord, text: string): string | undefined {
  const property = callee['property'];
  if (callee['type'] !== 'MemberExpression' || !isRecord(property)) return undefined;
  if (callee['computed'] !== true) {
    return property['type'] === 'Identifier' ? String(property['name']) : undefined;
  }
  const [start, end] = rangeOf(property);
  return `[${text.slice(start, end)}]`;
}

/** The expression statement that is only this call (one optional `await` and chain wrapper), or undefined. */
function wholeStatement(call: NodeRecord): NodeRecord | undefined {
  let current = call;
  let parent = parentOf(current);
  while (
    parent !== undefined &&
    (parent['type'] === 'ChainExpression' || parent['type'] === 'AwaitExpression')
  ) {
    current = parent;
    parent = parentOf(current);
  }
  return parent !== undefined && parent['type'] === 'ExpressionStatement' ? parent : undefined;
}

/** Range to delete for `statement`: its whole line when it is alone on it, else its own text. */
function deletionRange(text: string, statement: NodeRecord): [number, number] {
  const [start, end] = rangeOf(statement);
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const newline = text.indexOf('\n', end);
  const lineEnd = newline === -1 ? text.length : newline;
  const alone =
    /^[ \t]*$/.test(text.slice(lineStart, start)) && /^[ \t\r]*$/.test(text.slice(end, lineEnd));
  if (!alone) return [start, end];
  return [lineStart, newline === -1 ? lineEnd : newline + 1];
}

/** Reports a hand-written release of a handle that a `using` or `await using` block already owns. */
export const noManualReleaseRule: YagniRule = defineYagniRule({
  name: 'no-manual-release',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { methods: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report a manual release of a lease, permit or resource handle.' },
    messages: {
      manualRelease:
        '`release()`, `dispose()` or `[Symbol.dispose]()` is called by hand on a lease, permit or resource, so cleanup may run twice or be skipped. Fix: Declare it with `using` or `await using` and let the scope release it',
      removeManualRelease:
        'The block that declares the binding already releases it. Fix: Delete the manual call',
    },
  },
  defaultOptions: [{ methods: DEFAULT_RELEASE_METHODS }],
  createOnce: (context) => {
    let methods: readonly string[] = DEFAULT_RELEASE_METHODS;
    return {
      before(): void {
        const [options] = readOptions<readonly [NoManualReleaseOptions]>(context, [
          { methods: DEFAULT_RELEASE_METHODS },
        ]);
        methods = options.methods ?? DEFAULT_RELEASE_METHODS;
      },
      Program(program: Node): void {
        const matcher: HandleMatcher = createHandleMatcher(context, asRecord(program));
        const text = context.sourceCode.text;
        /** Identifiers that refer to the declarator's binding, apart from its own id. */
        const usesOf = (declarator: NodeRecord, id: NodeRecord): readonly NodeRecord[] =>
          context.sourceCode
            .getDeclaredVariables(
              declarator as unknown as Parameters<
                typeof context.sourceCode.getDeclaredVariables
              >[0],
            )
            .flatMap((variable) => variable.references)
            .map((reference) => reference.identifier as unknown as NodeRecord)
            .filter((identifier) => identifier !== id);
        const visit = (declaration: NodeRecord): void => {
          const kind = declaration['kind'];
          const declarators = declaration['declarations'];
          if (!Array.isArray(declarators)) return;
          for (const declarator of declarators as readonly NodeRecord[]) {
            const id = declarator['id'];
            if (!isRecord(id) || id['type'] !== 'Identifier') continue;
            if (!matcher.isAcquisition(declarator['init'])) continue;
            for (const identifier of usesOf(declarator, id)) {
              reportIfManual(identifier, kind === 'using' || kind === 'await using');
            }
          }
        };
        /** The call `identifier.<method>(...)` when the identifier is the callee's object. */
        const methodCallOn = (
          identifier: NodeRecord,
        ): { readonly call: NodeRecord; readonly member: NodeRecord } | undefined => {
          const member = parentOf(identifier);
          if (member === undefined || member['object'] !== identifier) return undefined;
          const call = parentOf(member);
          if (call === undefined || call['type'] !== 'CallExpression' || call['callee'] !== member)
            return undefined;
          return { call, member };
        };
        const reportIfManual = (identifier: NodeRecord, owned: boolean): void => {
          const invocation = methodCallOn(identifier);
          if (invocation === undefined) return;
          const { call, member } = invocation;
          const name = invokedMethod(member, text);
          if (name === undefined || !methods.includes(name)) return;
          const statement = owned ? wholeStatement(call) : undefined;
          const range = statement === undefined ? undefined : deletionRange(text, statement);
          context.report({
            node: asNode(call),
            messageId: 'manualRelease',
            ...(range === undefined
              ? {}
              : {
                  suggest: [
                    {
                      messageId: 'removeManualRelease',
                      fix: (fixer: Fixer) => fixer.removeRange(range),
                    },
                  ],
                }),
          });
        };
        const walk = (node: NodeRecord): void => {
          if (node['type'] === 'VariableDeclaration') visit(node);
          for (const child of childNodes(node)) walk(child);
        };
        walk(asRecord(program));
      },
    };
  },
});
