import { op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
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

type Files = { readonly kind: 'files'; readonly files: readonly string[] } | Fault;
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

function files(list: readonly string[]): Files {
  return { kind: 'files', files: list };
}

function ownFiles(git: GitPort, commits: readonly string[]): Op<Files> {
  return op('gate-frozen-own')(async (ctx) => {
    const found: string[] = [];
    for (const commit of commits) {
      const changed = await ctx.use(attempt(git.changedFiles(`${commit}^`, commit, [])));
      if (changed.kind === 'failed') return { kind: 'fault', why: changed.error.message };
      found.push(...changed.value);
    }
    return files(found);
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

function handFiles(g: FrozenSite, merge: string): Op<Files> {
  return op('gate-frozen-merge')(async (ctx) => {
    const { git } = g.d;
    const parents = await ctx.use(parentsOf(git, g.i.mainClone, merge));
    if ('kind' in parents) return parents;
    const check = await ctx.use(attempt(git.mergeCheck(parents.first, parents.second)));
    if (check.kind === 'failed') return { kind: 'fault', why: check.error.message };
    const changed = await ctx.use(attempt(git.changedFiles(check.value.tree, merge, [])));
    if (changed.kind === 'failed') return { kind: 'fault', why: changed.error.message };
    const resolved = check.value.kind === 'conflict' ? check.value.files : [];
    return files(changed.value.filter((file) => !resolved.includes(file)));
  });
}

interface Listed {
  readonly kind: 'listed';
  readonly own: readonly string[];
  readonly all: readonly string[];
}

function listed(g: FrozenSite, frozenSha: string, head: string): Op<Listed | Fault> {
  return op('gate-frozen-list')(async (ctx) => {
    const exclude = [frozenSha, 'origin/main'];
    const cwd = g.i.mainClone;
    const own = await ctx.use(
      attempt(g.d.git.listCommits(cwd, { include: head, exclude, noMerges: true })),
    );
    const all = await ctx.use(
      attempt(g.d.git.listCommits(cwd, { include: head, exclude, noMerges: false })),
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

function gathered(g: FrozenSite, frozenSha: string, head: string): Op<Files> {
  return op('gate-frozen-gather')(async (ctx) => {
    const { git } = g.d;
    const found = await ctx.use(listed(g, frozenSha, head));
    if (found.kind === 'fault') return found;
    const names: string[] = [];
    const commits = await ctx.use(ownFiles(git, found.own));
    if (commits.kind === 'fault') return commits;
    names.push(...commits.files);
    for (const merge of found.all.filter((sha) => !found.own.includes(sha))) {
      const hand = await ctx.use(handFiles(g, merge));
      if (hand.kind === 'fault') return hand;
      names.push(...hand.files);
    }
    return files([...new Set(names)]);
  });
}

export function frozenPaths(g: FrozenSite): Op<Step> {
  return op('gate-frozen-paths')(async (ctx) => {
    const { frozenSha } = g.i;
    if (frozenSha === undefined) return { kind: 'ok' };
    const patterns = compiled(g.i.commands.frozenPaths);
    if (patterns === undefined) {
      return toolFault('frozen-paths', 'a frozen path pattern is no regular expression');
    }
    const head = await ctx.use(attempt(g.d.git.head(g.i.worktree)));
    if (head.kind === 'failed') return toolFault('frozen-paths', head.error.message);
    const found = await ctx.use(gathered(g, frozenSha, head.value));
    if (found.kind === 'fault') return toolFault('frozen-paths', found.why);
    const touched = found.files.filter((file) => patterns.some((pattern) => pattern.test(file)));
    if (touched.length === 0) return { kind: 'ok' };
    return followUp(
      'frozen-paths',
      `GREEN changed frozen paths in its own commits since the RED commit ${frozenSha.slice(0, SHORT)}: ${namesOf(touched)}. Undo each change that your own commits made to them, and keep every line that came from main. When a test is wrong, dispute it (ai-sdlc/responsibilities/green/dispute-a-frozen-test.md) and do not edit it.`,
    );
  });
}
