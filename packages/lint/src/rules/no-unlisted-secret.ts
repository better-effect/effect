import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { betterEffectNames, betterEffectNamespaces, isBeCall } from '../kit/be-imports.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { discoverSecrets } from './no-unlisted-secret/discover.ts';
import type { DiscoverContext, FoundSecret } from './no-unlisted-secret/discover.ts';
import { editFor, isListed, readListing } from './no-unlisted-secret/listing.ts';

function topLevelConstants(program: Node): ReadonlyMap<string, NodeRecord> {
  const constants = new Map<string, NodeRecord>();
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return constants;
  for (const statement of body as readonly unknown[]) {
    if (!isRecord(statement)) continue;
    const declaration =
      statement['type'] === 'ExportNamedDeclaration' ? statement['declaration'] : statement;
    if (!isRecord(declaration) || declaration['type'] !== 'VariableDeclaration') continue;
    if (declaration['kind'] !== 'const' || !Array.isArray(declaration['declarations'])) continue;
    for (const declarator of declaration['declarations'] as readonly unknown[]) {
      if (!isRecord(declarator)) continue;
      const id = declarator['id'];
      const init = declarator['init'];
      if (isRecord(id) && id['type'] === 'Identifier' && isRecord(init)) {
        constants.set(String(id['name']), init);
      }
    }
  }
  return constants;
}

/** Reports a secret wrapped in a config schema whose path is not in the `secrets` option of `config(...)`. */
export const noUnlistedSecretRule: YagniRule = defineYagniRule({
  name: 'no-unlisted-secret',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Report a wrapped config secret whose path is not listed in `secrets`.',
    },
    messages: {
      unlistedSecret:
        'The secret at `{{path}}` is wrapped in the schema but its path is not in `secrets`, so validator messages may echo it. Fix: add the path to `config(..., { secrets })`.',
      addSecretPath:
        'The path `{{path}}` is missing from the `secrets` option. Fix: add it to `secrets`.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let discover: DiscoverContext | undefined;

    return {
      before(): void {
        discover = undefined;
      },
      Program(program: Node): void {
        discover = {
          names: betterEffectNames(program),
          namespaces: betterEffectNamespaces(program),
          constants: topLevelConstants(program),
        };
      },
      CallExpression(node: Node): void {
        if (discover === undefined) return;
        const call = asRecord(node);
        if (!isBeCall(call, discover.names, discover.namespaces, 'config', 'config')) return;
        const args = call['arguments'];
        let schema: unknown = Array.isArray(args) ? (args as readonly unknown[])[0] : undefined;
        if (isRecord(schema) && schema['type'] === 'Identifier') {
          schema = discover.constants.get(String(schema['name']));
        }
        const found: FoundSecret[] = [];
        discoverSecrets(schema, [], undefined, discover, found);
        const listing = readListing(call);
        for (const secret of found) {
          if (isListed(listing, secret.path)) continue;
          const path = secret.path.join('.');
          const edit = editFor(listing, secret.path);
          context.report({
            node: asNode(secret.property),
            messageId: 'unlistedSecret',
            data: { path },
            ...(edit === undefined
              ? {}
              : {
                  suggest: [
                    {
                      messageId: 'addSecretPath',
                      data: { path },
                      fix: (fixer) =>
                        fixer.replaceTextRange([edit.range[0], edit.range[1]], edit.text),
                    },
                  ],
                }),
          });
        }
      },
    };
  },
});
