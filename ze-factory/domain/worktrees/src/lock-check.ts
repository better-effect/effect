import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';
import { LOCKFILE } from './lockfile-repair.ts';
import { MAIN_REF } from './worktree-plan.ts';

export type LockRead =
  | { readonly kind: 'read'; readonly documents: readonly (readonly string[])[] }
  | { readonly kind: 'unfit'; readonly line: number };

export interface LockPlace {
  readonly git: Pick<GitPort, 'showFile'>;
  readonly files: Pick<RunFiles, 'readText'>;
  readonly worktree: string;
  readonly head: string;
}

export type LockCheck =
  | { readonly kind: 'listed' }
  | { readonly kind: 'unlisted' | 'unfit'; readonly text: string }
  | { readonly kind: 'unread' };

const OTHER_BREAK: Readonly<RegExp> = Object.freeze(/[\r\u0085\u2028\u2029]/u);
const TOP_LINE: Readonly<RegExp> = Object.freeze(/^([A-Za-z]+):(?: (\S.*))?$/u);
const PACKAGE_LINE: Readonly<RegExp> = Object.freeze(
  /^ {2}(?:'([^'\\]+)'|([A-Za-z0-9][^\s'"]*)):$/u,
);
const PACKAGE_DETAIL: Readonly<RegExp> = Object.freeze(/^ {4,}\S.*$/u);
const NESTED_LINE: Readonly<RegExp> = Object.freeze(/^ +\S.*$/u);
const DOCUMENT_LINE = '---';
const PACKAGES = 'packages';
const NAMES_SHOWN = 5;
const LISTED: LockCheck = Object.freeze({ kind: 'listed' });
const UNREAD: LockCheck = Object.freeze({ kind: 'unread' });

type Part = 'start' | 'packages' | 'package' | 'other';

interface LineRead {
  readonly part: Part;
  readonly name?: string;
}

function packageRead(part: Part, line: string): LineRead | undefined {
  const key = PACKAGE_LINE.exec(line);
  if (key !== null) return { part: 'package', name: key[1] ?? key[2] ?? '' };
  return part === 'package' && PACKAGE_DETAIL.test(line) ? { part } : undefined;
}

function lineRead(part: Part, line: string): LineRead | undefined {
  if (line === '') return { part };
  if (line === DOCUMENT_LINE) return { part: 'start' };
  const top = TOP_LINE.exec(line);
  if (top !== null) {
    if (top[1] !== PACKAGES) return { part: 'other' };
    return top[2] === undefined ? { part: 'packages' } : undefined;
  }
  if (part === 'packages' || part === 'package') return packageRead(part, line);
  return part === 'other' && NESTED_LINE.test(line) ? { part } : undefined;
}

export function lockedPackages(lock: string): LockRead {
  const documents: string[][] = [[]];
  let part: Part = 'start';
  for (const [at, line] of lock.replaceAll('\r\n', '\n').split('\n').entries()) {
    const read: LineRead | undefined = OTHER_BREAK.test(line) ? undefined : lineRead(part, line);
    if (read === undefined) return { kind: 'unfit', line: at + 1 };
    if (line === DOCUMENT_LINE) documents.push([]);
    if (read.name !== undefined) documents.at(-1)?.push(read.name);
    part = read.part;
  }
  return { kind: 'read', documents };
}

function unfitAt(line: number, place: string): LockCheck {
  return { kind: 'unfit', text: `line ${String(line)} of ${place}` };
}

export function comparedLock(lock: string, known: Readonly<Record<string, string>>): LockCheck {
  const held = new Set<string>();
  for (const [place, text] of Object.entries(known)) {
    const read = lockedPackages(text);
    if (read.kind === 'unfit') return unfitAt(read.line, place);
    for (const name of read.documents.flat()) held.add(name);
  }
  const tree = lockedPackages(lock);
  if (tree.kind === 'unfit') return unfitAt(tree.line, LOCKFILE);
  const added = [...new Set(tree.documents.flat().filter((name) => !held.has(name)))];
  return added.length === 0
    ? LISTED
    : { kind: 'unlisted', text: added.slice(0, NAMES_SHOWN).join(', ') };
}

export function checkLock(place: LockPlace): Op<LockCheck> {
  const { git, files, worktree, head } = place;
  return op('check-lock')(async (ctx) => {
    const tree = await ctx.use(attempt(files.readText(`${worktree}/${LOCKFILE}`)));
    const atHead = await ctx.use(attempt(git.showFile(head, LOCKFILE)));
    const atMain = await ctx.use(attempt(git.showFile(MAIN_REF, LOCKFILE)));
    if (tree.kind !== 'ok' || atHead.kind !== 'ok' || atMain.kind !== 'ok') return UNREAD;
    return comparedLock(tree.value ?? '', {
      [`${head}:${LOCKFILE}`]: atHead.value ?? '',
      [`${MAIN_REF}:${LOCKFILE}`]: atMain.value ?? '',
    });
  });
}
