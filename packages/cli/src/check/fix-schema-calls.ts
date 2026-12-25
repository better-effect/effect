import { causeOf, panic, run } from '@better-effect/core';
import { posix } from 'node:path';
import ts from 'typescript';
import type { FileEdit, FixContext, FixGenerator } from './fix.ts';
import {
  LEFT_SCHEMA_NOT_PLAIN,
  LEFT_SCHEMA_TARGET_EXISTS,
  LEFT_SCHEMA_TARGET_NOT_SELECTED,
  LEFT_SCHEMA_TYPE_CHECK,
  SUGGEST_EXTRACT_RULE,
  applyEdits,
  testFilesOf,
} from './fix-sites.ts';
import type { TextEdit } from './fix-sites.ts';
import { errorsOf, programOf, sameErrors, sourceFileOf } from './fix-type-check.ts';

export const SCHEMA_LIBRARIES: readonly string[] = Object.freeze([
  'zod',
  'zod/mini',
  'zod/v4',
  'zod/v4-mini',
  'valibot',
]);
export const MIN_SCHEMA_REPEATS = 3;

interface Site {
  readonly line: number;
  readonly callee: string;
  readonly position: number;
}
interface RecordOfFile {
  readonly file: string;
  readonly text: string;
  readonly source: ts.SourceFile;
  readonly imported: string;
  readonly import: ts.ImportDeclaration;
  readonly variables: readonly ts.VariableDeclaration[];
  readonly calls: readonly Site[];
}
interface Selection {
  readonly declarations: readonly ts.VariableDeclaration[];
  readonly calls: readonly Site[];
  readonly left: readonly Site[];
}

function chain(node: ts.Expression): string | undefined {
  if (ts.isIdentifier(node)) return node.text;
  if (!ts.isPropertyAccessExpression(node)) return undefined;
  const root = chain(node.expression);
  return root === undefined ? undefined : `${root}.${node.name.text}`;
}

function namedImport(statement: ts.ImportDeclaration): boolean {
  const bindings = statement.importClause?.namedBindings;
  return bindings !== undefined && ts.isNamedImports(bindings);
}

function isVariable(statement: ts.Statement): statement is ts.VariableStatement {
  return (
    ts.isVariableStatement(statement) &&
    (statement.declarationList.flags & ts.NodeFlags.Const) !== 0
  );
}

function parse(file: string, text: string): RecordOfFile | undefined {
  const source = sourceFileOf(file, text);
  const imported = source.statements.find(
    (statement) =>
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      SCHEMA_LIBRARIES.includes(statement.moduleSpecifier.text) &&
      namedImport(statement),
  );
  if (imported === undefined || !ts.isImportDeclaration(imported) || !namedImport(imported))
    return undefined;
  const bindings = imported.importClause?.namedBindings;
  if (bindings === undefined || !ts.isNamedImports(bindings)) return undefined;
  const specifier = bindings.elements[0];
  if (specifier === undefined || specifier.propertyName != null) return undefined;
  const calls: Site[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const name = chain(node.expression);
      if (name !== undefined && name.startsWith(`${specifier.name.text}.`)) {
        calls.push({
          line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
          callee: name,
          position: node.getStart(source),
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  const variables = source.statements
    .filter(isVariable)
    .flatMap((statement) =>
      statement.declarationList.declarations.filter(
        (item) =>
          ts.isIdentifier(item.name) && item.type === undefined && item.initializer !== undefined,
      ),
    );
  return { file, text, source, imported: specifier.name.text, import: imported, variables, calls };
}

function schemaRoot(node: ts.Expression, imported: string): boolean {
  if (ts.isIdentifier(node)) return node.text === imported;
  if (ts.isPropertyAccessExpression(node)) return schemaRoot(node.expression, imported);
  if (ts.isCallExpression(node)) return schemaRoot(node.expression, imported);
  return false;
}

function safeLiteral(node: ts.Expression): boolean {
  if (ts.isStringLiteral(node) || ts.isNumericLiteral(node)) return true;
  if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword)
    return true;
  return false;
}

function safeArray(
  node: ts.ArrayLiteralExpression,
  imported: string,
  names: ReadonlySet<string>,
): boolean {
  return node.elements.every((item) => ts.isExpression(item) && safeValue(item, imported, names));
}

function safeObject(
  node: ts.ObjectLiteralExpression,
  imported: string,
  names: ReadonlySet<string>,
): boolean {
  return node.properties.every(
    (property) =>
      ts.isPropertyAssignment(property) &&
      ts.isIdentifier(property.name) &&
      safeValue(property.initializer, imported, names),
  );
}

function safeCall(node: ts.CallExpression, imported: string, names: ReadonlySet<string>): boolean {
  return (
    schemaRoot(node.expression, imported) &&
    node.arguments.every((argument) => safeValue(argument, imported, names))
  );
}

function safeValue(node: ts.Expression, imported: string, names: ReadonlySet<string>): boolean {
  if (safeLiteral(node)) return true;
  if (ts.isIdentifier(node)) return node.text === imported || names.has(node.text);
  if (ts.isArrayLiteralExpression(node)) return safeArray(node, imported, names);
  if (ts.isObjectLiteralExpression(node)) return safeObject(node, imported, names);
  return ts.isCallExpression(node) && safeCall(node, imported, names);
}

function isSimple(node: ts.Expression, imported: string, names: ReadonlySet<string>): boolean {
  return (
    ts.isCallExpression(node) &&
    schemaRoot(node.expression, imported) &&
    safeValue(node, imported, names)
  );
}

function targetImport(file: string): string {
  const parts = file.split('/');
  const folder = parts.findIndex(
    (part) => part === 'test' || part === 'tests' || part === '__tests__',
  );
  const root = folder < 0 ? posix.dirname(file) : parts.slice(0, folder + 1).join('/');
  const stem = parts.at(-1)?.replace(/\.(?:spec|test)\.tsx?$/u, '') ?? 'test';
  const relative = posix.relative(posix.dirname(file), `${root}/airlocks/${stem}-schemas.ts`);
  return relative.startsWith('.') ? relative : `./${relative}`;
}

function eligibility(records: readonly RecordOfFile[]): ReadonlyMap<string, ReadonlySet<number>> {
  const counts = new Map<string, number>();
  const result = new Map<string, Set<number>>();
  const ordered = records.toSorted((left, right) => left.file.localeCompare(right.file));
  for (const record of ordered) {
    for (const call of record.calls) {
      const count = (counts.get(call.callee) ?? 0) + 1;
      counts.set(call.callee, count);
      if (count < MIN_SCHEMA_REPEATS) continue;
      const positions = result.get(record.file) ?? new Set<number>();
      positions.add(call.position);
      result.set(record.file, positions);
    }
  }
  return result;
}

function select(
  record: RecordOfFile,
  allowed: ReadonlyMap<string, ReadonlySet<number>>,
): Selection {
  const declarations: ts.VariableDeclaration[] = [];
  const calls: Site[] = [];
  const names = new Set(
    record.variables.flatMap((variable) => {
      const name = nameOf(variable);
      return name === undefined ? [] : [name];
    }),
  );
  const left: Site[] = [];
  for (const variable of record.variables) {
    const initializer = variable.initializer;
    if (initializer === undefined) continue;
    const found = record.calls.filter(
      (call) =>
        allowed.get(record.file)?.has(call.position) === true &&
        initializer.getStart(record.source) <= call.position &&
        initializer.end >= call.position,
    );
    if (found.length === 0) continue;
    if (!isSimple(initializer, record.imported, names)) {
      left.push(...found);
      continue;
    }
    declarations.push(variable);
    calls.push(...found);
  }
  return { declarations, calls, left };
}

function mark(
  context: FixContext,
  file: string,
  calls: readonly Site[],
  suggestion?: string,
): void {
  for (const call of calls) {
    context.site({
      file,
      line: call.line,
      rule: SUGGEST_EXTRACT_RULE,
      outcome: suggestion === undefined ? 'mechanical' : 'left',
      ...(suggestion === undefined ? {} : { suggestion }),
    });
  }
}

function nameOf(variable: ts.VariableDeclaration): string | undefined {
  return ts.isIdentifier(variable.name) ? variable.name.text : undefined;
}

function importEdit(
  record: RecordOfFile,
  selected: readonly ts.VariableDeclaration[],
  target: string,
): { readonly rewritten: string; readonly edits: readonly TextEdit[] } | undefined {
  const names = selected.map(nameOf);
  if (names.some((name) => name === undefined)) return undefined;
  const goodNames = names.filter((name): name is string => name !== undefined);
  const ranges = selected.map((variable) => {
    const statement = variable.parent.parent;
    return { start: statement.getStart(record.source), end: statement.end, text: '' };
  });
  const without = applyEdits(record.text, ranges);
  const remainingUse = without
    .replace(record.import.getText(record.source), '')
    .includes(record.imported);
  const newline = record.text.includes('\r\n') ? '\r\n' : '\n';
  const newImport = `import { ${goodNames.join(', ')} } from '${target}';`;
  const last = record.source.statements.filter(ts.isImportDeclaration).at(-1);
  const add = remainingUse
    ? {
        start: last?.end ?? record.import.end,
        end: last?.end ?? record.import.end,
        text: `${newline}${newImport}`,
      }
    : { start: record.import.getStart(record.source), end: record.import.end, text: newImport };
  const edits = [...ranges, add];
  return { rewritten: applyEdits(record.text, edits), edits };
}

function outputModule(record: RecordOfFile, selected: readonly ts.VariableDeclaration[]): string {
  const lines = selected.map((variable) => `export const ${variable.getText(record.source)};`);
  return `${record.import.getText(record.source)}\n${lines.join('\n')}\n`;
}

function inScope(context: FixContext, file: string): boolean {
  return (
    context.scope.length === 0 || context.scope.some((entry) => entry === '' || entry === file)
  );
}

async function editRecord(
  context: FixContext,
  record: RecordOfFile,
  allowed: ReadonlyMap<string, ReadonlySet<number>>,
): Promise<readonly FileEdit[]> {
  const selected = select(record, allowed);
  mark(context, record.file, selected.left, LEFT_SCHEMA_NOT_PLAIN);
  if (selected.declarations.length === 0) return [];
  const target = targetImport(record.file);
  const modulePath = posix.normalize(posix.join(posix.dirname(record.file), target));
  if (!inScope(context, modulePath)) {
    mark(context, record.file, selected.calls, LEFT_SCHEMA_TARGET_NOT_SELECTED);
    return [];
  }
  const existing = await context.read(modulePath);
  if (existing !== undefined) {
    mark(context, record.file, selected.calls, LEFT_SCHEMA_TARGET_EXISTS);
    return [];
  }
  const rewritten = importEdit(record, selected.declarations, target);
  if (rewritten === undefined) {
    mark(context, record.file, selected.calls, LEFT_SCHEMA_NOT_PLAIN);
    return [];
  }
  const moduleText = outputModule(record, selected.declarations);
  const program = await programOf(context.cwd, record.file, record.text);
  if (program === undefined) {
    mark(context, record.file, selected.calls, LEFT_SCHEMA_TYPE_CHECK);
    return [];
  }
  const before = errorsOf(program, new Map([[`${context.cwd}/${record.file}`, record.text]]));
  const after = errorsOf(
    program,
    new Map([
      [`${context.cwd}/${record.file}`, rewritten.rewritten],
      [`${context.cwd}/${modulePath}`, moduleText],
    ]),
    `${context.cwd}/${modulePath}`,
  );
  if (!sameErrors(before, after, rewritten.edits)) {
    mark(context, record.file, selected.calls, LEFT_SCHEMA_TYPE_CHECK);
    return [];
  }
  mark(context, record.file, selected.calls);
  return [
    { file: modulePath, text: moduleText, importer: record.file },
    { file: record.file, text: rewritten.rewritten },
  ];
}

async function recordsOf(context: FixContext): Promise<readonly RecordOfFile[]> {
  const result = await run(testFilesOf(context));
  if (result.kind !== 'ok') return panic(causeOf(result));
  const records: RecordOfFile[] = [];
  for (const file of result.value) {
    const text = await context.read(file);
    if (text === undefined) continue;
    const parsed = parse(file, text);
    if (parsed !== undefined) records.push(parsed);
  }
  return records;
}

export const schemaCallFixes: FixGenerator = Object.freeze({
  id: 'schema-calls',
  async generate(context: FixContext): Promise<readonly FileEdit[]> {
    const records = await recordsOf(context);
    const allowed = eligibility(records);
    const edits: FileEdit[] = [];
    for (const record of records) edits.push(...(await editRecord(context, record, allowed)));
    return edits;
  },
});
