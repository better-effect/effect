import { err, ok } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { JobFault, PassPlan } from '@better-effect/zf-job-contract';
import { jobPortsKit } from '@better-effect/zf-job-contract/testkit';
import type { JobPortsKit, KitOver } from '@better-effect/zf-job-contract/testkit';
import { HOUR_MS, TrackerError, isoOf, runIDOf } from '@better-effect/zf-model';
import type { BoardIssue, TrackerComment } from '@better-effect/zf-model';
import type { HeldItem, TrackerPort } from '@better-effect/zf-ports';
import { SAMPLE_TIME, fakeGit, sampleIssue } from '@better-effect/zf-testkit';
import type { FakeGit } from '@better-effect/zf-testkit';
import { polishJob } from '../../src/job.ts';
import { HEAD, comment, traceBody } from './notes.ts';

export const BASE = 'b'.repeat(40);
export const POLISH_ISSUE = 3070;
export const POLISH_TITLE = 'docs(process): polish the process from the trace notes';
const ROOT = 'c'.repeat(40);

export const ago = (hours: number): string => isoOf(SAMPLE_TIME - hours * HOUR_MS);

export interface Commit {
  readonly hours: number;
  readonly files: readonly string[];
}

export interface Note {
  readonly issue: number;
  readonly pages: readonly string[];
  readonly hours?: number;
  readonly updated?: number;
  readonly wip?: 'kept' | 'gone' | 'empty';
}

export interface Seed {
  readonly notes?: readonly Note[];
  readonly files?: readonly string[];
  readonly commits?: readonly Commit[];
  readonly markers?: readonly string[];
  readonly markerHours?: number;
  readonly polishIssue?: boolean;
  readonly extra?: readonly BoardIssue[];
  readonly options?: KitOver['options'];
  readonly stored?: unknown;
  readonly mainGone?: boolean;
  readonly noParent?: boolean;
}

export const threeNotes = (page: string, first = 1, hours = 1): readonly Note[] =>
  [first, first + 1, first + 2].map((issue) => ({ issue, pages: [page], hours }));

function onBoard(number: number, updated: number, over: Partial<BoardIssue> = {}): BoardIssue {
  return {
    number,
    title: `Issue ${String(number)}`,
    labels: [],
    createdAt: ago(1000),
    updatedAt: ago(updated),
    body: '',
    blockedBy: 0,
    blocking: 0,
    ...over,
  };
}

const linesOf = (note: Note): readonly string[] =>
  note.pages.map((page) => `guess in ${page}: which one`);

const shaOf = (note: Note): string => String(note.issue).padStart(40, 'a');

const folderOf = (note: Note): string => `.wip/a-b-c-${String(note.issue)}`;

function noteText(note: Note): string {
  if (note.wip === undefined) return traceBody(linesOf(note));
  const branch = `wip/${String(note.issue)}`;
  return `${HEAD}\nwip: branch=${branch} sha=${shaOf(note)} folder=${folderOf(note)}`;
}

function commentsOf(seed: Seed): Record<number, TrackerComment[]> {
  const all: Record<number, TrackerComment[]> = {};
  for (const note of seed.notes ?? []) {
    const at = ago(note.hours ?? 1);
    all[note.issue] = [
      ...(all[note.issue] ?? []),
      comment(noteText(note), { createdAt: at, updatedAt: at }),
    ];
  }
  const at = ago(seed.markerHours ?? 2);
  all[POLISH_ISSUE] = (seed.markers ?? []).map((lines) =>
    comment(`POLISH until=${at} fix=1\n${lines}`, { createdAt: at, updatedAt: at }),
  );
  return all;
}

function boardOf(seed: Seed): readonly BoardIssue[] {
  const byNumber = new Map<number, BoardIssue>();
  for (const note of seed.notes ?? []) {
    byNumber.set(note.issue, onBoard(note.issue, note.updated ?? note.hours ?? 1));
  }
  const polish =
    seed.polishIssue === false
      ? []
      : [
          onBoard(POLISH_ISSUE, 1, {
            title: POLISH_TITLE,
            labels: ['kind:process-polish'],
          }),
        ];
  return [...byNumber.values(), ...polish, ...(seed.extra ?? [])];
}

function gitOf(seed: Seed): FakeGit {
  const commits = (seed.commits ?? []).toSorted((a, b) => a.hours - b.hours);
  const shas = commits.map((_, at) => String(at + 1).padStart(40, '0'));
  const parents = Object.fromEntries(
    shas.map((sha, at) => [sha, seed.noParent === true ? [] : [shas[at + 1] ?? ROOT]]),
  );
  const kept = (seed.notes ?? []).filter((note) => note.wip === 'kept' || note.wip === 'empty');
  const files = Object.fromEntries([
    ...(seed.files ?? []).map((path) => [`${BASE}:${path}`, 'x'] as const),
    ...kept.map((note) => {
      const text = note.wip === 'empty' ? '' : traceBody(linesOf(note));
      return [`${shaOf(note)}:${folderOf(note)}/trace.md`, text] as const;
    }),
  ]);
  const remote = seed.mainGone === true ? {} : { 'origin/main': BASE };
  const real = fakeGit({ remote, files, parents });
  return {
    ...real,
    listCommits: (cwd, range) => async (ctx) => {
      const made = await real.listCommits(cwd, range)(ctx);
      if (made.kind !== 'ok') return made;
      const since = Date.parse(range.since ?? '');
      return ok(shas.filter((_, at) => Date.parse(ago(commits[at]?.hours ?? 0)) >= since));
    },
    changedFiles: (from, to, paths) => async (ctx) => {
      const made = await real.changedFiles(from, to, paths)(ctx);
      if (made.kind !== 'ok') return made;
      const before = shas.indexOf(from);
      const newer = commits.slice(0, before === -1 ? commits.length : before);
      const under = (file: string): boolean =>
        paths.some((path) => file === path || file.startsWith(`${path}/`));
      return ok([...new Set(newer.flatMap((commit) => commit.files).filter(under))]);
    },
  };
}

export interface World {
  readonly kit: JobPortsKit;
  readonly git: FakeGit;
  readonly unreadable: Set<number>;
  readonly bare: Set<number>;
  readonly batches: (readonly number[])[];
  lostBatches: boolean;
}

export function world(seed: Seed = {}): World {
  const notes = seed.notes ?? [];
  const numbers = [...new Set([...notes.map((note) => note.issue), POLISH_ISSUE])];
  const kit = jobPortsKit({
    job: 'polish',
    issues: numbers.map((number) => sampleIssue({ number })),
    comments: commentsOf(seed),
    config: {
      processFolder: 'ai-sdlc',
      processEntry: 'AGENTS.md',
      jobsFolder: 'ze-factory/jobs',
    },
    ...(seed.options === undefined ? {} : { options: seed.options }),
    stored: seed.stored,
  });
  kit.board.issues = boardOf(seed);
  const unreadable = new Set<number>();
  const bare = new Set<number>();
  const batches: (readonly number[])[] = [];
  const real = kit.tracker;
  const lost = { message: 'cut', class: 'outage', status: undefined, write: false } as const;
  const comments: TrackerPort['comments'] = (n, since) => async (ctx) =>
    unreadable.has(n) ? err(new TrackerError(lost)) : real.comments(n, since)(ctx);
  const heldItems: NonNullable<TrackerPort['heldItems']> = (wanted) => async () => {
    batches.push(wanted);
    if (made.lostBatches) return Promise.resolve(err(new TrackerError(lost)));
    const items = new Map<number, HeldItem>();
    for (const n of wanted) {
      const issue = real.issueOf(n);
      const list = bare.has(n) || unreadable.has(n) ? undefined : real.commentsOf(n);
      if (issue !== undefined) items.set(n, { issue, comments: list });
    }
    return Promise.resolve(ok(items));
  };
  const git = gitOf(seed);
  const ports = { ...kit.ports, tracker: { ...real, comments, heldItems }, git };
  const made: World = {
    kit: { ...kit, ports },
    git,
    unreadable,
    bare,
    batches,
    lostBatches: false,
  };
  return made;
}

export const run = async (
  at: World,
  runId = at.kit.pass.runId,
): Promise<Result<PassPlan, JobFault>> =>
  polishJob.prepare(at.kit.ports, { ...at.kit.pass, runId })({});

export const nextRun = (at: World): string => runIDOf('next', at.kit.clock.now());
