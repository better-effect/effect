import type { ESTree, Node, Scope, SourceCode } from '@oxlint/plugins';
import { Linter, SourceCode as EslintSourceCode } from 'eslint';
import type { ESLint } from 'eslint';
import { eslintCompatPlugin } from '@oxlint/plugins';
import tseslint from 'typescript-eslint';
import type { YagniRule } from '../../src/kit/create-rule.ts';

type Program = ESTree.Program;

interface AcquiringScopeManager {
  acquire: (node: unknown, inner?: boolean) => Scope | null;
}

/** A parsed file with parent pointers on every node. */
export interface Parsed {
  readonly text: string;
  readonly program: Program;
  readonly sourceCode: SourceCode;
  /** Scope created by `node` (innermost), or the global scope when null. */
  scopeOf: (node: Node | null) => Scope;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function link(node: Record<string, unknown>, parent: unknown): void {
  node['parent'] = parent;
  for (const [key, value] of Object.entries(node)) {
    if (key === 'parent' || key === 'tokens' || key === 'comments' || key === 'loc') continue;
    const children = Array.isArray(value) ? (value as unknown[]) : [value];
    for (const child of children) {
      if (isRecord(child) && typeof child['type'] === 'string') link(child, node);
    }
  }
}

/** Parses TypeScript source with the typescript-eslint parser and links parents. */
export function parse(text: string): Parsed {
  const result = tseslint.parser.parseForESLint(text);
  const program = result.ast as Program;
  link(program as unknown as Record<string, unknown>, null);
  const scopeManager = result.scopeManager as AcquiringScopeManager & { globalScope: Scope };
  const sourceCode = new EslintSourceCode({
    text,
    ast: result.ast as never,
    scopeManager: scopeManager as never,
    visitorKeys: null,
  }) as unknown as SourceCode;
  return {
    text,
    program,
    sourceCode,
    scopeOf: (node) =>
      node === null
        ? scopeManager.globalScope
        : (scopeManager.acquire(node, true) ?? scopeManager.globalScope),
  };
}

const SKIPPED_KEYS: ReadonlySet<string> = new Set(['parent', 'tokens', 'comments', 'loc']);

/** All nodes under `root` (inclusive, depth-first) that satisfy `test`. */
export function findAll(root: Node, test: (node: Node) => boolean): Node[] {
  const found: Node[] = [];
  function collectFrom(value: unknown): void {
    if (!isRecord(value)) return;
    if (Array.isArray(value)) {
      for (const child of value as unknown[]) collectFrom(child);
      return;
    }
    if (typeof value['type'] === 'string' && test(value as unknown as Node)) {
      found.push(value as unknown as Node);
    }
    for (const [key, child] of Object.entries(value)) {
      if (!SKIPPED_KEYS.has(key)) collectFrom(child);
    }
  }
  collectFrom(root);
  return found;
}

/** First node of the given ESTree type whose source text equals `text` (or the first of that type). */
export function nodeOf(parsed: Parsed, type: string, text?: string): Node {
  const match = findAll(
    parsed.program,
    (node) =>
      (node as unknown as { type: string }).type === type &&
      (text === undefined || parsed.sourceCode.getText(node) === text),
  )[0];
  if (match === undefined)
    throw new Error(`no ${type} node${text === undefined ? '' : ` with text ${text}`}`);
  return match;
}

/** Lints `code` with one rule through the ESLint `Linter` (create derived by eslintCompatPlugin). */
export function lintWith(
  rule: YagniRule,
  code: string,
  options: unknown[] = [],
  filename = 'file.ts',
): Linter.LintMessage[] {
  const plugin = eslintCompatPlugin({ meta: { name: 'kit' }, rules: { subject: rule } });
  return new Linter().verify(
    code,
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { kit: plugin as unknown as ESLint.Plugin },
        rules: { 'kit/subject': ['error', ...options] },
      },
    ],
    filename,
  );
}
