import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { coreExportOf, coreNames, isOpBuild } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import {
  namedFromArrow,
  namedFromFunction,
  rewriteChangesMeaning,
} from './name-your-ops/rewrite.ts';

/** Options of `name-your-ops`. */
export interface NameYourOpsOptions {
  /** Demand the factory argument `op('name')`; a named body function no longer counts. */
  readonly requireNameArgument: boolean;
}

/** Default of `requireNameArgument`: core `op()` takes no name argument yet. */
export const DEFAULT_REQUIRE_NAME_ARGUMENT = false;

/** Default options. */
export const DEFAULT_NAME_YOUR_OPS_OPTIONS: NameYourOpsOptions = {
  requireNameArgument: DEFAULT_REQUIRE_NAME_ARGUMENT,
};

/** Reports an op that has neither a name argument nor a named body function. */
export const nameYourOpsRule: YagniRule = defineYagniRule({
  name: 'name-your-ops',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { requireNameArgument: { type: 'boolean' } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Require every op to have a name for traces and stack frames.' },
    messages: {
      unnamedOp:
        "An op has no name, so traces and stack frames show an anonymous function. Fix: pass a name (`op('chargeCard')(...)`) or use a named function as the body.",
      nameFromBinding:
        'The constant that holds the op already has a good name. Fix: use `{{name}}` as the name of the op.',
    },
  },
  defaultOptions: [DEFAULT_NAME_YOUR_OPS_OPTIONS],
  createOnce: (context) => {
    let names: CoreNames = new Map();
    let requireNameArgument = DEFAULT_REQUIRE_NAME_ARGUMENT;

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

    /** Suggestion that names the op, or none when the rewrite is not safe or not possible. */
    const suggestionFor = (build: NodeRecord, factory: NodeRecord, body: unknown) => {
      const name = constBindingOf(build);
      if (name === undefined) return [];
      const factoryArgs = factory['arguments'];
      if (Array.isArray(factoryArgs) && factoryArgs.length > 0) return [];
      const text = context.sourceCode.text;
      const bodyNode = isRecord(body) ? body : undefined;
      const isArrow = bodyNode?.['type'] === 'ArrowFunctionExpression';
      const isFunction = bodyNode?.['type'] === 'FunctionExpression';
      if (bodyNode !== undefined && (isArrow || isFunction)) {
        if (rewriteChangesMeaning(bodyNode, name, isArrow)) return [];
      }
      if (requireNameArgument) {
        const [start, end] = rangeOf(factory);
        const match = /\(\s*\)$/.exec(text.slice(start, end));
        if (match === null) return [];
        const at = start + match.index + 1;
        return [
          {
            messageId: 'nameFromBinding',
            data: { name },
            fix: (fixer: Fixer) => fixer.replaceTextRange([at, end - 1], `'${name}'`),
          },
        ];
      }
      if (bodyNode === undefined) return [];
      const replacement = isArrow
        ? namedFromArrow(bodyNode, name, text)
        : namedFromFunction(bodyNode, name, text);
      if (replacement === undefined) return [];
      const [bodyStart, bodyEnd] = rangeOf(bodyNode);
      return [
        {
          messageId: 'nameFromBinding',
          data: { name },
          fix: (fixer: Fixer) => fixer.replaceTextRange([bodyStart, bodyEnd], replacement),
        },
      ];
    };

    return {
      before(): void {
        const [options] = readOptions<readonly [NameYourOpsOptions]>(context, [
          DEFAULT_NAME_YOUR_OPS_OPTIONS,
        ]);
        requireNameArgument = options.requireNameArgument;
      },
      Program(program: Node): void {
        names = coreNames(program);
      },
      CallExpression(node: Node): void {
        const build = asRecord(node);
        if (!isOpBuild(build, names)) return;
        const factory = build['callee'];
        if (!isRecord(factory) || coreExportOf(factory['callee'], names) !== 'op') return;
        const factoryArgs = factory['arguments'];
        const hasName = Array.isArray(factoryArgs) && factoryArgs.length > 0;
        const buildArgs = build['arguments'];
        const body: unknown = Array.isArray(buildArgs) ? buildArgs[0] : undefined;
        const bodyType = isRecord(body) ? body['type'] : undefined;
        const unnamed = requireNameArgument
          ? !hasName
          : !hasName &&
            (bodyType === 'ArrowFunctionExpression' ||
              (bodyType === 'FunctionExpression' && !isRecord((body as NodeRecord)['id'])));
        if (!unnamed) return;
        context.report({
          node: asNode(factory),
          messageId: 'unnamedOp',
          suggest: suggestionFor(build, factory, body),
        });
      },
    };
  },
});
