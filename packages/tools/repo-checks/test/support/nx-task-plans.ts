import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { panic } from '@better-effect/kernel';
import { matchesGlob } from './nx-input-coverage.ts';

export type TaskPlans = ReadonlyMap<string, readonly string[]>;

const WORKSPACE = '{workspaceRoot}/';
const WORKSPACE_SET = /^workspace:\[(?<globs>.*)\]$/u;
const PROJECT_SET = /^(?!npm:)[^:]+:(?<globs>.*[*./].*)$/u;

function globsOf(entry: string): readonly string[] {
  const listed =
    WORKSPACE_SET.exec(entry)?.groups?.['globs'] ?? PROJECT_SET.exec(entry)?.groups?.['globs'];
  return (listed ?? '')
    .split(',')
    .filter((glob) => glob !== '')
    .map((glob) => glob.replace(WORKSPACE, ''));
}

function holds(globs: readonly string[], file: string): boolean {
  const matches = (glob: string): boolean => matchesGlob(file, glob);
  const refused = globs.filter((glob) => glob.startsWith('!')).map((glob) => glob.slice(1));
  return globs.some((glob) => !glob.startsWith('!') && matches(glob)) && !refused.some(matches);
}

export function planWatches(plan: readonly string[], file: string): boolean {
  return plan.some((entry) => holds(globsOf(entry), file));
}

export function plansOf(printed: unknown): TaskPlans {
  const plans = isRecord(printed) ? printed['taskPlans'] : undefined;
  if (!isRecord(plans)) return panic(new Error('nx printed no task plans'));
  return new Map(
    Object.entries(plans).map(([task, plan]): [string, readonly string[]] => [
      task,
      isArray(plan) ? plan.filter(isString) : [],
    ]),
  );
}

export function taskPlans(root: string, targets: readonly string[]): TaskPlans {
  const folder = mkdtempSync(path.join(tmpdir(), 'nx-plans-'));
  try {
    const file = path.join(folder, 'graph.json');
    execFileSync('pnpm', ['nx', 'run-many', '-t', ...targets, `--graph=${file}`], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, NX_DAEMON: 'false', NX_NO_CLOUD: 'true' },
    });
    return plansOf(JSON.parse(readFileSync(file, 'utf8')));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
