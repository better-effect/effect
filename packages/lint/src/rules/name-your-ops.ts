import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { coreExportOf, coreNames, isOpBuild } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { messagesOf } from '../catalogue.ts';

/** The text of a string literal node, or `undefined` for any other node. */
function stringValue(node: unknown): string | undefined {
  if (!isRecord(node) || node['type'] !== 'Literal') return undefined;
  const value = node['value'];
  return typeof value === 'string' ? value : undefined;
}

/** Reports an op whose factory call has no literal, non-blank name argument. */
export const nameYourOpsRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'name-your-ops',
    meta: {
      type: 'suggestion',
      hasSuggestions: true,
      schema: [],
      docs: { description: 'Require every op to be named by the argument of op<Spec>(name).' },
      messages: messagesOf('name-your-ops'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let names: CoreNames = new Map();

      /** `const <name> = <build>`: the binding name, when the build is the initialiser of a const. */
      const constBindingOf = (build: NodeRecord): string | undefined => {
        const declarator = build['parent'];
        if (!isRecord(declarator) || declarator['type'] !== 'VariableDeclarator') return undefined;
        if (declarator['init'] !== build) return undefined;
        const id = declarator['id'];
        const declaration = declarator['parent'];
        if (!isRecord(id) || id['type'] !== 'Identifier') return undefined;
        if (!isRecord(declaration) || declaration['kind'] !== 'const') return undefined;
        return String(id['name']);
      };

      /** Name of a named function expression used as the body. */
      const bodyNameOf = (body: unknown): string | undefined => {
        if (!isRecord(body) || body['type'] !== 'FunctionExpression') return undefined;
        const id = body['id'];
        return isRecord(id) && id['type'] === 'Identifier' ? String(id['name']) : undefined;
      };

      /** Suggestion that puts the name into the factory argument, or none when there is no name or the author wrote one. */
      const suggestionFor = (build: NodeRecord, factory: NodeRecord, body: unknown) => {
        const name = bodyNameOf(body) ?? constBindingOf(build);
        if (name === undefined) return [];
        const args = factory['arguments'];
        if (!Array.isArray(args)) return [];
        const [start, end] = rangeOf(factory);
        let range: [number, number];
        if (args.length === 0) {
          const match = /\(\s*\)$/.exec(context.sourceCode.text.slice(start, end));
          if (match === null) return [];
          const at = start + match.index + 1;
          range = [at, end - 1];
        } else {
          const only: unknown = args.length === 1 ? args[0] : undefined;
          if (stringValue(only)?.trim() !== '' || !isRecord(only)) return [];
          const [from, to] = rangeOf(only);
          range = [from, to];
        }
        return [
          {
            messageId: 'nameFromBinding',
            data: { name },
            fix: (fixer: Fixer) => fixer.replaceTextRange(range, `'${name}'`),
          },
        ];
      };

      return {
        Program(program: Node): void {
          names = coreNames(program);
        },
        CallExpression(node: Node): void {
          const build = asRecord(node);
          if (!isOpBuild(build, names)) return;
          const factory = build['callee'];
          if (!isRecord(factory) || coreExportOf(factory['callee'], names) !== 'op') return;
          const factoryArgs = factory['arguments'];
          const first: unknown = Array.isArray(factoryArgs) ? factoryArgs[0] : undefined;
          const literal = stringValue(first);
          if (literal !== undefined && literal.trim() !== '') return;
          const buildArgs = build['arguments'];
          const body: unknown = Array.isArray(buildArgs) ? buildArgs[0] : undefined;
          context.report({
            node: asNode(factory),
            messageId: 'unnamedOp',
            suggest: suggestionFor(build, factory, body),
          });
        },
      };
    },
  }),
);
