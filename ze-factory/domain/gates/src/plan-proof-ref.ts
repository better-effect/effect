import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { PROOF_BRANCH_WORDS, attempt, plainText, secretShapeIn } from '@better-effect/zf-model';
import type { GitError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { changesWorkflows } from './ci-trust.ts';
import { isPlanned, plannedFilesOf } from './planned-files.ts';
import { safePatchOf } from './proof-patch.ts';
import type { SafePatch } from './proof-patch.ts';

export const PROOF_BRANCH_PREFIX = 'zf-plan/';
export const PROOF_MESSAGE_LIMIT = 40_000;
const HEADS = 'refs/heads/';
const MAIN = 'origin/main';
const CUT_NOTE = '\n(The rest of the report is cut.)\n';
const BASE_LINE: Readonly<RegExp> = Object.freeze(/^\W*Base:\W*([0-9a-f]{7,40})\b/mu);
const FIRST_SIGN: Readonly<RegExp> = Object.freeze(/^[A-Za-z0-9]/u);
const PROOF_BRANCH: Readonly<RegExp> = Object.freeze(new RegExp(`^${PROOF_BRANCH_WORDS}$`, 'u'));
const MACHINE_END = '(?:\\.(?:local|lan|home))?';
const WORD_MIN = 3;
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

export interface PrivateWords {
  readonly homes: readonly string[];
  readonly words: readonly string[];
}

export function privateWordsOf(runId: string, paths: readonly string[]): PrivateWords {
  const homes = [
    ...new Set(paths.flatMap((path) => /^\/(?:Users|home)\/[^/]+/u.exec(path)?.[0] ?? [])),
  ];
  const users = homes.map((home) => home.slice(home.lastIndexOf('/') + 1));
  const [agent = ''] = runId.split('@');
  const words = [...agent.split('/').slice(0, -1), ...users].filter(
    (word) => word.length >= WORD_MIN,
  );
  return { homes, words: [...new Set(words)].toSorted((a, b) => b.length - a.length) };
}

function withoutWord(text: string, word: string): string {
  const name = word.replaceAll(/[\\^$.*+?()[\]{}|]/gu, (sign) => `\\${sign}`);
  const pattern = new RegExp(`(?<![A-Za-z0-9])${name}(?![A-Za-z0-9])${MACHINE_END}`, 'giu');
  return text.replaceAll(pattern, () => '<name>');
}

export function proofMessageOf(text: string, words: readonly string[] = []): string {
  const plain = plainText(text)
    .replaceAll('\0', '')
    .replaceAll(/\/(?:Users|home)\/[^/\s"'`]+/gu, '~')
    .replaceAll(/\b[A-Z]:[\\/]+Users[\\/]+[^\\/\s"'`]+/giu, '~')
    .replaceAll(/(?:\/private)?\/var\/folders\/[^/\s]+\/[^/\s"'`]+/gu, '<tmp>')
    .replaceAll(/[\w.%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?![\w-])/gu, '<mail>');
  let named = plain;
  for (const word of words) named = withoutWord(named, word);
  const safe = named.trim();
  return safe.length <= PROOF_MESSAGE_LIMIT
    ? safe
    : `${safe.slice(0, PROOF_MESSAGE_LIMIT)}${CUT_NOTE}`;
}

type ProofGit = Pick<GitPort, 'commitFacts' | 'diff' | 'fetch' | 'revParse'>;
type PublishGit = Pick<
  GitPort,
  'countCommits' | 'createRemoteRef' | 'deleteRemoteRef' | 'diff' | 'remoteHead' | 'treeCommit'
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

export interface ProofPublish {
  readonly git: PublishGit;
  readonly mainClone: string;
  readonly issue: number;
  readonly runId: string;
  readonly plan: string;
  readonly proof: PlanProof & { readonly report: string };
  readonly hidden: PrivateWords;
  readonly isTest: (file: string) => boolean;
  readonly made: readonly string[];
  readonly remember: (sha: string) => Op<boolean>;
  readonly holdsClaim: () => Op<boolean>;
}

function notPublished(why: string): ProofPublished {
  return { kind: 'not-published', why };
}

type Commit = { readonly sha: string; readonly ours: string } | { readonly why: string };

function messageFor(input: ProofPublish, safe: SafePatch): string {
  const left =
    safe.left.length === 0
      ? ''
      : `The runner left these files out of the patch, because the plan does not list them: ${safe.left.join(', ')}. The report is from a run of the whole patch.\n\n`;
  return proofMessageOf(`${left}${input.proof.text}`, input.hidden.words);
}

function isOnMain(input: ProofPublish, sha: string): Op<boolean> {
  return op('plan-proof-on-main')(async (ctx) => {
    const ahead = await ctx.use(
      attempt(input.git.countCommits(input.mainClone, `${MAIN}..${sha}`)),
    );
    return ahead.kind === 'ok' && ahead.value === 0;
  });
}

function proofCommit(input: ProofPublish, safe: SafePatch): Op<Commit> {
  return op('plan-proof-commit')(async (ctx) => {
    const base = planBaseOf(input.plan);
    const message = messageFor(input, safe);
    let why = 'no base';
    for (const ours of base === undefined ? [MAIN] : [base, MAIN]) {
      if (!(await ctx.use(isOnMain(input, ours)))) {
        why = `${ours} is no commit of main`;
        continue;
      }
      const ask = { ours, patch: safe.patch, message };
      const made = await ctx.use(attempt(input.git.treeCommit(ask)));
      if (made.kind === 'failed') why = made.error.message;
      else if (made.value.kind === 'made') return { sha: made.value.sha, ours: made.value.ours };
      else why = made.value.kind === 'refused' ? made.value.why : 'conflict';
    }
    return { why: `the patch cannot be committed: ${why}` };
  });
}

function commitFault(
  input: ProofPublish,
  made: { readonly sha: string; readonly ours: string },
  safe: SafePatch,
): Op<string | undefined> {
  return op('plan-proof-commit-check')(async (ctx) => {
    const range = `${made.ours}..${made.sha}`;
    const diff = await ctx.use(attempt(input.git.diff(input.mainClone, range, false)));
    if (diff.kind === 'failed') return `the diff: ${diff.error.message}`;
    const rules = { wanted: () => true, homes: input.hidden.homes };
    const real = safePatchOf(diff.value, rules);
    if ('why' in real) return real.why;
    if (changesWorkflows(real.files)) return 'the patch changes a file under .github/';
    return real.files.every((file) => safe.files.includes(file))
      ? undefined
      : 'the commit changes a file that the patch does not name';
  });
}

type Made = 'created' | 'exists';

function replaced(input: ProofPublish, sha: string, branch: string): Op<Made, GitError> {
  const { git, made } = input;
  const ref = `${HEADS}${branch}`;
  return op<{ errors: GitError }>('plan-proof-replace')(async (ctx) => {
    const first = await ctx.use(git.createRemoteRef({ ref, sha }));
    if (first === 'created') return first;
    const head = await ctx.use(git.remoteHead(branch));
    if (head === undefined || !made.includes(head)) return 'exists';
    const dropped = await ctx.use(git.deleteRemoteRef({ ref, sha: head }));
    return dropped === 'moved' ? 'exists' : ctx.use(git.createRemoteRef({ ref, sha }));
  });
}

function pushed(input: ProofPublish, sha: string, branch: string): Op<string | undefined> {
  return op('plan-proof-push')(async (ctx) => {
    if (!PROOF_BRANCH.test(branch)) return 'the name is no proof branch';
    if (!(await ctx.use(input.remember(sha)))) return 'the run folder cannot keep the sha';
    if (!(await ctx.use(input.holdsClaim()))) return 'this runner does not hold the claim';
    const done = await ctx.use(attempt(replaced(input, sha, branch)));
    if (done.kind === 'failed') return done.error.message;
    return done.value === 'created' ? undefined : 'the branch exists and this run did not make it';
  });
}

export function publishProof(input: ProofPublish): Op<ProofPublished> {
  return op('plan-proof-publish')(async (ctx) => {
    const { proof, hidden, plan } = input;
    const shape = secretShapeIn(`${proof.text}\n${proof.report}`);
    if (shape !== undefined) return notPublished(`the report holds ${shape}`);
    const planned = plannedFilesOf(plan);
    const wanted = (file: string): boolean => input.isTest(file) || isPlanned(planned, file);
    const safe = safePatchOf(proof.patch, { wanted, homes: hidden.homes });
    if ('why' in safe) return notPublished(safe.why);
    const made = await ctx.use(proofCommit(input, safe));
    if ('why' in made) return notPublished(made.why);
    const fault = await ctx.use(commitFault(input, made, safe));
    if (fault !== undefined) return notPublished(fault);
    const branch = proofBranchOf(input.issue, input.runId);
    const refused = await ctx.use(pushed(input, made.sha, branch));
    return refused === undefined
      ? { kind: 'published', branch, sha: made.sha }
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
