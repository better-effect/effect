import { posix, resolve } from 'node:path';
import ts from 'typescript';
import type { Ports } from './ports.ts';

/** One text replacement in offsets of the original text. */
interface Edit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** A top-level import declaration that may be merged: a plain named/default import without attributes. */
interface Mergeable {
  readonly decl: ts.ImportDeclaration;
  readonly module: string;
  readonly isType: boolean;
  readonly defaultName: string | undefined;
  readonly named: readonly string[];
}

/** True when nothing in the declaration blocks a merge: no attributes, a string module, a plain or `type` clause, no namespace. */
function isPlainImport(decl: ts.ImportDeclaration, clause: ts.ImportClause): boolean {
  if (decl.attributes !== undefined || !ts.isStringLiteral(decl.moduleSpecifier)) return false;
  if (clause.phaseModifier !== undefined && clause.phaseModifier !== ts.SyntaxKind.TypeKeyword) {
    return false;
  }
  return clause.namedBindings === undefined || ts.isNamedImports(clause.namedBindings);
}

/** Specifier text without the declaration's own `type` keyword; `undefined` when the declaration is not mergeable. */
function mergeable(decl: ts.ImportDeclaration, source: ts.SourceFile): Mergeable | undefined {
  const clause = decl.importClause;
  if (clause === undefined || !isPlainImport(decl, clause)) return undefined;
  if (!ts.isStringLiteral(decl.moduleSpecifier)) return undefined;
  const isType = clause.phaseModifier === ts.SyntaxKind.TypeKeyword;
  const bindings = clause.namedBindings;
  const named =
    bindings === undefined || !ts.isNamedImports(bindings)
      ? []
      : bindings.elements.map((el) => el.getText(source));
  const defaultName = clause.name?.getText(source);
  // `import type D, { a }` is not valid TypeScript, a type default is only safe alone.
  if (isType && defaultName !== undefined && named.length > 0) return undefined;
  return { decl, module: decl.moduleSpecifier.text, isType, defaultName, named };
}

/** Text of one merged declaration; the quote and the semicolon follow the first declaration of the group. */
function render(group: readonly Mergeable[], source: ts.SourceFile): string {
  const first = group[0];
  if (first === undefined) return '';
  const specifier = first.decl.moduleSpecifier.getText(source);
  const semicolon = first.decl.getText(source).endsWith(';') ? ';' : '';
  const defaultName = group.map((entry) => entry.defaultName).find((name) => name !== undefined);
  const named = [...new Set(group.flatMap((entry) => entry.named))];
  const head = defaultName === undefined ? [] : [defaultName];
  const parts = named.length === 0 ? head : [...head, `{ ${named.join(', ')} }`];
  const type = first.isType ? 'type ' : '';
  return `import ${type}${parts.join(', ')} from ${specifier}${semicolon}`;
}

/**
 * Merges the top-level import declarations of one module that have the same kind (value or `import type`) into one
 * declaration at the place of the first, and puts every declaration on its own line. Namespace, side-effect and
 * attribute imports, groups with two different default names, and text that does not parse are left as they are.
 */
export function mergeImports(text: string): string {
  const source = ts.createSourceFile('tidy.ts', text, ts.ScriptTarget.Latest, false);
  const imports = source.statements.filter(ts.isImportDeclaration);
  if (imports.length === 0) return text;
  if (imports.some((decl) => decl.getEnd() <= decl.getStart(source))) return text;

  const safe = safeGroups(groupMergeable(imports, source));
  const edits: Edit[] = [];
  let previousEnd = -1;
  for (const decl of imports) {
    const start = decl.getStart(source);
    const gap = previousEnd >= 0 ? text.slice(previousEnd, start) : '\n';
    const lineBreak: Edit | undefined = gap.includes('\n')
      ? undefined
      : { start: gap.trim() === '' ? previousEnd : start, end: start, text: '\n' };
    previousEnd = decl.getEnd();
    edits.push(...declEdits(decl, safe.get(decl), lineBreak, text, source));
  }
  return edits
    .toSorted((a, b) => b.start - a.start)
    .reduce((out, edit) => out.slice(0, edit.start) + edit.text + out.slice(edit.end), text);
}

/** Mergeable declarations grouped by kind and module, in source order. */
function groupMergeable(
  imports: readonly ts.ImportDeclaration[],
  source: ts.SourceFile,
): Map<string, Mergeable[]> {
  const groups = new Map<string, Mergeable[]>();
  for (const decl of imports) {
    const entry = mergeable(decl, source);
    if (entry === undefined) continue;
    const key = `${entry.isType ? 't' : 'v'}\u0000${entry.module}`;
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [entry]);
    else group.push(entry);
  }
  return groups;
}

/** Declaration to its group, for the groups that do not mix two default names. */
function safeGroups(
  groups: ReadonlyMap<string, Mergeable[]>,
): Map<ts.ImportDeclaration, Mergeable[]> {
  const safe = new Map<ts.ImportDeclaration, Mergeable[]>();
  for (const group of groups.values()) {
    const defaults = new Set(
      group.map((entry) => entry.defaultName).filter((n) => n !== undefined),
    );
    if (defaults.size > 1) continue;
    for (const entry of group) safe.set(entry.decl, group);
  }
  return safe;
}

/** The edits of one declaration: the line break in front of it, then its merge, kept as it is, or removal. */
function declEdits(
  decl: ts.ImportDeclaration,
  group: readonly Mergeable[] | undefined,
  lineBreak: Edit | undefined,
  text: string,
  source: ts.SourceFile,
): Edit[] {
  const breakEdits = lineBreak === undefined ? [] : [lineBreak];
  if (group === undefined) return breakEdits;
  if (group[0]?.decl !== decl) return [removal(decl, text, source)];
  if (group.length === 1) return breakEdits;
  return [
    ...breakEdits,
    { start: decl.getStart(source), end: decl.getEnd(), text: render(group, source) },
  ];
}

/** Drops the declaration and the rest of its line when nothing else is on it. */
function removal(decl: ts.ImportDeclaration, text: string, source: ts.SourceFile): Edit {
  const start = decl.getStart(source);
  const end = decl.getEnd();
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const nl = text.indexOf('\n', end);
  const lineEnd = nl < 0 ? text.length : nl + 1;
  const alone =
    text.slice(lineStart, start).trim() === '' && text.slice(end, lineEnd).trim() === '';
  return alone ? { start: lineStart, end: lineEnd, text: '' } : { start, end, text: '' };
}

/** The formatter a codemod run used. */
export type FormatterName = 'oxfmt' | 'prettier' | 'none';

const PRETTIER_CONFIGS: readonly string[] = Object.freeze([
  '.prettierrc',
  '.prettierrc.json',
  '.prettierrc.yaml',
  '.prettierrc.yml',
  '.prettierrc.json5',
  '.prettierrc.js',
  '.prettierrc.cjs',
  '.prettierrc.mjs',
  '.prettierrc.toml',
  'prettier.config.js',
  'prettier.config.cjs',
  'prettier.config.mjs',
  'prettier.config.ts',
]);

/** What to run: the project's oxfmt, else its prettier (only with a prettier config); never a new dependency. */
export interface FormatterPlan {
  readonly name: FormatterName;
  readonly bin: string;
  readonly args: readonly string[];
}

/** Finds the project's own formatter in `node_modules/.bin`; `none` when there is no usable one. */
export async function detectFormatter(cwd: string, ports: Ports): Promise<FormatterPlan> {
  const bin = (name: string): string => posix.join(cwd, 'node_modules', '.bin', name);
  if (await ports.fs.exists(bin('oxfmt'))) return { name: 'oxfmt', bin: bin('oxfmt'), args: [] };
  if (await ports.fs.exists(bin('prettier'))) {
    for (const config of PRETTIER_CONFIGS) {
      if (await ports.fs.exists(posix.join(cwd, config))) {
        return { name: 'prettier', bin: bin('prettier'), args: ['--write'] };
      }
    }
  }
  return { name: 'none', bin: '', args: [] };
}

/** What one formatter run did: the formatter it used and, when that failed, why. */
export interface FormatOutcome {
  readonly formatter: FormatterName;
  /** Why the formatter failed; the files keep the text they had. */
  readonly formatError?: string;
}

/**
 * Formats the given files (relative to `cwd`, or absolute) with the project's own formatter, in one process.
 * Starts no process for `none` or an empty list; a failure keeps the text and is returned, never thrown.
 */
export async function formatFiles(
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Promise<FormatOutcome> {
  const plan = await detectFormatter(cwd, ports);
  if (plan.name === 'none' || files.length === 0) return { formatter: plan.name };
  try {
    const paths = files.map((file) => resolve(cwd, file));
    const run = await ports.exec.run(plan.bin, [...plan.args, ...paths], cwd);
    if (run.code === 0) return { formatter: plan.name };
    return { formatter: plan.name, formatError: run.stderr.trim() || `exit ${String(run.code)}` };
  } catch (cause) {
    return {
      formatter: plan.name,
      formatError: cause instanceof Error ? cause.message : String(cause),
    };
  }
}
