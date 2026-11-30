import { builtinModules } from 'node:module';
import type { Context, Node, Scope } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  coreMemberOf,
  coreNames,
  coreNamespaces,
  isFunctionNode,
  isOpBody,
} from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { importedNames, resolvesToImport } from '../kit/imports.ts';
import type { ImportedName } from '../kit/imports.ts';
import { messagesOf } from '../catalogue.ts';

/** Default of the `allow` option: no package is exempt. */
export const DEFAULT_ALLOW: readonly string[] = [];

/** Default of the `airlockDirs` option: directory names that mark a module of airlocks. */
export const DEFAULT_AIRLOCK_DIRS: readonly string[] = ['airlocks'];

interface RawCallOptions {
  readonly allow: readonly string[];
  readonly airlockDirs: readonly string[];
}

const BUILTINS: ReadonlySet<string> = new Set(
  builtinModules.map((name) => name.split('/')[0] ?? name),
);

const OWN_CODE_PREFIXES: readonly string[] = ['.', '#', '@/', '~/'];

/** Package name of a module specifier (`@scope/pkg/sub` -> `@scope/pkg`, `zod/v4` -> `zod`). */
export function packageOf(specifier: string): string {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? specifier);
}

/** True when the specifier names a package that this rule treats as third party. */
function isThirdParty(specifier: string, allow: readonly string[]): boolean {
  if (OWN_CODE_PREFIXES.some((prefix) => specifier.startsWith(prefix))) return false;
  if (specifier.startsWith('node:')) return false;
  const name = packageOf(specifier);
  if (BUILTINS.has(name)) return false;
  if (name === 'effect' || name.startsWith('@effect/') || name.startsWith('@better-effect/')) {
    return false;
  }
  return !allow.includes(name);
}

/** The constant name of a declarator `const x = airlock(...)`, or undefined. */
function airlockDeclaratorName(
  declarator: NodeRecord,
  names: CoreNames,
  namespaces: ReadonlySet<string>,
): string | undefined {
  const id = declarator['id'];
  const init = declarator['init'];
  const isAirlock =
    isRecord(id) &&
    id['type'] === 'Identifier' &&
    isRecord(init) &&
    init['type'] === 'CallExpression' &&
    coreMemberOf(init['callee'], names, namespaces) === 'airlock';
  return isAirlock ? String(id['name']) : undefined;
}

/** Names of the top-level constants initialised with a core `airlock(...)` call. */
function airlockConstants(
  program: Node,
  names: CoreNames,
  namespaces: ReadonlySet<string>,
): ReadonlySet<string> {
  const found = new Set<string>();
  const body = asRecord(program)['body'];
  for (const statement of Array.isArray(body) ? (body as readonly unknown[]) : []) {
    if (!isRecord(statement) || statement['type'] !== 'VariableDeclaration') continue;
    for (const declarator of statement['declarations'] as readonly NodeRecord[]) {
      const name = airlockDeclaratorName(declarator, names, namespaces);
      if (name !== undefined) found.add(name);
    }
  }
  return found;
}

/** Reports awaited or returned third-party calls inside an op body that skip an airlock. */
export const noRawThrowingCallRule: YagniRule = defineYagniRule({
  name: 'no-raw-throwing-call',
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: {
          allow: { type: 'array', items: { type: 'string' } },
          airlockDirs: { type: 'array', items: { type: 'string' } },
        },
        additionalProperties: false,
      },
    ],
    docs: {
      description: 'Report third-party calls in an op body that do not go through an airlock.',
    },
    messages: messagesOf('no-raw-throwing-call'),
  },
  defaultOptions: [{ allow: DEFAULT_ALLOW, airlockDirs: DEFAULT_AIRLOCK_DIRS }],
  createOnce: (context) => {
    let options: RawCallOptions = { allow: DEFAULT_ALLOW, airlockDirs: DEFAULT_AIRLOCK_DIRS };
    let names: CoreNames = new Map();
    let namespaces: ReadonlySet<string> = new Set();
    let imports: ReadonlyMap<string, ImportedName> = new Map();
    let wrappers: ReadonlySet<string> = new Set();

    const scopeOf = (node: NodeRecord): Scope | null =>
      context.sourceCode.getScope(
        node as unknown as Parameters<Context['sourceCode']['getScope']>[0],
      );

    const rootOf = (node: unknown): NodeRecord | undefined => {
      let current: unknown = node;
      while (isRecord(current)) {
        if (current['type'] === 'Identifier') return current;
        if (current['type'] === 'CallExpression') current = current['callee'];
        else if (current['type'] === 'MemberExpression') current = current['object'];
        else return undefined;
      }
      return undefined;
    };

    /** Name bound by an import (not shadowed) whose module satisfies `accept`. */
    const importedFrom = (
      identifier: NodeRecord | undefined,
      accept: (source: string) => boolean,
    ): boolean => {
      if (identifier === undefined) return false;
      const name = String(identifier['name']);
      const entry = imports.get(name);
      return (
        entry !== undefined && accept(entry.source) && resolvesToImport(scopeOf(identifier), name)
      );
    };

    const isAirlockDirModule = (source: string): boolean =>
      source.split('/').some((segment) => options.airlockDirs.includes(segment));

    /** True when `callee` is `airlock(...)`, a same-file airlock constant or an airlock imported from an airlocks folder. */
    const isAirlockCallee = (callee: NodeRecord): boolean => {
      if (callee['type'] === 'CallExpression') {
        return coreMemberOf(callee['callee'], names, namespaces) === 'airlock';
      }
      if (callee['type'] !== 'Identifier') return false;
      return wrappers.has(String(callee['name'])) || importedFrom(callee, isAirlockDirModule);
    };

    /** True when `fn` is the first argument of an airlock callee call. */
    const isAirlockCallback = (fn: NodeRecord): boolean => {
      const owner = parentOf(fn);
      const args = owner?.['arguments'];
      const callee = owner?.['callee'];
      return (
        owner?.['type'] === 'CallExpression' &&
        Array.isArray(args) &&
        args[0] === fn &&
        isRecord(callee) &&
        isAirlockCallee(callee)
      );
    };

    /** `inside`: the call is within an op body and not within an airlock callback. */
    const insideRawPlace = (call: NodeRecord): boolean => {
      let current = parentOf(call);
      while (current !== undefined) {
        if (isFunctionNode(current)) {
          if (isAirlockCallback(current)) return false;
          if (isOpBody(current, names)) return true;
        }
        current = parentOf(current);
      }
      return false;
    };

    /** The call's result is awaited, returned, or the expression body of an arrow function. */
    const isConsumed = (call: NodeRecord): boolean => {
      const parent = parentOf(call);
      if (parent === undefined) return false;
      if (parent['type'] === 'AwaitExpression' || parent['type'] === 'ReturnStatement') {
        return parent['argument'] === call;
      }
      return parent['type'] === 'ArrowFunctionExpression' && parent['body'] === call;
    };

    return {
      before(): void {
        const [given] = readOptions<readonly [RawCallOptions]>(context, [
          { allow: DEFAULT_ALLOW, airlockDirs: DEFAULT_AIRLOCK_DIRS },
        ]);
        options = given;
      },
      Program(program: Node): void {
        names = coreNames(program);
        namespaces = coreNamespaces(program);
        imports = importedNames(program);
        wrappers = airlockConstants(program, names, namespaces);
      },
      CallExpression(node: Node): void {
        const call = asRecord(node);
        if (!isConsumed(call)) return;
        const thirdParty = importedFrom(rootOf(call['callee']), (source) =>
          isThirdParty(source, options.allow),
        );
        if (thirdParty && insideRawPlace(call)) {
          context.report({ node: asNode(call), messageId: 'rawThrowingCall' });
        }
      },
    };
  },
});
