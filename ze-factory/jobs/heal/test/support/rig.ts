import { expect } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import type { JSONValue, TrackerComment } from '@better-effect/zf-model';
import type { JobPass, PassPlan } from '@better-effect/zf-job-contract';
import { boardIssue, jobPortsKit } from '@better-effect/zf-job-contract/testkit';
import type { JobPortsKit } from '@better-effect/zf-job-contract/testkit';
import { HOUR_MS } from '@better-effect/zf-model';
import { SAMPLE_REPOSITORY, SAMPLE_TIME, fakeGit, sampleIssue } from '@better-effect/zf-testkit';
import { healJob } from '../../src/job.ts';

export const HOUR = HOUR_MS;

export const at = (offset: number): string => new Date(SAMPLE_TIME + offset).toISOString();

export const hoursAgo = (hours: number): string => at(-hours * HOUR);

let ids = 0;

export function said(body: string, hours = 1, trusted = true): TrackerComment {
  ids += 1;
  return {
    id: ids,
    url: `https://github.com/${SAMPLE_REPOSITORY}/issues/7#issuecomment-${String(ids)}`,
    author: 'worker',
    createdAt: hoursAgo(hours),
    updatedAt: hoursAgo(hours),
    body,
    trusted,
  };
}

export interface RunSeed {
  readonly stage?: string;
  readonly outcome?: string;
  readonly hours?: number;
  readonly run?: string;
  readonly gate?: string;
  readonly cause?: string;
  readonly note?: string;
  readonly trusted?: boolean;
}

export const SESSION_GAP = 4 * HOUR;

let runIds = 0;

const placeOf = (stage: string): string => (stage === '' ? '' : `stage=${stage} round=1 `);

export function trace(seed: RunSeed = {}): TrackerComment {
  runIds += 1;
  const { stage = 'green', outcome = 'completed', hours = 1, gate = 'none', trusted = true } = seed;
  const id = seed.run ?? `w@20261221T${String(runIds).padStart(6, '0')}Z`;
  return said(
    `TRACE worker=w model=m run=${id} outcome=${outcome} off-path=0 tokens=1 cost=1.5000 ${placeOf(stage)}ended=${hoursAgo(hours)} class=${seed.cause ?? 'none'} gate=${gate}${seed.note ?? ''}`,
    hours,
    trusted,
  );
}

export const traces = (count: number, seed: RunSeed = {}): readonly TrackerComment[] =>
  Array.from({ length: count }, (_, index) =>
    trace({ ...seed, hours: (seed.hours ?? 1) + index / 100 }),
  );

export const ladder = (steps: readonly string[], from = 40): readonly TrackerComment[] =>
  steps.map((stage, index) => trace({ stage, hours: from - index }));

export interface Item {
  readonly number: number;
  readonly labels?: readonly string[];
  readonly title?: string;
  readonly updatedAt?: string | null;
  readonly comments?: readonly TrackerComment[];
}

export interface Seed {
  readonly items?: readonly Item[];
  readonly options?: JSONValue;
  readonly stored?: unknown;
  readonly files?: Readonly<Record<string, string>>;
}

export const labelsOf = (item: Item): readonly string[] => item.labels ?? ['stage:green'];

function boardOf(item: Item) {
  const updatedAt = item.updatedAt === undefined ? hoursAgo(1) : item.updatedAt;
  return boardIssue(item.number, labelsOf(item), {
    title: item.title ?? `Issue ${String(item.number)}`,
    ...(updatedAt === null ? {} : { updatedAt }),
  });
}

export interface Passed {
  readonly plan: PassPlan;
  readonly runId: string;
}

export interface Rig extends Omit<JobPortsKit, 'pass'> {
  readonly kit: JobPortsKit;
  readonly pass: (over?: Partial<JobPass>) => Promise<Passed>;
  readonly completedPass: () => Promise<PassPlan>;
  readonly set: (changed: readonly Item[]) => void;
  readonly touch: (number: number, labels?: readonly string[]) => void;
  readonly add: (number: number, comments: readonly TrackerComment[]) => void;
}

export function rig(seed: Seed = {}): Rig {
  const items = seed.items ?? [];
  const git = fakeGit(seed.files === undefined ? {} : { files: seed.files });
  const plain = jobPortsKit({
    job: 'heal',
    issues: items.map((item) =>
      sampleIssue({
        number: item.number,
        labels: [...labelsOf(item)],
        title: item.title ?? `Issue ${String(item.number)}`,
      }),
    ),
    comments: Object.fromEntries(items.map((item) => [item.number, item.comments ?? []])),
    ...(seed.options === undefined ? {} : { options: seed.options }),
    stored: seed.stored,
  });
  const kit = { ...plain, git, ports: { ...plain.ports, git } };
  kit.board.issues = items.map(boardOf);
  let passes = 0;
  const nextPass = (): JobPass => {
    passes += 1;
    return {
      ...kit.pass,
      runId: `${kit.pass.runId}-${String(passes)}`,
      mayGoOn: () => true,
    };
  };
  const pass = async (over: Partial<JobPass> = {}) => {
    const given = { ...nextPass(), ...over };
    const done = await run(healJob.prepare(kit.ports, given), {});
    if (done.kind !== 'ok') return panic(new Error(`the pass ended ${done.kind}`));
    return { plan: done.value, runId: given.runId };
  };
  const completedPass = async (): Promise<PassPlan> => {
    const { plan, runId } = await pass();
    kit.completed.add(runId);
    if (plan.kind === 'ask-model') await kit.clock.advance(SESSION_GAP);
    return plan;
  };
  const set = (changed: readonly Item[]): void => {
    kit.board.issues = changed.map(boardOf);
  };
  const touch = (number: number, labels: readonly string[] = ['stage:green']): void => {
    kit.board.issues = kit.board.issues.map((issue) =>
      issue.number === number
        ? { ...issue, labels, updatedAt: new Date(kit.clock.now() + ids).toISOString() }
        : issue,
    );
    kit.tracker.setLabels(number, [...labels]);
  };
  const add = (number: number, comments: readonly TrackerComment[]): void => {
    for (const comment of comments) kit.tracker.addComment(number, comment);
    touch(number, kit.board.issues.find((issue) => issue.number === number)?.labels);
  };
  return { ...kit, kit, pass, completedPass, set, touch, add };
}

export interface SignRow {
  readonly sign: string;
  readonly facts: unknown;
}

export interface RunRow {
  readonly at: string;
  readonly stage: string;
  readonly outcome: string;
  readonly class: string;
  readonly gate: string;
  readonly cost: number | string;
  readonly run: string;
}

export interface HitRow {
  readonly issue: number;
  readonly title: string;
  readonly stage?: string;
  readonly signs: readonly SignRow[];
  readonly cause: string;
  readonly comment?: { readonly firstLine: string; readonly stands: boolean };
  readonly runs: readonly RunRow[];
}

export interface ClaimRow {
  readonly issue: number;
  readonly stage: string;
  readonly since: string;
  readonly head: string;
}

export interface HitsFile {
  readonly version: number;
  readonly at: string;
  readonly hits: readonly HitRow[];
  readonly gates: readonly {
    readonly gate: string;
    readonly issues: number;
    readonly step: number;
  }[];
  readonly claims: readonly ClaimRow[];
  readonly notRead: number;
  readonly weekly: boolean;
}

const isHitsFile = (value: unknown): value is HitsFile =>
  typeof value === 'object' && value !== null && 'hits' in value && 'gates' in value;

export function fileOf(plan: PassPlan): HitsFile {
  if (plan.kind !== 'ask-model') return panic(new Error(`no session: ${plan.summary}`));
  const [input] = plan.inputs;
  if (input?.kind !== 'file') return panic(new Error('no file'));
  expect(input.name).toBe('hits.json');
  return isHitsFile(input.value) ? input.value : panic(new Error('not hits.json'));
}

export const sentOf = (plan: PassPlan): readonly number[] =>
  plan.kind === 'done' ? [] : fileOf(plan).hits.map((hit) => hit.issue);

export const signNames = (plan: PassPlan, issue: number): readonly string[] =>
  plan.kind === 'done'
    ? []
    : (fileOf(plan)
        .hits.find((hit) => hit.issue === issue)
        ?.signs.map((row) => row.sign)
        .toSorted() ?? []);

export async function signsFor(item: Omit<Item, 'number'>): Promise<readonly string[]> {
  const { plan } = await rig({ items: [{ ...item, number: 7 }] }).pass();
  return signNames(plan, 7);
}

export interface GateSeen {
  readonly gate: string;
  readonly step: number;
}

export const gatesFor = async (items: readonly Item[]): Promise<readonly GateSeen[]> => {
  const { plan } = await rig({ items }).pass();
  return plan.kind === 'done' ? [] : fileOf(plan).gates.map(({ gate, step }) => ({ gate, step }));
};
