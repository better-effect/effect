import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import type { Dirent, Stats } from 'node:fs';
import path from 'node:path';
import { airlock, run } from '@better-effect/kernel';
import type { Airlock, Result } from '@better-effect/kernel';
import ts from 'typescript';
import { BehaviourCoverageError } from '../errors.ts';
import { errorMessage } from '@better-effect/kernel/guards';

export type EntryKind = 'file' | 'directory' | 'link' | 'missing';

export interface DirectoryEntry {
  readonly name: string;
  readonly kind: EntryKind;
}

type Answer<A> = Promise<Result<A, BehaviourCoverageError>>;

const GIT_MAX_BUFFER_BYTES = 268_435_456;
const REPOSITORY_LOCAL_VARIABLES: readonly string[] = Object.freeze([
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_COMMON_DIR',
  'GIT_CONFIG',
  'GIT_CONFIG_COUNT',
  'GIT_CONFIG_PARAMETERS',
  'GIT_DIR',
  'GIT_GRAFT_FILE',
  'GIT_IMPLICIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_NO_REPLACE_OBJECTS',
  'GIT_OBJECT_DIRECTORY',
  'GIT_PREFIX',
  'GIT_REPLACE_REF_BASE',
  'GIT_SHALLOW_FILE',
  'GIT_WORK_TREE',
]);
const INJECTED_CONFIG: Readonly<RegExp> = Object.freeze(/^GIT_CONFIG_(?:KEY|VALUE)_\d+$/);

const door: Airlock<BehaviourCoverageError> = Object.freeze(
  airlock({
    classify: (thrown) =>
      new BehaviourCoverageError({
        message: errorMessage(thrown),
      }),
    retryOnError: false,
  }),
);

function ownCheckoutEnvironment(): NodeJS.ProcessEnv {
  const kept = Object.entries(process.env).filter(
    ([name]) => !REPOSITORY_LOCAL_VARIABLES.includes(name) && !INJECTED_CONFIG.test(name),
  );
  return Object.fromEntries(kept);
}

function entryKind(entry: Dirent | Stats): EntryKind {
  if (entry.isSymbolicLink()) return 'link';
  if (entry.isDirectory()) return 'directory';
  return entry.isFile() ? 'file' : 'missing';
}

function kindAt(target: string): EntryKind {
  const parent = statSync(path.dirname(target), { throwIfNoEntry: false });
  if (parent?.isDirectory() !== true) return 'missing';
  const found = lstatSync(target, { throwIfNoEntry: false });
  return found === undefined ? 'missing' : entryKind(found);
}

function entriesIn(dir: string): readonly DirectoryEntry[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).map((entry) => ({
    name: entry.name,
    kind: entryKind(entry),
  }));
}

export async function readTextFile(file: string): Answer<string> {
  return await run(door(() => readFileSync(file, 'utf8')));
}

export async function parseJsonText(text: string): Answer<unknown> {
  return await run(door((): unknown => JSON.parse(text)));
}

export async function listEntries(dir: string): Answer<readonly DirectoryEntry[]> {
  return await run(door(() => entriesIn(dir)));
}

export async function kindOf(target: string): Answer<EntryKind> {
  return await run(door(() => kindAt(target)));
}

export async function isLinkAt(target: string): Answer<boolean> {
  return await run(
    door(() => lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink() === true),
  );
}

export async function realPathOf(target: string): Answer<string> {
  return await run(door(() => realpathSync(target)));
}

export async function runGit(dir: string, args: readonly string[], input = ''): Answer<Buffer> {
  return await run(
    door(() =>
      execFileSync('git', ['-C', dir, '--literal-pathspecs', ...args], {
        input,
        stdio: 'pipe',
        maxBuffer: GIT_MAX_BUFFER_BYTES,
        env: ownCheckoutEnvironment(),
      }),
    ),
  );
}

const CREDITED_MODIFIERS: readonly string[] = Object.freeze([
  'only',
  'each',
  'concurrent',
  'sequential',
]);
const TEST_CALLEES: readonly string[] = Object.freeze(['it', 'test']);
const SUITE_CALLEE = 'describe';
const COMPUTED_MODIFIER = '[]';

function calleeNames(node: ts.Expression): readonly string[] {
  if (ts.isIdentifier(node)) return [node.text];
  if (ts.isPropertyAccessExpression(node)) {
    return [...calleeNames(node.expression), node.name.text];
  }
  if (ts.isElementAccessExpression(node)) {
    return [...calleeNames(node.expression), COMPUTED_MODIFIER];
  }
  if (ts.isCallExpression(node)) return calleeNames(node.expression);
  return ts.isTaggedTemplateExpression(node) ? calleeNames(node.tag) : [];
}

function creditedChain(names: readonly string[]): boolean {
  return names.slice(1).every((name) => CREDITED_MODIFIERS.includes(name));
}

function titleTexts(node: ts.Expression | undefined): readonly string[] {
  if (node === undefined) return [];
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (!ts.isTemplateExpression(node)) return [];
  return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)];
}

export function testTitles(text: string, file: string): readonly string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const names = calleeNames(node.expression);
      const [first = ''] = names;
      if (first === SUITE_CALLEE && !creditedChain(names)) return;
      if (TEST_CALLEES.includes(first) && creditedChain(names)) {
        found.push(...titleTexts(node.arguments[0]));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS));
  return found;
}
