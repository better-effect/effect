import { builtinModules } from 'node:module';
import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, nodesOf, parentOf, rootIdentifier } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { createCoreImports, isFunctionNode, isOpBody } from '../kit/core-ops.ts';
import type { CoreImports } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { importedNames, resolvesToImport, scopeOf } from '../kit/imports.ts';
import type { ImportedName } from '../kit/imports.ts';
import { rulesOutThen } from '../kit/rules-out-then.ts';
import { getTypedServices } from '../kit/typed.ts';
import type { TypedServices } from '../kit/typed.ts';
import { withEslintCreate } from '../kit/with-eslint-create.ts';
import { messagesOf } from '../catalogue.ts';

export const DEFAULT_ALLOW: readonly string[] = Object.freeze([]);

export const DEFAULT_AIRLOCK_DIRS: readonly string[] = Object.freeze(['airlocks']);

interface RawCallOptions {
  readonly allow: readonly string[];
  readonly airlockDirs: readonly string[];
}

const BUILTINS: readonly string[] = Object.freeze(
  builtinModules.map((name) => name.split('/')[0] ?? name),
);

const OWN_CODE_PREFIXES: readonly string[] = Object.freeze(['.', '#', '@/', '~/']);

export function packageOf(specifier: string): string {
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

function airlockDeclaratorName(declarator: NodeRecord, core: CoreImports): string | undefined {
  const id = declarator['id'];
  const init = declarator['init'];
  const isAirlock =
    isRecord(id) &&
    id['type'] === 'Identifier' &&
    isRecord(init) &&
    init['type'] === 'CallExpression' &&
    core.memberOf(init['callee']) === 'airlock';
  return isAirlock ? String(id['name']) : undefined;
}

function airlockConstants(program: Node, core: CoreImports): ReadonlySet<string> {
  const found = new Set<string>();
  for (const statement of nodesOf(asRecord(program)['body'])) {
    if (statement['type'] !== 'VariableDeclaration') continue;
    for (const declarator of nodesOf(statement['declarations'])) {
      const name = airlockDeclaratorName(declarator, core);
      if (name !== undefined) found.add(name);
    }
  }
  return found;
}

const createNoRawLibraryCallRule = (): YagniRule =>
  defineYagniRule({
    name: 'no-raw-library-call',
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
        description: 'Report awaited npm promises in an op body that do not go through an airlock.',
      },
      messages: messagesOf('no-raw-library-call'),
    },
    defaultOptions: [{ allow: DEFAULT_ALLOW, airlockDirs: DEFAULT_AIRLOCK_DIRS }],
    createOnce: (context) => {
      let options: RawCallOptions = { allow: DEFAULT_ALLOW, airlockDirs: DEFAULT_AIRLOCK_DIRS };
      const core = createCoreImports(context);
      let imports: ReadonlyMap<string, ImportedName> = new Map();
      let wrappers: ReadonlySet<string> = new Set();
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
        core.isLocalAirlock(callee, wrappers) ||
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

      return {
        before(): void {
          const [given] = readOptions<readonly [RawCallOptions]>(context, [
            { allow: DEFAULT_ALLOW, airlockDirs: DEFAULT_AIRLOCK_DIRS },
          ]);
          options = given;
        },
        Program(program: Node): void {
          core.read(program);
          imports = importedNames(program);
          wrappers = airlockConstants(program, core);
          services = getTypedServices(context);
        },
        CallExpression(node: Node): void {
          const call = asRecord(node);
          if (!isConsumed(call)) return;
          const thirdParty = importedFrom(rootIdentifier(call['callee']), (source) =>
            isThirdParty(source, options.allow),
          );
          if (!thirdParty || !insideRawPlace(call)) return;
          if (services === undefined || !rulesOutThen(services, node)) {
            context.report({ node: asNode(call), messageId: 'rawLibraryCall' });
          }
        },
      };
    },
  });

export const noRawLibraryCallRule: YagniRule = Object.freeze(
  withEslintCreate('no-raw-library-call', createNoRawLibraryCallRule()),
);
