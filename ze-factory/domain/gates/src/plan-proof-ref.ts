import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { changesWorkflows } from './ci-trust.ts';

export const PROOF_BRANCH_PREFIX = 'zf-plan/';
export const PROOF_MESSAGE_LIMIT = 40_000;
const HEADS = 'refs/heads/';
const MAIN = 'origin/main';
const REMOTE_MOVED = 'remote-moved';
const CUT_NOTE = '\n(The rest of the report is cut.)\n';
const BASE_LINE: Readonly<RegExp> = Object.freeze(/^\W*Base:\W*([0-9a-f]{7,40})\b/mu);
const FIRST_SIGN: Readonly<RegExp> = Object.freeze(/^[A-Za-z0-9]/u);
const ISSUE_REF: Readonly<RegExp> = Object.freeze(/^refs\/heads\/zf-plan\/issue-(\d+)\//u);

export interface PlanProof {
  readonly patch: string;
  readonly text: string;
}

export function proofBranchOf(issue: number, runId: string): string {
  const safe = runId.replaceAll(/[^A-Za-z0-9@_-]/gu, '-');
  const name = FIRST_SIGN.test(safe) ? safe : `x${safe}`;
  return `${PROOF_BRANCH_PREFIX}issue-${String(issue)}/${name}`;
}

export function planBaseOf(plan: string): string | undefined {
  return BASE_LINE.exec(plan)?.[1];
}

export function proofMessageOf(text: string): string {
  const safe = text
    .replaceAll('\0', '')
    .replaceAll(/\/(?:Users|home)\/[^/\s"'`]+/gu, '~')
    .trim();
  return safe.length <= PROOF_MESSAGE_LIMIT
    ? safe
    : `${safe.slice(0, PROOF_MESSAGE_LIMIT)}${CUT_NOTE}`;
}

type ProofGit = Pick<
  GitPort,
  'commitFacts' | 'deleteRemoteRef' | 'diff' | 'fetch' | 'pushSha' | 'revParse' | 'treeCommit'
>;

export interface ProofSite {
  readonly git: ProofGit;
  readonly mainClone: string;
}

export function readProof(site: ProofSite, branch: string): Op<PlanProof | undefined> {
  const { git, mainClone } = site;
  return op('plan-proof-read')(async (ctx) => {
    const fetched = await ctx.use(attempt(git.fetch(branch)));
    if (fetched.kind === 'failed') return undefined;
    const sha = await ctx.use(attempt(git.revParse(`origin/${branch}`, mainClone)));
    if (sha.kind === 'failed' || sha.value === undefined) return undefined;
    const facts = await ctx.use(attempt(git.commitFacts(mainClone, sha.value)));
    if (facts.kind === 'failed') return undefined;
    const [parent, ...others] = facts.value.parents;
    if (parent === undefined || others.length > 0) return undefined;
    const diff = await ctx.use(attempt(git.diff(mainClone, `${parent}..${sha.value}`, false)));
    return diff.kind === 'failed' || diff.value.trim() === ''
      ? undefined
      : { patch: diff.value, text: facts.value.message };
  });
}

function timeOf(ref: string): string {
  return ref.slice(ref.lastIndexOf('@') + 1);
}

export function newestProof(
  site: ProofSite & { readonly git: Pick<GitPort, 'remoteRefs'> },
  issue: number,
): Op<PlanProof | undefined> {
  return op('plan-proof-newest')(async (ctx) => {
    const pattern = `${HEADS}${PROOF_BRANCH_PREFIX}issue-${String(issue)}/*`;
    const refs = await ctx.use(attempt(site.git.remoteRefs(pattern)));
    if (refs.kind === 'failed') return undefined;
    const newest = refs.value.toSorted((a, b) => timeOf(a).localeCompare(timeOf(b))).at(-1);
    return newest === undefined ? undefined : ctx.use(readProof(site, newest.slice(HEADS.length)));
  });
}

export type ProofPublished =
  | { readonly kind: 'published'; readonly branch: string; readonly sha: string }
  | { readonly kind: 'not-published'; readonly why: string };

export interface ProofPublish extends ProofSite {
  readonly issue: number;
  readonly runId: string;
  readonly plan: string;
  readonly proof: PlanProof;
}

function notPublished(why: string): ProofPublished {
  return { kind: 'not-published', why };
}

type ProofTree = { readonly sha: string; readonly ours: string } | { readonly why: string };

function proofTree(input: ProofPublish): Op<ProofTree> {
  return op('plan-proof-tree')(async (ctx) => {
    const base = planBaseOf(input.plan);
    const message = proofMessageOf(input.proof.text);
    let why = 'no base';
    for (const ours of base === undefined ? [MAIN] : [base, MAIN]) {
      const ask = { ours, patch: input.proof.patch, message };
      const made = await ctx.use(attempt(input.git.treeCommit(ask)));
      if (made.kind === 'failed') why = made.error.message;
      else if (made.value.kind === 'made') return { sha: made.value.sha, ours: made.value.ours };
      else why = made.value.kind === 'refused' ? made.value.why : 'conflict';
    }
    return { why: `the patch cannot be committed: ${why}` };
  });
}

function pushed(input: ProofPublish, sha: string, branch: string): Op<string | undefined> {
  const { git } = input;
  return op('plan-proof-push')(async (ctx) => {
    const first = await ctx.use(attempt(git.pushSha({ sha, branch })));
    if (first.kind === 'ok') return undefined;
    if (first.error.message !== REMOTE_MOVED) return first.error.message;
    await ctx.use(attempt(git.deleteRemoteRef({ ref: `${HEADS}${branch}`, sha: undefined })));
    const again = await ctx.use(attempt(git.pushSha({ sha, branch })));
    return again.kind === 'ok' ? undefined : again.error.message;
  });
}

export function publishProof(input: ProofPublish): Op<ProofPublished> {
  return op('plan-proof-publish')(async (ctx) => {
    const made = await ctx.use(proofTree(input));
    if ('why' in made) return notPublished(made.why);
    const { sha, ours } = made;
    const names = await ctx.use(attempt(input.git.diff(input.mainClone, `${ours}..${sha}`, true)));
    if (names.kind === 'failed') return notPublished(`the diff: ${names.error.message}`);
    if (changesWorkflows(names.value.split(/\r?\n/u))) {
      return notPublished('the patch changes a file under .github/');
    }
    const branch = proofBranchOf(input.issue, input.runId);
    const refused = await ctx.use(pushed(input, sha, branch));
    return refused === undefined
      ? { kind: 'published', branch, sha }
      : notPublished(`the push: ${refused}`);
  });
}

export function dropClosedProofs(
  git: Pick<GitPort, 'deleteRemoteRef' | 'remoteRefs'>,
  isClosed: (issue: number) => Op<boolean>,
): Op<readonly string[]> {
  return op('plan-proof-drop')(async (ctx) => {
    const refs = await ctx.use(attempt(git.remoteRefs(`${HEADS}${PROOF_BRANCH_PREFIX}*`)));
    if (refs.kind === 'failed') return [];
    const byIssue = Map.groupBy(refs.value, (ref) => Number(ISSUE_REF.exec(ref)?.[1] ?? 0));
    const dropped: string[] = [];
    for (const [issue, own] of byIssue) {
      if (issue === 0 || !(await ctx.use(isClosed(issue)))) continue;
      for (const ref of own) {
        const done = await ctx.use(attempt(git.deleteRemoteRef({ ref, sha: undefined })));
        if (done.kind === 'ok') dropped.push(ref);
      }
    }
    return dropped;
  });
}
