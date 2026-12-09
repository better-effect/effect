import type { Context, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { coreNames, opBodyAt } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { scopeOf } from '../kit/imports.ts';
import { importRemoval } from './no-platform-duplicate/edits.ts';
import { DEFAULT_PAIRS, FIX_ARITY, OP_ONLY_PAIRS, pairKey } from './no-platform-duplicate/pairs.ts';
import { messagesOf } from '../catalogue.ts';

/** One known library function that the platform already provides. */
export interface PlatformPair {
  /** Module the function is imported from. */
  readonly module: string;
  /** Imported name, or `default` for a default import. */
  readonly name: string;
  /** What to use instead. */
  readonly platform: string;
  /** True when a call can be rewritten 1:1. */
  readonly fixable: boolean;
}

/** Extra pairs added to the default table; empty by default. */
export const DEFAULT_EXTRA_PAIRS: readonly PlatformPair[] = Object.freeze([]);

/** Options of `no-platform-duplicate`. */
export interface NoPlatformDuplicateOptions {
  /** Extra known pairs; an entry for the same module and name replaces the default one. */
  readonly pairs: readonly PlatformPair[];
}

/** Default options (stub: the visitor is empty until GREEN, T-979). */
export const DEFAULT_NO_PLATFORM_DUPLICATE_OPTIONS: NoPlatformDuplicateOptions = Object.freeze({
  pairs: DEFAULT_EXTRA_PAIRS,
});

/** Reports an import of a library function that the platform (or core) already provides. */
export const noPlatformDuplicateRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-platform-duplicate',
    meta: {
      type: 'suggestion',
      fixable: 'code',
      schema: [
        {
          type: 'object',
          properties: {
            pairs: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  module: { type: 'string' },
                  name: { type: 'string' },
                  platform: { type: 'string' },
                  fixable: { type: 'boolean' },
                },
                required: ['module', 'name', 'platform', 'fixable'],
                additionalProperties: false,
              },
            },
          },
          additionalProperties: false,
        },
      ],
      docs: { description: 'Report a library function the platform already provides.' },
      messages: messagesOf('no-platform-duplicate'),
    },
    defaultOptions: [DEFAULT_NO_PLATFORM_DUPLICATE_OPTIONS],
    createOnce: (context) => {
      let table: ReadonlyMap<string, PlatformPair & { readonly extra: boolean }> = new Map();
      let core: CoreNames = new Map();

      /** True when the first identifier of `platform` is bound by a non-global scope at `node`. */
      const shadowed = (node: NodeRecord, platform: string): boolean => {
        const first = /^[A-Za-z_$][\w$]*/.exec(platform)?.[0];
        let scope = scopeOf(context, node);
        while (scope !== null) {
          if (scope.type !== 'global' && scope.set.has(first ?? '')) return true;
          scope = scope.upper;
        }
        return false;
      };

      const isCallOf = (identifier: NodeRecord): NodeRecord | undefined => {
        const parent = parentOf(identifier);
        return parent?.['type'] === 'CallExpression' && parent['callee'] === identifier
          ? parent
          : undefined;
      };

      /** Imported name of a value specifier, or undefined for namespace and other specifier kinds. */
      const importedNameOf = (specifier: NodeRecord): string | undefined => {
        if (specifier['type'] === 'ImportDefaultSpecifier') return 'default';
        if (specifier['type'] !== 'ImportSpecifier') return undefined;
        const imported = specifier['imported'] as NodeRecord;
        return String(imported['name'] ?? imported['value']);
      };

      interface Usage {
        readonly declaration: NodeRecord;
        readonly specifier: NodeRecord;
        readonly key: string;
        readonly pair: PlatformPair & { readonly extra: boolean };
        readonly references: readonly NodeRecord[];
        readonly data: {
          readonly name: string;
          readonly module: string;
          readonly platform: string;
        };
      }

      const reportUnfixable = (usage: Usage): void => {
        const { specifier, key, pair, references, data } = usage;
        if (!pair.extra && OP_ONLY_PAIRS.has(key)) {
          for (const id of references) {
            const call = isCallOf(id);
            if (call !== undefined && opBodyAt(call, core) !== undefined) {
              context.report({ node: asNode(call), messageId: 'platformDuplicate', data });
            }
          }
        } else if (references.length > 0) {
          context.report({ node: asNode(specifier), messageId: 'platformDuplicate', data });
        }
      };

      const reportFixable = (usage: Usage): void => {
        const { declaration, specifier, key, pair, references, data } = usage;
        const arity = pair.extra ? undefined : FIX_ARITY.get(key);
        const calls = references.flatMap((id) => {
          const call = isCallOf(id);
          return call === undefined ? [] : [call];
        });
        const safe = calls.filter(
          (call) =>
            (arity === undefined || (call['arguments'] as readonly unknown[]).length === arity) &&
            !shadowed(call, pair.platform),
        );
        const removable = references.length === safe.length;
        const fix = (
          fixer: Parameters<NonNullable<Parameters<Context['report']>[0]['fix']>>[0],
        ) => {
          const edits = safe.map((call) =>
            fixer.replaceTextRange(
              rangeOf(call['callee'] as NodeRecord) as [number, number],
              pair.platform,
            ),
          );
          if (removable) {
            const range = importRemoval(declaration, specifier, context.sourceCode.text);
            edits.push(fixer.removeRange([range[0], range[1]]));
          }
          return edits;
        };
        for (const call of calls) {
          context.report({
            node: asNode(call),
            messageId: 'platformDuplicate',
            data,
            ...(safe.includes(call) ? { fix } : {}),
          });
        }
      };

      const handleSpecifier = (
        declaration: NodeRecord,
        specifier: NodeRecord,
        source: string,
      ): void => {
        if (specifier['importKind'] === 'type') return;
        const name = importedNameOf(specifier);
        if (name === undefined) return;
        const key = pairKey(source, name);
        const pair = table.get(key);
        if (pair === undefined) return;
        const variable = context.sourceCode.getDeclaredVariables(
          specifier as unknown as Parameters<Context['sourceCode']['getDeclaredVariables']>[0],
        )[0];
        if (variable === undefined) return;
        const usage: Usage = {
          declaration,
          specifier,
          key,
          pair,
          references: variable.references.map((r) => r.identifier as unknown as NodeRecord),
          data: {
            name: String((specifier['local'] as NodeRecord)['name']),
            module: source,
            platform: pair.platform,
          },
        };
        if (pair.fixable) reportFixable(usage);
        else reportUnfixable(usage);
      };

      const handle = (declaration: NodeRecord): void => {
        const source = (declaration['source'] as NodeRecord)['value'];
        if (typeof source !== 'string' || declaration['importKind'] === 'type') return;
        for (const specifier of declaration['specifiers'] as readonly NodeRecord[]) {
          handleSpecifier(declaration, specifier, source);
        }
      };

      return {
        before(): void {
          const [options] = readOptions<readonly [NoPlatformDuplicateOptions]>(context, [
            DEFAULT_NO_PLATFORM_DUPLICATE_OPTIONS,
          ]);
          const merged = new Map<string, PlatformPair & { readonly extra: boolean }>();
          for (const pair of DEFAULT_PAIRS) {
            merged.set(pairKey(pair.module, pair.name), { ...pair, extra: false });
          }
          for (const pair of options.pairs) {
            merged.set(pairKey(pair.module, pair.name), { ...pair, extra: true });
          }
          table = merged;
          core = new Map();
        },
        Program(program: Node): void {
          core = coreNames(program);
          const body = asRecord(program)['body'];
          if (!Array.isArray(body)) return;
          for (const statement of body as readonly unknown[]) {
            if (isRecord(statement) && statement['type'] === 'ImportDeclaration') handle(statement);
          }
        },
      };
    },
  }),
);
