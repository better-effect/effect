import { causeOf, op, panic, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { posix, resolve } from 'node:path';
import {
  ScriptTarget,
  SyntaxKind,
  createSourceFile,
  isImportDeclaration,
  isNamedImports,
  isStringLiteral,
} from 'typescript';
import type { ImportClause, ImportDeclaration, SourceFile } from 'typescript';
import type { Ports } from './ports.ts';
import { errorMessage } from '@better-effect/kernel/guards';

interface Edit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

interface Mergeable {
  readonly decl: ImportDeclaration;
  readonly module: string;
  readonly isType: boolean;
  readonly defaultName: string | undefined;
  readonly named: readonly string[];
}

function isPlainImport(decl: ImportDeclaration, clause: ImportClause): boolean {
  if (decl.attributes !== undefined || !isStringLiteral(decl.moduleSpecifier)) return false;
  if (clause.phaseModifier !== undefined && clause.phaseModifier !== SyntaxKind.TypeKeyword) {
    return false;
  }
  return clause.namedBindings === undefined || isNamedImports(clause.namedBindings);
}

function mergeable(decl: ImportDeclaration, source: SourceFile): Mergeable | undefined {
  const clause = decl.importClause;
  if (clause === undefined || !isPlainImport(decl, clause)) return undefined;
  if (!isStringLiteral(decl.moduleSpecifier)) return undefined;
  const isType = clause.phaseModifier === SyntaxKind.TypeKeyword;
  const bindings = clause.namedBindings;
  const named =
    bindings === undefined || !isNamedImports(bindings)
      ? []
      : bindings.elements.map((el) => el.getText(source));
  const defaultName = clause.name?.getText(source);
  if (isType && defaultName !== undefined && named.length > 0) return undefined;
  return { decl, module: decl.moduleSpecifier.text, isType, defaultName, named };
}

function render(group: readonly Mergeable[], source: SourceFile): string {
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

export function mergeImports(text: string): string {
  const source = createSourceFile('tidy.ts', text, ScriptTarget.Latest, false);
  const imports = source.statements.filter(isImportDeclaration);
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

function groupMergeable(
  imports: readonly ImportDeclaration[],
  source: SourceFile,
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

function safeGroups(groups: ReadonlyMap<string, Mergeable[]>): Map<ImportDeclaration, Mergeable[]> {
  const safe = new Map<ImportDeclaration, Mergeable[]>();
  for (const group of groups.values()) {
    const defaults = new Set(
      group.map((entry) => entry.defaultName).filter((n) => n !== undefined),
    );
    if (defaults.size > 1) continue;
    for (const entry of group) safe.set(entry.decl, group);
  }
  return safe;
}

function declEdits(
  decl: ImportDeclaration,
  group: readonly Mergeable[] | undefined,
  lineBreak: Edit | undefined,
  text: string,
  source: SourceFile,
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

function removal(decl: ImportDeclaration, text: string, source: SourceFile): Edit {
  const start = decl.getStart(source);
  const end = decl.getEnd();
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const nl = text.indexOf('\n', end);
  const lineEnd = nl < 0 ? text.length : nl + 1;
  const alone =
    text.slice(lineStart, start).trim() === '' && text.slice(end, lineEnd).trim() === '';
  return alone ? { start: lineStart, end: lineEnd, text: '' } : { start, end, text: '' };
}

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

export interface FormatterPlan {
  readonly name: FormatterName;
  readonly bin: string;
  readonly args: readonly string[];
}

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

export interface FormatOutcome {
  readonly formatter: FormatterName;
  readonly formatError?: string;
}

export const formatFiles = (
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Op<FormatOutcome> =>
  op('formatFiles')(async (ctx): Promise<FormatOutcome> => {
    const plan = await detectFormatter(cwd, ports);
    if (plan.name === 'none' || files.length === 0) return { formatter: plan.name };
    const ran = await ctx.use(
      settle(
        op('runFormatter')(async (inner) => {
          const paths = files.map((file) => resolve(cwd, file));
          return ports.exec.run(plan.bin, [...plan.args, ...paths], cwd, { signal: inner.signal });
        }),
      ),
    );
    if (ran.kind === 'aborted') return panic(ran.reason);
    if (ran.kind !== 'ok') return { formatter: plan.name, formatError: errorMessage(causeOf(ran)) };
    if (ran.value.code === 0) return { formatter: plan.name };
    const stderr = ran.value.stderr.trim();
    const formatError = stderr === '' ? `exit ${String(ran.value.code)}` : stderr;
    return { formatter: plan.name, formatError };
  });
