import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { join } from 'node:path';
import ts from 'typescript';
import type { Ports } from '../ports.ts';
import { textReadOf } from '../project.ts';
import type { CheckFinding } from '../types.ts';

export const REMOVED_EXPORTS: ReadonlyMap<string, string> = new Map([
  ['runOrThrow', 'Write `unwrap(await run(op))` instead.'],
  ['fromPromise', 'Wrap the promise call in an airlock instead.'],
  ['deferred', 'Use a plain promise instead (`Promise.withResolvers()`).'],
]);

export const REMOVED_PACKAGES: Readonly<RegExp> = Object.freeze(
  /^@better-effect\/(?:codemod(?:\/|$)|adapter-)/,
);

const OUR_SCOPE = '@better-effect/';

interface Use {
  readonly node: ts.Node;
  readonly message: string;
}

function removedExport(node: ts.Node, name: string): readonly Use[] {
  const instead = REMOVED_EXPORTS.get(name);
  return instead === undefined ? [] : [{ node, message: `\`${name}\` was removed. ${instead}` }];
}

function namedElements(
  statement: ts.ImportDeclaration | ts.ExportDeclaration,
): readonly (ts.ImportSpecifier | ts.ExportSpecifier)[] {
  const bindings = ts.isImportDeclaration(statement)
    ? statement.importClause?.namedBindings
    : statement.exportClause;
  if (bindings === undefined) return [];
  return ts.isNamedImports(bindings) || ts.isNamedExports(bindings) ? [...bindings.elements] : [];
}

function declarationUses(statement: ts.Statement): readonly Use[] {
  if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) return [];
  const from = statement.moduleSpecifier;
  if (from === undefined || !ts.isStringLiteral(from)) return [];
  if (REMOVED_PACKAGES.test(from.text)) {
    const message = `\`${from.text}\` was removed. Delete the import and use the replacement named in the migration guide.`;
    return [{ node: statement, message }];
  }
  if (!from.text.startsWith(OUR_SCOPE)) return [];
  return namedElements(statement).flatMap((element) =>
    removedExport(element, (element.propertyName ?? element.name).text),
  );
}

function namespaceOf(statement: ts.Statement): string | undefined {
  if (!ts.isImportDeclaration(statement)) return undefined;
  const from = statement.moduleSpecifier;
  if (!ts.isStringLiteral(from) || !from.text.startsWith(OUR_SCOPE)) return undefined;
  const bindings = statement.importClause?.namedBindings;
  return bindings !== undefined && ts.isNamespaceImport(bindings) ? bindings.name.text : undefined;
}

function memberUses(node: ts.Node, namespaces: ReadonlySet<string>): readonly Use[] {
  const own =
    ts.isPropertyAccessExpression(node) &&
    ts.isIdentifier(node.expression) &&
    namespaces.has(node.expression.text)
      ? removedExport(node, node.name.text)
      : [];
  const found = [...own];
  ts.forEachChild(node, (child) => {
    found.push(...memberUses(child, namespaces));
  });
  return found;
}

function isParsable(file: string, text: string): boolean {
  const { diagnostics } = ts.transpileModule(text, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ESNext, isolatedModules: true },
  });
  return diagnostics?.length === 0;
}

function findingsIn(file: string, text: string): readonly CheckFinding[] {
  if (!text.includes(OUR_SCOPE) || !isParsable(file, text)) return [];
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const namespaces = new Set(
    source.statements.map(namespaceOf).filter((name) => name !== undefined),
  );
  const uses = [
    ...source.statements.flatMap(declarationUses),
    ...(namespaces.size === 0 ? [] : memberUses(source, namespaces)),
  ];
  return uses.map(({ node, message }) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    return { rule: 'CK-12', file, line: line + 1, message };
  });
}

export const removedExportFindings = (
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Op<readonly CheckFinding[]> =>
  op('removedExportFindings')(async (ctx): Promise<readonly CheckFinding[]> => {
    const found: CheckFinding[] = [];
    for (const file of files) {
      const { text } = await ctx.use(textReadOf(ports, join(cwd, file)));
      if (typeof text === 'string') found.push(...findingsIn(file, text));
    }
    return found;
  });
