import type { Fixer, Node, Scope } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { declaredNames } from '../kit/emitted-names.ts';
import { RENAMED_API } from '../kit/renamed-api.ts';
import type { RenamedApi } from '../kit/renamed-api.ts';
import { listOf } from '../kit/node-guards.ts';
import { packageSource } from '../kit/package-source.ts';
import { messagesOf } from '../catalogue.ts';

type Edit = ReturnType<Fixer['replaceTextRange']>;

function nameOf(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined;
  return typeof value['name'] === 'string' ? value['name'] : undefined;
}

function sourceOf(declaration: NodeRecord): string | undefined {
  const source = declaration['source'];
  const value = isRecord(source) ? packageSource(source['value']) : undefined;
  return typeof value === 'string' ? value : undefined;
}

function rowFor(source: string | undefined, name: string | undefined): RenamedApi | undefined {
  return RENAMED_API.find((row) => row.module === source && row.from === name);
}

function statementsOf(program: Node): readonly NodeRecord[] {
  const body = asRecord(program)['body'];
  return listOf(body).filter(isRecord);
}

function specifiersOf(declaration: NodeRecord): readonly NodeRecord[] {
  const specifiers = declaration['specifiers'];
  return listOf(specifiers).filter(isRecord);
}

export const noRenamedApiRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-renamed-api',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [],
      docs: {
        description: 'Report a public name that has been renamed and rewrite it.',
      },
      messages: messagesOf('no-renamed-api'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      const report = (identifier: NodeRecord, row: RenamedApi, fixable: boolean): void => {
        const [start, end] = rangeOf(identifier);
        const fix = (fixer: Fixer): Edit => fixer.replaceTextRange([start, end], row.to);
        context.report({
          node: asNode(identifier),
          messageId: 'renamedApi',
          data: { from: row.from, to: row.to },
          ...(fixable ? { fix } : {}),
        });
      };

      const referencesTo = (
        moduleScope: Scope | undefined,
        local: string,
      ): readonly NodeRecord[] => {
        const variable = moduleScope?.set.get(local);
        if (variable === undefined) return [];
        return variable.references
          .map((reference) => asRecord(reference.identifier))
          .filter((identifier) => nameOf(identifier) === local);
      };

      const checkNamedImport = (
        specifier: NodeRecord,
        row: RenamedApi,
        fixable: boolean,
        moduleScope: Scope | undefined,
      ): void => {
        const imported = specifier['imported'];
        const local = specifier['local'];
        if (!isRecord(imported)) return;
        report(imported, row, fixable);
        const aliased = nameOf(local) !== row.from;
        if (aliased || !isRecord(local)) return;
        for (const identifier of referencesTo(moduleScope, row.from)) {
          if (rangeOf(identifier)[0] === rangeOf(imported)[0]) continue;
          report(identifier, row, fixable);
        }
      };

      const checkNamespace = (
        namespace: string,
        moduleScope: Scope | undefined,
        module: string,
        fixableFor: (row: RenamedApi) => boolean,
      ): void => {
        for (const identifier of referencesTo(moduleScope, namespace)) {
          const member = parentOf(identifier);
          if (!isRecord(member) || member['type'] !== 'MemberExpression') continue;
          if (member['object'] !== identifier || member['computed'] === true) continue;
          const property = member['property'];
          const row = rowFor(module, nameOf(property));
          if (row !== undefined && isRecord(property)) report(property, row, fixableFor(row));
        }
      };

      const checkReExport = (statement: NodeRecord, source: string): void => {
        for (const specifier of specifiersOf(statement)) {
          const local = specifier['local'];
          const row = rowFor(source, nameOf(local));
          if (row !== undefined && isRecord(local)) report(local, row, true);
        }
      };

      const checkImport = (
        statement: NodeRecord,
        source: string,
        moduleScope: Scope | undefined,
        fixableFor: (row: RenamedApi) => boolean,
      ): void => {
        for (const specifier of specifiersOf(statement)) {
          if (specifier['type'] === 'ImportNamespaceSpecifier') {
            const namespace = nameOf(specifier['local']);
            if (namespace !== undefined) checkNamespace(namespace, moduleScope, source, fixableFor);
            continue;
          }
          const row =
            specifier['type'] === 'ImportSpecifier'
              ? rowFor(source, nameOf(specifier['imported']))
              : undefined;
          if (row !== undefined) checkNamedImport(specifier, row, fixableFor(row), moduleScope);
        }
      };

      return {
        Program(program: Node): void {
          const declared = declaredNames(context.sourceCode);
          const moduleScope = context.sourceCode.scopeManager.scopes.find(
            (scope) => scope.type === 'module',
          );
          const fixableFor = (row: RenamedApi): boolean => !declared.has(row.to);
          for (const statement of statementsOf(program)) {
            const source = sourceOf(statement);
            if (source === undefined || !RENAMED_API.some((row) => row.module === source)) continue;
            if (statement['type'] === 'ExportNamedDeclaration') checkReExport(statement, source);
            else if (statement['type'] === 'ImportDeclaration') {
              checkImport(statement, source, moduleScope, fixableFor);
            }
          }
        },
      };
    },
  }),
);
