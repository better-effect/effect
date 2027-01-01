import type { ExecOutput } from '@better-effect/zf-ports';
import type { ContractKnown } from '@better-effect/zf-testkit';

export interface IssueRow {
  readonly id: number;
  readonly number: number;
  title: string;
  body: string;
  labels: string[];
  readonly createdBy?: string;
}

export interface CommentRow {
  readonly id: number;
  readonly issue: number;
  body: string;
}

export interface PullRow {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  draft: boolean;
  readonly branch: string;
  readonly sha: string;
  labels: string[];
}

export interface World {
  readonly events: { number: number; event: string; label: { name: string }; created_at: string }[];
  readonly issues: IssueRow[];
  readonly comments: CommentRow[];
  readonly pulls: PullRow[];
  readonly refs: string[];
  counter: number;
}

export const SEED_SHA = 'c'.repeat(40);
export const HOST_URL = 'https://github.com/octo/repo';
export const REPOSITORY = 'octo/repo';

export function ok(stdout: string): ExecOutput {
  return { code: 0, stdout, stderr: '' };
}

export function refused(stderr: string): ExecOutput {
  return { code: 1, stdout: '', stderr };
}

export function notFound(): ExecOutput {
  return refused('gh: Not Found (HTTP 404)');
}

export function newWorld(known: ContractKnown): World {
  return {
    events: [],
    issues: [
      {
        id: 7000 + known.issue,
        number: known.issue,
        title: 'known issue',
        body: 'text',
        labels: ['state:plan'],
      },
    ],
    comments: [],
    pulls: [
      {
        number: known.pull,
        title: 'known pull',
        body: 'text',
        draft: false,
        branch: `issue-${String(known.issue)}`,
        sha: SEED_SHA,
        labels: [],
      },
    ],
    refs: [],
    counter: 100,
  };
}

export function nextNumber(world: World): number {
  world.counter += 1;
  return world.counter;
}
