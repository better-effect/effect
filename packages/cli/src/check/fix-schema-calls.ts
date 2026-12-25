import ts from 'typescript';
import { posix } from 'node:path';
import type { FileEdit, FixGenerator } from './fix.ts';
import {
  LEFT_SCHEMA_NOT_PLAIN,
  LEFT_SCHEMA_TARGET_EXISTS,
  LEFT_SCHEMA_TARGET_NOT_SELECTED,
  LEFT_SCHEMA_TYPE_CHECK,
  SUGGEST_EXTRACT_RULE,
  applyEdits,
  testFilesOf,
} from './fix-sites.ts';
import { errorsOf, programOf, sameErrors } from './fix-type-check.ts';

export const SCHEMA_LIBRARIES: readonly string[] = Object.freeze([
  'zod',
  'zod/mini',
  'zod/v4',
  'zod/v4-mini',
  'valibot',
]);
export const MIN_SCHEMA_REPEATS = 3;

interface Site {
  readonly file: string;
  readonly line: number;
  readonly callee: string;
  readonly position: number;
}

interface FileInfo {
  readonly text: string;
  readonly source: ts.SourceFile;
  readonly import: ts.ImportDeclaration;
  readonly imported: string;
  readonly variables: readonly ts.VariableDeclaration[];
  readonly calls: readonly Site[];
}

const chain = (node: ts.Expression): string | undefined => {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) {
    const root = chain(node.expression);
    return root === undefined ? undefined : `${root}.${node.name.text}`;
  }
  return undefined;
};

function parse(file: string, text: string): FileInfo | undefined {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const imports = source.statements.filter(
    (statement): statement is ts.ImportDeclaration =>
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      SCHEMA_LIBRARIES.includes(statement.moduleSpecifier.text),
  );
  const declaration = imports.find(
    (entry) =>
      entry.importClause?.namedBindings !== undefined &&
      ts.isNamedImports(entry.importClause.namedBindings),
  );
  if (
    declaration === undefined ||
    declaration.importClause?.namedBindings === undefined ||
    !ts.isNamedImports(declaration.importClause.namedBindings)
  )
    return undefined;
  const [specifier] = declaration.importClause.namedBindings.elements;
  if (specifier === undefined || specifier.propertyName !== undefined) return undefined;
  const imported = specifier.name.text;
  const variables = source.statements.flatMap((statement) => {
    if (
      !ts.isVariableStatement(statement) ||
      !statement.declarationList.flags ||
      (statement.declarationList.flags & ts.NodeFlags.Const) === 0
    )
      return [];
    return statement.declarationList.declarations.filter(
      (item) =>
        ts.isIdentifier(item.name) && item.type === undefined && item.initializer !== undefined,
    );
  });
  const calls: Site[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const name = chain(node.expression);
      if (name?.startsWith(`${imported}.`))
        calls.push({
          file,
          line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
          callee: name,
          position: node.getStart(source),
        });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { text, source, import: declaration, imported, variables, calls };
}

function plain(node: ts.Expression, imported: string): boolean {
  if (ts.isCallExpression(node))
    return (
      chain(node.expression)?.startsWith(`${imported}.`) === true &&
      node.arguments.every(
        (argument) =>
          ts.isStringLiteral(argument) ||
          ts.isNumericLiteral(argument) ||
          ts.isBooleanLiteral(argument),
      )
    );
  if (ts.isPropertyAccessExpression(node)) return plain(node.expression, imported);
  if (ts.isIdentifier(node)) return node.text === imported;
  if (ts.isStringLiteral(node) || ts.isNumericLiteral(node) || ts.isBooleanLiteral(node))
    return true;
  return false;
}

function relImport(file: string): string {
  const parts = file.split('/');
  const index = parts.findIndex(
    (part) => part === 'test' || part === 'tests' || part === '__tests__',
  );
  const root = index < 0 ? posix.dirname(file) : parts.slice(0, index + 1).join('/');
  const name = parts.at(-1)?.replace(/\.(?:spec|test)\.tsx?$/u, '') ?? 'test';
  const target = posix.relative(posix.dirname(file), `${root}/airlocks/${name}-schemas.ts`);
  return target.startsWith('.') ? target : `./${target}`;
}

export const schemaCallFixes: FixGenerator = {
  id: 'schema-calls',
  async generate(context): Promise<readonly FileEdit[]> {
    const files = await testFilesOf(context);
    const records: FileInfo[] = [];
    for (const file of files) {
      const text = await context.read(file);
      if (text === undefined) continue;
      const record = parse(file, text);
      if (record !== undefined) records.push(record);
    }
    const counts = new Map<string, number>();
    const eligible = new Map<string, Set<number>>();
    for (const record of records.toSorted((a, b) =>
      a.source.fileName < b.source.fileName ? -1 : 1,
    )) {
      for (const call of record.calls) {
        const count = (counts.get(call.callee) ?? 0) + 1;
        counts.set(call.callee, count);
        if (count >= MIN_SCHEMA_REPEATS) {
          const positions = eligible.get(call.file) ?? new Set<number>();
          positions.add(call.position);
          eligible.set(call.file, positions);
        }
      }
    }
    const edits: FileEdit[] = [];
    for (const record of records) {
      const selected: ts.VariableDeclaration[] = [];
      const movingCalls = new Set<string>();
      for (const variable of record.variables) {
        const initializer = variable.initializer;
        if (initializer === undefined) continue;
        const name = ts.isIdentifier(variable.name) ? variable.name.text : '';
        const calls = record.calls.filter(
          (call) =>
            eligible.get(call.file)?.has(call.position) === true &&
            initializer.getStart(record.source) <= call.position &&
            initializer.end >= call.position,
        );
        if (calls.length > 0) {
          if (plain(initializer, record.imported)) {
            selected.push(variable);
            for (const call of calls) movingCalls.add(`${call.line}:${call.callee}`);
          } else
            for (const call of calls)
              context.site({
                file: record.source.fileName,
                line: call.line,
                rule: SUGGEST_EXTRACT_RULE,
                outcome: 'left',
                suggestion: LEFT_SCHEMA_NOT_PLAIN,
              });
        }
        void name;
      }
      if (selected.length === 0) continue;
      const file = record.source.fileName;
      const target = relImport(file);
      const modulePath = posix.normalize(posix.join(posix.dirname(file), target));
      if (
        !context.scope.some(
          (entry) => entry === '' || entry === file || modulePath.startsWith(entry),
        )
      ) {
        for (const key of movingCalls) {
          const [line] = key.split(':');
          context.site({
            file,
            line: Number(line),
            rule: SUGGEST_EXTRACT_RULE,
            outcome: 'left',
            suggestion: LEFT_SCHEMA_TARGET_NOT_SELECTED,
          });
        }
        continue;
      }
      const existing = await context.read(modulePath);
      if (existing !== undefined) {
        for (const key of movingCalls) {
          const [line] = key.split(':');
          context.site({
            file,
            line: Number(line),
            rule: SUGGEST_EXTRACT_RULE,
            outcome: 'left',
            suggestion: LEFT_SCHEMA_TARGET_EXISTS,
          });
        }
        continue;
      }
      const moduleText = `${record.import.getText(record.source)}\n${selected.map((item) => `export const ${item.getText(record.source)};`).join('\n')}\n`;
      const ranges = selected.map((item) => {
        const statement = item.parent.parent;
        return { start: statement.getStart(record.source), end: statement.end, text: '' };
      });
      const importLine = `import { ${selected.map((item) => (item.name as ts.Identifier).text).join(', ')} } from '${target}';\n`;
      const bodyWithoutMoves = applyEdits(record.text, ranges);
      const importText = record.import.getText(record.source);
      const importedStillUsed = bodyWithoutMoves.replace(importText, '').includes(record.imported);
      const newline = record.text.includes('\r\n') ? '\r\n' : '\n';
      const lastImport = record.source.statements.filter(ts.isImportDeclaration).at(-1);
      const importEdit = importedStillUsed
        ? {
            start: lastImport?.end ?? record.import.end,
            end: lastImport?.end ?? record.import.end,
            text: `${newline}${importLine}`,
          }
        : {
            start: record.import.getStart(record.source),
            end: record.import.end,
            text: importLine.trimEnd(),
          };
      const rewritten = applyEdits(record.text, [...ranges, importEdit]);
      const program = await programOf(context.cwd, file, record.text);
      const before =
        program === undefined
          ? []
          : errorsOf(program, new Map([[`${context.cwd}/${file}`, record.text]]));
      const after =
        program === undefined
          ? []
          : errorsOf(
              program,
              new Map([
                [`${context.cwd}/${file}`, rewritten],
                [`${context.cwd}/${modulePath}`, moduleText],
              ]),
              `${context.cwd}/${modulePath}`,
            );
      if (
        program === undefined ||
        !sameErrors(before, after, [
          ...ranges,
          {
            start: record.import.getStart(record.source),
            end: record.import.getStart(record.source),
            text: importLine,
          },
        ])
      ) {
        for (const key of movingCalls) {
          const [line] = key.split(':');
          context.site({
            file,
            line: Number(line),
            rule: SUGGEST_EXTRACT_RULE,
            outcome: 'left',
            suggestion: LEFT_SCHEMA_TYPE_CHECK,
          });
        }
        continue;
      }
      for (const key of movingCalls) {
        const [line] = key.split(':');
        context.site({
          file,
          line: Number(line),
          rule: SUGGEST_EXTRACT_RULE,
          outcome: 'mechanical',
        });
      }
      edits.push({ file: modulePath, text: moduleText, importer: file }, { file, text: rewritten });
    }
    return edits;
  },
};
