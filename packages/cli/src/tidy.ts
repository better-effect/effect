import { posix } from 'node:path';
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

/** Specifier text without the declaration's own `type` keyword; `undefined` when the declaration is not mergeable. */
function mergeable(decl: ts.ImportDeclaration, source: ts.SourceFile): Mergeable | undefined {
  const clause = decl.importClause;
  if (clause === undefined || decl.attributes !== undefined) return undefined;
  if (!ts.isStringLiteral(decl.moduleSpecifier)) return undefined;
  if (clause.phaseModifier !== undefined && clause.phaseModifier !== ts.SyntaxKind.TypeKeyword) {
    return undefined;
  }
  const isType = clause.phaseModifier === ts.SyntaxKind.TypeKeyword;
  const bindings = clause.namedBindings;
  if (bindings !== undefined && !ts.isNamedImports(bindings)) return undefined;
  const named = bindings === undefined ? [] : bindings.elements.map((el) => el.getText(source));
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

  const groups = new Map<string, Mergeable[]>();
  for (const decl of imports) {
    const entry = mergeable(decl, source);
    if (entry === undefined) continue;
    const key = `${entry.isType ? 't' : 'v'}\u0000${entry.module}`;
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [entry]);
    else group.push(entry);
  }
  const safe = new Map<ts.ImportDeclaration, Mergeable[]>();
  for (const group of groups.values()) {
    const defaults = new Set(
      group.map((entry) => entry.defaultName).filter((n) => n !== undefined),
    );
    if (defaults.size > 1) continue;
    for (const entry of group) safe.set(entry.decl, group);
  }

  const edits: Edit[] = [];
  let previousEnd = -1;
  for (const decl of imports) {
    const start = decl.getStart(source);
    const group = safe.get(decl);
    const gap = previousEnd >= 0 ? text.slice(previousEnd, start) : '\n';
    const sameLine = !gap.includes('\n');
    const breakAt = gap.trim() === '' ? previousEnd : start;
    previousEnd = decl.getEnd();
    if (group === undefined) {
      if (sameLine) edits.push({ start: breakAt, end: start, text: '\n' });
      continue;
    }
    if (group[0]?.decl === decl) {
      const body = group.length === 1 ? undefined : render(group, source);
      if (body === undefined) {
        if (sameLine) edits.push({ start: breakAt, end: start, text: '\n' });
      } else {
        if (sameLine) edits.push({ start: breakAt, end: start, text: '\n' });
        edits.push({ start, end: decl.getEnd(), text: body });
      }
      continue;
    }
    // Drop the declaration and the rest of its line when nothing else is on it.
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    const nl = text.indexOf('\n', decl.getEnd());
    const lineEnd = nl < 0 ? text.length : nl + 1;
    const alone =
      text.slice(lineStart, start).trim() === '' &&
      text.slice(decl.getEnd(), lineEnd).trim() === '';
    if (alone) edits.push({ start: lineStart, end: lineEnd, text: '' });
    else edits.push({ start, end: decl.getEnd(), text: '' });
  }
  return edits
    .toSorted((a, b) => b.start - a.start)
    .reduce((out, edit) => out.slice(0, edit.start) + edit.text + out.slice(edit.end), text);
}

/** The formatter a codemod run used. */
export type FormatterName = 'oxfmt' | 'prettier' | 'none';

const PRETTIER_CONFIGS: readonly string[] = [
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
];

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
