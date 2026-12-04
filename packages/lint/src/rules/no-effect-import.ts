import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, stringTextOf } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

/** Default of the `aliases` option: no extra specifier is treated as Effect. */
export const DEFAULT_ALIASES: readonly string[] = Object.freeze([]);

const REGISTRY_PREFIXES: readonly string[] = Object.freeze(['npm:', 'jsr:']);

function withoutRegistry(specifier: string): string {
  const prefix = REGISTRY_PREFIXES.find((candidate) => specifier.startsWith(candidate));
  return prefix === undefined ? specifier : specifier.slice(prefix.length);
}

/** Package part of a registry specifier: strips an `@<range>` that follows the package name. */
function withoutRange(specifier: string): string {
  const scoped = specifier.startsWith('@');
  const slash = scoped ? specifier.indexOf('/') : -1;
  const nameStart = scoped ? slash + 1 : 0;
  if (scoped && slash < 0) return specifier;
  const at = specifier.indexOf('@', nameStart);
  if (at < 0) return specifier;
  const tail = specifier.indexOf('/', at);
  return specifier.slice(0, at) + (tail < 0 ? '' : specifier.slice(tail));
}

function matchesRoot(specifier: string, root: string): boolean {
  return specifier === root || specifier.startsWith(`${root}/`);
}

/** True when the specifier names Effect: `effect`, `effect/*`, `@effect/*`, their registry forms, or an alias. */
export function isEffectSpecifier(specifier: string, aliases: readonly string[]): boolean {
  if (aliases.some((alias) => matchesRoot(specifier, alias))) return true;
  const registry = REGISTRY_PREFIXES.some((prefix) => specifier.startsWith(prefix));
  const bare = registry ? withoutRange(withoutRegistry(specifier)) : specifier;
  return matchesRoot(bare, 'effect') || bare.startsWith('@effect/');
}

/** Specifier node of a type-position `import('x')`, whose argument is wrapped in a literal type. */
function importTypeSource(node: Node): unknown {
  const record = asRecord(node);
  const argument = record['argument'] ?? record['source'];
  return isRecord(argument) && argument['type'] === 'TSLiteralType'
    ? argument['literal']
    : argument;
}

/** Reports every way a file can still import Effect. */
export const noEffectImportRule: YagniRule = defineYagniRule({
  name: 'no-effect-import',
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: { aliases: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report every way a file can still import Effect.' },
    messages: messagesOf('no-effect-import'),
  },
  defaultOptions: [{ aliases: DEFAULT_ALIASES }],
  createOnce: (context) => {
    let aliases: readonly string[] = DEFAULT_ALIASES;

    const check = (specifierNode: unknown): void => {
      const source = stringTextOf(specifierNode);
      if (source === undefined || !isRecord(specifierNode)) return;
      if (!isEffectSpecifier(source, aliases)) return;
      context.report({ node: asNode(specifierNode), messageId: 'effectImport', data: { source } });
    };
    const fromSource = (node: Node): void => {
      check(asRecord(node)['source']);
    };

    return {
      before(): void {
        const [options] = readOptions<readonly [{ readonly aliases: readonly string[] }]>(context, [
          { aliases: DEFAULT_ALIASES },
        ]);
        aliases = options.aliases;
      },
      ImportDeclaration: fromSource,
      ExportNamedDeclaration: fromSource,
      ExportAllDeclaration: fromSource,
      ImportExpression: fromSource,
      TSImportType: (node: Node): void => {
        check(importTypeSource(node));
      },
      TSExternalModuleReference: (node: Node): void => {
        check(asRecord(node)['expression']);
      },
      CallExpression(node: Node): void {
        const record = asRecord(node);
        const callee = record['callee'];
        const args = record['arguments'];
        if (!isRecord(callee) || callee['type'] !== 'Identifier' || callee['name'] !== 'require')
          return;
        if (Array.isArray(args) && args.length > 0) check(args[0]);
      },
    };
  },
});
