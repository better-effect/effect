import assert from 'node:assert/strict';
import type { ESTree, Node, Scope, SourceCode } from '@oxlint/plugins';
import { Linter, SourceCode as EslintSourceCode } from 'eslint';
import { eslintCompatPlugin } from '@oxlint/plugins';
import tseslint from 'typescript-eslint';
import type { YagniRule } from '../../src/kit/create-rule.ts';
import { isRecord } from '../../src/kit/ast.ts';
import { eslintPluginOf } from '../harness.ts';

type Program = ESTree.Program;

interface AcquiringScopeManager {
  readonly globalScope: Scope;
  acquire(node: unknown, inner?: boolean): Scope | null;
}

export interface Parsed {
  readonly text: string;
  readonly program: Program;
  readonly sourceCode: SourceCode;
  scopeOf(node: Node | null): Scope;
}

function isProgram(value: unknown): value is Program {
  return isRecord(value) && value['type'] === 'Program' && Array.isArray(value['body']);
}

function isAcquiringScopeManager(value: unknown): value is AcquiringScopeManager {
  return (
    isRecord(value) && typeof value['acquire'] === 'function' && isRecord(value['globalScope'])
  );
}

function isSourceCode(value: unknown): value is SourceCode {
  return (
    isRecord(value) &&
    typeof value['getText'] === 'function' &&
    typeof value['getScope'] === 'function' &&
    typeof value['getDeclaredVariables'] === 'function'
  );
}

function isNodeValue(value: unknown): value is Node {
  return isRecord(value) && typeof value['type'] === 'string';
}

function link(node: object, parent: unknown): void {
  Reflect.set(node, 'parent', parent);
  for (const [key, value] of Object.entries(node)) {
    if (key === 'parent' || key === 'tokens' || key === 'comments' || key === 'loc') continue;
    const children = Array.isArray(value) ? value : [value];
    for (const child of children) {
      if (isRecord(child) && typeof child['type'] === 'string') link(child, node);
    }
  }
}

export function parse(text: string): Parsed {
  const result = tseslint.parser.parseForESLint(text);
  const program = result.ast;
  assert(isProgram(program), 'the parser returned no Program');
  link(program, null);
  const scopeManager = result.scopeManager;
  assert(isAcquiringScopeManager(scopeManager), 'the parser returned no acquiring scope manager');
  const built: unknown = Reflect.construct(EslintSourceCode, [
    { text, ast: program, scopeManager, visitorKeys: null },
  ]);
  assert(isSourceCode(built), 'ESLint built no source code object');
  return {
    text,
    program,
    sourceCode: built,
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
      for (const child of value) collectFrom(child);
      return;
    }
    if (isNodeValue(value) && test(value)) found.push(value);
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
      Reflect.get(node, 'type') === type &&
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
        plugins: { kit: eslintPluginOf(plugin) },
        rules: { 'kit/subject': ['error', ...options] },
      },
    ],
    filename,
  );
}
