import { op } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import type { TrackerError } from '@better-effect/zf-model';
import type { CiJob, CiRun, CiRunReads, CiRunsPort, CiStep } from '@better-effect/zf-ports';
import { logLineOf } from './failed-log.ts';
import { ghTools } from './gh-tools.ts';
import type { GhContext } from './gh-tools.ts';
import { numberField, recordField, textField, textOrEmpty } from './row-fields.ts';
import { decodeAll } from './tracker-decode.ts';

const PAGE = 100;
const COMPLETED = 'completed';
const STARTED: readonly string[] = Object.freeze(['in_progress', COMPLETED]);

function toCiRun(row: unknown): CiRun | undefined {
  if (!isRecord(row)) return undefined;
  const id = numberField(row, 'id');
  const path = textField(row, 'path');
  const event = textField(row, 'event');
  const headSha = textField(row, 'head_sha');
  if (id === undefined || path === undefined || event === undefined || headSha === undefined) {
    return undefined;
  }
  const headBranch = textOrEmpty(row, 'head_branch');
  const headRepository = textOrEmpty(recordField(row, 'head_repository') ?? {}, 'full_name');
  return { id, path, event, headSha, headBranch, headRepository };
}

function toCiStep(row: unknown): CiStep | undefined {
  if (!isRecord(row)) return undefined;
  const name = textField(row, 'name');
  const status = textField(row, 'status');
  return name === undefined || status === undefined
    ? undefined
    : { name, done: status === COMPLETED, conclusion: textOrEmpty(row, 'conclusion') };
}

function toCiJob(row: unknown): CiJob | undefined {
  if (!isRecord(row)) return undefined;
  const id = numberField(row, 'id');
  const headSha = textField(row, 'head_sha');
  const status = textField(row, 'status');
  const listed = row['steps'] ?? [];
  const steps = isArray(listed) ? decodeAll(listed, toCiStep) : undefined;
  if (id === undefined || headSha === undefined || status === undefined || steps === undefined) {
    return undefined;
  }
  const started = STARTED.includes(status);
  return { id, headSha, started, done: status === COMPLETED, steps };
}

export function githubCiCancel(context: GhContext): NonNullable<CiRunsPort['cancelRun']> {
  const { api, call, done } = ghTools(context);
  return (runID) =>
    done(call(['api', '-X', 'POST', `${api}/actions/runs/${String(runID)}/cancel`]));
}

export function githubCiRuns(context: GhContext): CiRunReads {
  const { api, read, rows } = ghTools(context);
  const { repository } = context;
  return {
    runsOf: (sha) =>
      rows(
        'workflow runs of a commit',
        [
          'api',
          `${api}/actions/runs?head_sha=${encodeURIComponent(sha)}&per_page=${String(PAGE)}`,
          '--jq',
          '.workflow_runs[]',
        ],
        (lines) => decodeAll(lines, toCiRun),
      ),
    jobsOf: (runID) =>
      rows(
        'jobs of a workflow run',
        [
          'api',
          `${api}/actions/runs/${String(runID)}/jobs?per_page=${String(PAGE)}`,
          '--jq',
          '.jobs[]',
        ],
        (lines) => decodeAll(lines, toCiJob),
      ),
    jobLog: (jobID) =>
      op<{ errors: TrackerError }>('ci-job-log')(async (ctx) => {
        const args = ['run', 'view', '--job', String(jobID), '-R', repository, '--log-failed'];
        const text = await ctx.use(read(args));
        return text.split('\n').map(logLineOf).join('\n');
      }),
  };
}
