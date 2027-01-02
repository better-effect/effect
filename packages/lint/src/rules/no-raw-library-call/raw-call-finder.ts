import { builtinModules } from 'node:module';
import type { Context, Node } from '@oxlint/plugins';
import { asRecord, isRecord, parentOf, rootIdentifier } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import {
  createCoreImports,
  isAirlockSyncCallback,
  isFunctionNode,
  isOpBody,
} from '../../kit/core-ops.ts';
import { DEFAULT_EDGE_DIRS } from '../../kit/edges.ts';
import { importedNames, resolvesToImport, scopeOf } from '../../kit/imports.ts';
import type { ImportedName } from '../../kit/imports.ts';
import { rulesOutThen } from '../../kit/rules-out-then.ts';
import { getTypedServices } from '../../kit/typed.ts';
import type { TypedServices } from '../../kit/typed.ts';

export const DEFAULT_ALLOW: readonly string[] = Object.freeze([]);

export const DEFAULT_AIRLOCK_DIRS: readonly string[] = DEFAULT_EDGE_DIRS;

export interface RawCallOptions {
  readonly allow: readonly string[];
  readonly airlockDirs: readonly string[];
}

export const DEFAULT_RAW_CALL_OPTIONS: RawCallOptions = Object.freeze({
  allow: DEFAULT_ALLOW,
  airlockDirs: DEFAULT_AIRLOCK_DIRS,
});

export const RAW_CALL_OPTIONS_SCHEMA = Object.freeze({
  type: 'object',
  properties: Object.freeze({
    allow: Object.freeze({
      type: 'array',
      items: Object.freeze({ type: 'string' } as const),
    } as const),
    airlockDirs: Object.freeze({
      type: 'array',
      items: Object.freeze({ type: 'string' } as const),
    } as const),
  }),
  additionalProperties: false,
} as const);

export interface RawCallFinder {
  readonly configure: (given: Partial<RawCallOptions>) => void;
  readonly read: (program: Node) => void;
  readonly reports: (node: Node) => boolean;
}

const BUILTINS: readonly string[] = Object.freeze(
  builtinModules.map((name) => name.split('/')[0] ?? name),
);

const OWN_CODE_PREFIXES: readonly string[] = Object.freeze(['.', '#', '@/', '~/']);

function packageOf(specifier: string): string {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? specifier);
}

function isThirdParty(specifier: string, allow: readonly string[]): boolean {
  if (OWN_CODE_PREFIXES.some((prefix) => specifier.startsWith(prefix))) return false;
  if (specifier.startsWith('node:')) return false;
  const name = packageOf(specifier);
  if (BUILTINS.includes(name)) return false;
  if (name === 'effect' || name.startsWith('@effect/') || name.startsWith('@better-effect/')) {
    return false;
  }
  return !allow.includes(name);
}

export function createRawCallFinder(context: Context): RawCallFinder {
  let options: RawCallOptions = DEFAULT_RAW_CALL_OPTIONS;
  const core = createCoreImports(context);
  let imports: ReadonlyMap<string, ImportedName> = new Map();
  let services: TypedServices | undefined;

  const importedFrom = (
    identifier: NodeRecord | undefined,
    accept: (source: string) => boolean,
  ): boolean => {
    if (identifier === undefined) return false;
    const name = String(identifier['name']);
    const entry = imports.get(name);
    return (
      entry !== undefined &&
      accept(entry.source) &&
      resolvesToImport(scopeOf(context, identifier), name)
    );
  };

  const isAirlockDirModule = (source: string): boolean =>
    source.split('/').some((segment) => options.airlockDirs.includes(segment));

  const isAirlockCallee = (callee: NodeRecord): boolean =>
    core.isLocalAirlock(callee) ||
    (callee['type'] === 'Identifier' && importedFrom(callee, isAirlockDirModule));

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

  const insideRawPlace = (call: NodeRecord): boolean => {
    let current = parentOf(call);
    while (current !== undefined) {
      if (isFunctionNode(current)) {
        if (isAirlockCallback(current)) return false;
        if (isAirlockSyncCallback(context.sourceCode, current, core.names())) return false;
        if (isOpBody(current, core.names())) return true;
      }
      current = parentOf(current);
    }
    return false;
  };

  const isConsumed = (call: NodeRecord): boolean => {
    const parent = parentOf(call);
    if (parent === undefined) return false;
    if (parent['type'] === 'AwaitExpression' || parent['type'] === 'ReturnStatement') {
      return parent['argument'] === call;
    }
    return parent['type'] === 'ArrowFunctionExpression' && parent['body'] === call;
  };

  return Object.freeze({
    configure: (given: Partial<RawCallOptions>): void => {
      options = { ...DEFAULT_RAW_CALL_OPTIONS, ...given };
    },
    read: (program: Node): void => {
      core.read(program);
      imports = importedNames(program);
      services = getTypedServices(context);
    },
    reports: (node: Node): boolean => {
      const call = asRecord(node);
      if (!isConsumed(call)) return false;
      const thirdParty = importedFrom(rootIdentifier(call['callee']), (source) =>
        isThirdParty(source, options.allow),
      );
      if (!thirdParty || !insideRawPlace(call)) return false;
      return services === undefined || !rulesOutThen(services, node);
    },
  });
}
