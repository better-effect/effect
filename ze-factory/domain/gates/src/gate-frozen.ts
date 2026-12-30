import { op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { GitError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { toolFault } from './gate-fault.ts';
import { followUp } from './gate-run.ts';
import { namesOf } from './gate-remote.ts';
import type { GateInput, Step } from './gate-types.ts';

const SHORT = 7;

export interface FrozenSite {
  readonly d: { readonly git: GitPort };
  readonly i: Pick<GateInput, 'frozenSha' | 'worktree' | 'mainClone'> & {
    readonly commands: Pick<GateInput['commands'], 'frozenPaths'>;
  };
}
export const OWN_COMMIT_LIMIT = 200;
export interface FrozenRead {
  readonly git: GitPort;
  readonly mainClone: string;
  readonly worktree?: string;
}
export interface FrozenRange {
  readonly frozenSha: string;
  readonly head: string;
}
export type FrozenChanges =
  | {
      readonly kind: 'changes';
      readonly touched: readonly string[];
      readonly by: Readonly<Record<string, readonly string[]>>;
    }
  | Fault;

type By = Readonly<Record<string, readonly string[]>>;
type Files = { readonly kind: 'files'; readonly files: readonly string[]; readonly by: By } | Fault;
interface Fault {
  readonly kind: 'fault';
  readonly why: string;
}

function compiled(patterns: readonly string[]): readonly RegExp[] | undefined {
  const found: RegExp[] = [];
  for (const source of patterns) {
    const made = settleSync(() => new RegExp(source, 'u'));
    if (made.kind !== 'ok') return undefined;
    found.push(made.value);
  }
  return found;
}

function files(list: readonly string[], by: By = {}): Files {
  return { kind: 'files', files: list, by };
}

function addedBy(by: By, names: readonly string[], commit: string): By {
  const next: Record<string, readonly string[]> = { ...by };
  for (const name of names) next[name] = [...(next[name] ?? []), commit.slice(0, SHORT)];
  return next;
}

function ownFiles(git: GitPort, commits: readonly string[]): Op<Files> {
  return op('gate-frozen-own')(async (ctx) => {
    const found: string[] = [];
    let by: By = {};
    for (const commit of commits) {
      const changed = await ctx.use(attempt(git.changedFiles(`${commit}^`, commit, [])));
      if (changed.kind === 'failed') return { kind: 'fault', why: changed.error.message };
      found.push(...changed.value);
      by = addedBy(by, changed.value, commit);
    }
    return files(found, by);
  });
}

interface Parents {
  readonly first: string;
  readonly second: string;
}

function parentsOf(git: GitPort, cwd: string, merge: string): Op<Parents | Fault> {
  return op('gate-frozen-parents')(async (ctx) => {
    const read = await ctx.use(attempt(git.parentsOf(cwd, merge)));
    if (read.kind === 'failed') return { kind: 'fault', why: read.error.message };
    const [first, second, ...rest] = read.value;
    if (first === undefined || second === undefined || rest.length > 0) {
      const count = String(read.value.length);
      return {
        kind: 'fault',
        why: `the merge ${merge} has ${count} parents; the frozen check reads merges of two parents`,
      };
    }
    return { first, second };
  });
}

function handFiles(g: FrozenRead, merge: string): Op<Files> {
  return op('gate-frozen-merge')(async (ctx) => {
    const { git } = g;
    const parents = await ctx.use(parentsOf(git, g.mainClone, merge));
    if ('kind' in parents) return parents;
    const check = await ctx.use(attempt(git.mergeCheck(parents.first, parents.second)));
    if (check.kind === 'failed') return { kind: 'fault', why: check.error.message };
    const changed = await ctx.use(attempt(git.changedFiles(check.value.tree, merge, [])));
    if (changed.kind === 'failed') return { kind: 'fault', why: changed.error.message };
    const resolved = check.value.kind === 'conflict' ? check.value.files : [];
    const own = changed.value.filter((file) => !resolved.includes(file));
    return files(own, addedBy({}, own, merge));
  });
}

interface Listed {
  readonly kind: 'listed';
  readonly own: readonly string[];
  readonly all: readonly string[];
}

function listed(g: FrozenRead, range: FrozenRange): Op<Listed | Fault> {
  return op('gate-frozen-list')(async (ctx) => {
    const { head } = range;
    const exclude = [range.frozenSha, 'origin/main'];
    const cwd = g.mainClone;
    const own = await ctx.use(
      attempt(g.git.listCommits(cwd, { include: head, exclude, noMerges: true })),
    );
    const all = await ctx.use(
      attempt(g.git.listCommits(cwd, { include: head, exclude, noMerges: false })),
    );
    if (own.kind === 'failed') return { kind: 'fault', why: own.error.message };
    if (all.kind === 'failed') return { kind: 'fault', why: all.error.message };
    if (all.value.length > OWN_COMMIT_LIMIT) {
      const many = `GREEN has ${String(all.value.length)} commits since the RED commit; the limit of the frozen check is ${String(OWN_COMMIT_LIMIT)}`;
      return { kind: 'fault', why: many };
    }
    return { kind: 'listed', own: own.value, all: all.value };
  });
}

function joined(left: By, right: By): By {
  const next: Record<string, readonly string[]> = { ...left };
  for (const [name, commits] of Object.entries(right)) {
    next[name] = [...(next[name] ?? []), ...commits];
  }
  return next;
}

function gathered(g: FrozenRead, range: FrozenRange): Op<Files> {
  return op('gate-frozen-gather')(async (ctx) => {
    const { git } = g;
    const found = await ctx.use(listed(g, range));
    if (found.kind === 'fault') return found;
    const names: string[] = [];
    const commits = await ctx.use(ownFiles(git, found.own));
    if (commits.kind === 'fault') return commits;
    names.push(...commits.files);
    let by = commits.by;
    for (const merge of found.all.filter((sha) => !found.own.includes(sha))) {
      const hand = await ctx.use(handFiles(g, merge));
      if (hand.kind === 'fault') return hand;
      names.push(...hand.files);
      by = joined(by, hand.by);
    }
    return files([...new Set(names)], by);
  });
}

interface Still {
  readonly kind: 'still';
  readonly files: readonly string[];
}

function gitWhy(error: Pick<GitError, 'args' | 'message' | 'stderr'>): string {
  const line = error.stderr.trim().split('\n')[0] ?? '';
  const text = line === '' ? error.message : line;
  const head = `git ${error.args.join(' ')}: `;
  return text.startsWith(head) ? text.slice(head.length) : text;
}

function uncompared(touched: readonly string[], why: string): Fault {
  const [first = '', ...others] = touched;
  const more = others.length === 0 ? '' : ` and ${String(others.length)} more`;
  return {
    kind: 'fault',
    why: `cannot compare ${first}${more} with the RED commit plus main: ${why}`,
  };
}

function stillChanged(
  g: FrozenRead,
  range: FrozenRange,
  touched: readonly string[],
): Op<Still | Fault> {
  return op('gate-frozen-still')(async (ctx) => {
    if (g.worktree === undefined || touched.length === 0) return { kind: 'still', files: touched };
    const base = await ctx.use(attempt(g.git.mergeBase(g.worktree, 'origin/main')));
    if (base.kind === 'failed') return uncompared(touched, gitWhy(base.error));
    if (base.value === undefined) {
      return uncompared(touched, 'the branch and origin/main have no common commit');
    }
    const wanted = await ctx.use(attempt(g.git.mergeCheck(range.frozenSha, base.value)));
    if (wanted.kind === 'failed') return uncompared(touched, gitWhy(wanted.error));
    const { value } = wanted;
    const changed = await ctx.use(attempt(g.git.changedFiles(value.tree, range.head, [])));
    if (changed.kind === 'failed') return uncompared(touched, gitWhy(changed.error));
    const unsure = value.kind === 'conflict' ? value.files : [];
    const left = touched.filter((file) => changed.value.includes(file) || unsure.includes(file));
    return { kind: 'still', files: left };
  });
}

export function frozenChangesOf(
  g: FrozenRead & { readonly patterns: readonly string[] },
  range: FrozenRange,
): Op<FrozenChanges> {
  return op('gate-frozen-changes')(async (ctx) => {
    const patterns = compiled(g.patterns);
    if (patterns === undefined) {
      return { kind: 'fault', why: 'a frozen path pattern is no regular expression' };
    }
    const found = await ctx.use(gathered(g, range));
    if (found.kind === 'fault') return found;
    const named = found.files.filter((file) => patterns.some((pattern) => pattern.test(file)));
    const still = await ctx.use(stillChanged(g, range, named));
    if (still.kind === 'fault') return still;
    return { kind: 'changes', touched: still.files, by: found.by };
  });
}

export function frozenPaths(g: FrozenSite): Op<Step> {
  return op('gate-frozen-paths')(async (ctx) => {
    const { frozenSha } = g.i;
    if (frozenSha === undefined) return { kind: 'ok' };
    if (compiled(g.i.commands.frozenPaths) === undefined) {
      return toolFault('frozen-paths', 'a frozen path pattern is no regular expression');
    }
    const head = await ctx.use(attempt(g.d.git.head(g.i.worktree)));
    if (head.kind === 'failed') return toolFault('frozen-paths', head.error.message);
    const read = {
      git: g.d.git,
      mainClone: g.i.mainClone,
      worktree: g.i.worktree,
      patterns: g.i.commands.frozenPaths,
    };
    const found = await ctx.use(frozenChangesOf(read, { frozenSha, head: head.value }));
    if (found.kind === 'fault') return toolFault('frozen-paths', found.why);
    const { touched } = found;
    if (touched.length === 0) return { kind: 'ok' };
    const named = touched.map((file) => `${file} (${(found.by[file] ?? []).join(', ')})`);
    return followUp(
      'frozen-paths',
      `GREEN changed frozen paths in commits since the RED commit ${frozenSha.slice(0, SHORT)}: ${namesOf(named)}. The short shas are the commits that changed each path. Undo each change that your own commits made to them, and keep every line that came from main: a file with the text of the RED commit plus the changes of main passes this gate, although old commits touched it. A commit that another person made is not yours to undo: dispute the file. When a test is wrong, dispute it (ai-sdlc/responsibilities/green/dispute-a-frozen-test.md) and do not edit it.`,
    );
  });
}
