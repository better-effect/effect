import { isArray } from '@better-effect/kernel/guards';
import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  beCallee,
  betterEffectNames,
  betterEffectNamespaces,
} from '../kit/better-effect-imports.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { importedNames } from '../kit/imports.ts';
import { wireMapOf, unannotatedParams } from './no-unannotated-factory/factories.ts';

/** Name of the deps type the suggestion anchors a `wire` map to. */
export const DEFAULT_DEPS_TYPE_NAME = 'AppDeps';

/** Options of `no-unannotated-factory`. */
export interface NoUnannotatedFactoryOptions {
  /** Name of the deps type the suggestion uses in `satisfies Factories<...>`. */
  readonly depsTypeName?: string;
}

/** Reports a `wire` factory that reads its deps without a type anchor . */
export const noUnannotatedFactoryRule: YagniRule = defineYagniRule({
  name: 'no-unannotated-factory',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { depsTypeName: { type: 'string', minLength: 1 } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report a wire factory that reads its deps without a type annotation.' },
    messages: {
      unannotatedFactory:
        'A `wire` factory reads its deps without a type annotation, so the compiler cannot infer the chain. Fix: Add `satisfies Factories<AppDeps>` to the map',
      addSatisfies:
        'The map has no type that anchors inference of its factories. Fix: Add `satisfies Factories<AppDeps>` after the map',
    },
  },
  defaultOptions: [{ depsTypeName: DEFAULT_DEPS_TYPE_NAME }],
  createOnce: (context) => {
    let depsTypeName = DEFAULT_DEPS_TYPE_NAME;
    return {
      before(): void {
        const [options] = readOptions<readonly [NoUnannotatedFactoryOptions]>(context, [
          { depsTypeName: DEFAULT_DEPS_TYPE_NAME },
        ]);
        depsTypeName = options.depsTypeName ?? DEFAULT_DEPS_TYPE_NAME;
      },
      Program(program: Node): void {
        const names = betterEffectNames(program);
        const namespaces = betterEffectNamespaces(program);
        const factoriesLocal = [...importedNames(program)].find(
          ([, entry]) => entry.source === '@better-effect/wire' && entry.imported === 'Factories',
        )?.[0];
        const declared = declaresType(asRecord(program), depsTypeName);
        const walk = (node: NodeRecord): void => {
          const map = wireMapOf(node, (callee) => {
            const found = beCallee(callee, names, namespaces);
            return found?.pkg === 'wire' && found.name === 'wire';
          });
          if (map !== undefined) {
            const anchored = declared && factoriesLocal !== undefined;
            for (const param of unannotatedParams(map, context)) {
              context.report({
                node: asNode(param),
                messageId: 'unannotatedFactory',
                ...(anchored
                  ? {
                      suggest: [
                        {
                          messageId: 'addSatisfies',
                          fix: (fixer: Fixer) =>
                            fixer.insertTextAfterRange(
                              [rangeOf(map)[0], rangeOf(map)[1]],
                              ` satisfies ${factoriesLocal}<${depsTypeName}>`,
                            ),
                        },
                      ],
                    }
                  : {}),
              });
            }
          }
          for (const child of childNodes(node)) walk(child);
        };
        walk(asRecord(program));
      },
    };
  },
});

/** True when the program declares a `type` alias or `interface` with this name at its top level. */
function declaresType(program: NodeRecord, name: string): boolean {
  const body = program['body'];
  if (!isArray(body)) return false;
  return body.some((statement) => {
    if (!isRecord(statement)) return false;
    const declaration =
      statement['type'] === 'ExportNamedDeclaration' ? statement['declaration'] : statement;
    if (!isRecord(declaration)) return false;
    if (
      declaration['type'] !== 'TSTypeAliasDeclaration' &&
      declaration['type'] !== 'TSInterfaceDeclaration'
    ) {
      return false;
    }
    const id = declaration['id'];
    return isRecord(id) && id['name'] === name;
  });
}
