import path from 'node:path';
import { op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isNumber, isRecord } from '@better-effect/kernel/guards';
import type { ExecError, ToolStartsConfig } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput, HeavyJobs } from '@better-effect/zf-ports';
import { targetPlanOf } from './tool-target.ts';
import type { TargetAsk, TargetPlan } from './tool-target.ts';

export const NX_ENTRY = 'node_modules/nx/dist/bin/nx.js';
export const PNPM_STATE = 'node_modules/.pnpm-workspace-state-v1.json';
export const NX_GRAPH = '.nx/workspace-data/project-graph.json';
export const PLUGINS_INSIDE = Object.freeze({ NX_ISOLATE_PLUGINS: 'false' });
const STATIC_OUTPUT = '--output-style=static';
const PROJECT_FILE = 'project.json';
const JUDGED_BY_NX = 'typecheck';
const RUN_WORDS = 4;

export interface ToolFiles {
  readonly read: (file: string) => string | undefined;
  readonly changedAt: (file: string) => number | undefined;
}

export interface ToolPlace {
  readonly config: ToolStartsConfig;
  readonly files: ToolFiles;
}

export function installIsCurrent(place: ToolPlace, tree: string): boolean {
  const { config, files } = place;
  const { installFiles = [] } = config;
  if (installFiles.length === 0) return false;
  const parsed = settleSync((): unknown =>
    JSON.parse(files.read(path.join(tree, PNPM_STATE)) ?? ''),
  );
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return false;
  const { projects, lastValidatedTimestamp: at } = parsed.value;
  if (!isRecord(projects) || !isNumber(at) || !Object.hasOwn(projects, tree)) return false;
  const watched = [
    ...Object.keys(projects).map((folder) => path.join(folder, 'package.json')),
    ...installFiles.map((name) => path.join(tree, name)),
  ];
  return watched.every((file) => {
    const changed = files.changedAt(file);
    return changed !== undefined && changed <= at;
  });
}

function isNxCall(input: ExecInput): input is ExecInput & { readonly cwd: string } {
  return (
    path.basename(input.command) === 'pnpm' && input.args[0] === 'nx' && input.cwd !== undefined
  );
}

export function directNxInput(place: ToolPlace, input: ExecInput): ExecInput {
  if (!isNxCall(input)) return input;
  const entry = path.join(input.cwd, NX_ENTRY);
  if (place.files.changedAt(entry) === undefined || !installIsCurrent(place, input.cwd)) {
    return input;
  }
  return {
    ...input,
    command: 'node',
    args: [entry, ...input.args.slice(1)],
    env: { ...input.env, ...PLUGINS_INSIDE },
    ...(input.ownEnv === undefined ? {} : { ownEnv: { ...input.ownEnv, ...PLUGINS_INSIDE } }),
  };
}

function askOf(input: ExecInput): TargetAsk | undefined {
  if (!isNxCall(input) || input.logFile !== undefined) return undefined;
  const [, verb, named = '', style] = input.args;
  const isPlain = verb === 'run' && style === STATIC_OUTPUT && input.args.length === RUN_WORDS;
  const [project = '', target = '', ...more] = named.split(':');
  return isPlain && more.length === 0 ? { tree: input.cwd, project, target } : undefined;
}

function planOf(place: ToolPlace, ask: TargetAsk): TargetPlan | undefined {
  const { config, files } = place;
  const { tree } = ask;
  const { nxFile } = config;
  if (nxFile === undefined || !installIsCurrent(place, tree)) return undefined;
  return targetPlanOf(ask, {
    graph: files.read(path.join(tree, NX_GRAPH)),
    nx: files.read(path.join(tree, nxFile)),
    projectOf: (root) => files.read(path.join(tree, root, PROJECT_FILE)),
  });
}

function ranDirect(exec: Exec, input: ExecInput, plan: TargetPlan): Op<ExecOutput, ExecError> {
  return op<{ errors: ExecError }>('direct-target')(async (ctx) => {
    const endAt = ctx.now() + input.timeout;
    let stdout = '';
    let stderr = '';
    for (const { line, args } of plan.commands) {
      const ran = await ctx.use(
        exec({
          ...input,
          command: 'node',
          args,
          cwd: plan.cwd,
          env: { ...input.env, ...plan.env },
          timeout: Math.max(1, endAt - ctx.now()),
        }),
      );
      stdout += `> ${line}\n${ran.stdout}`;
      stderr += ran.stderr;
      if (ran.code !== 0) return { code: 1, stdout, stderr };
    }
    return { code: 0, stdout, stderr };
  });
}

export function toolStarts(place: ToolPlace, exec: Exec): Exec {
  const { directNx, directTargets } = place.config;
  const viaNx: Exec = (input) => exec(directNx === true ? directNxInput(place, input) : input);
  if (directTargets !== true) return viaNx;
  return (input) =>
    op<{ errors: ExecError }>('tool-start')(async (ctx) => {
      const ask = askOf(input);
      const plan = ask === undefined ? undefined : planOf(place, ask);
      if (plan === undefined) return ctx.use(viaNx(input));
      const ran = await ctx.use(ranDirect(exec, input, plan));
      const again = ran.code !== 0 && ask?.target === JUDGED_BY_NX;
      return again ? ctx.use(viaNx(input)) : ran;
    });
}

export function toolStartJobs(place: ToolPlace, jobs: HeavyJobs): HeavyJobs {
  if (place.config.directNx !== true) return jobs;
  return {
    ...jobs,
    execFor: (owner) => {
      const exec = jobs.execFor(owner);
      return (input) => exec(directNxInput(place, input));
    },
    collect: (owner, input) => jobs.collect(owner, directNxInput(place, input)),
  };
}
