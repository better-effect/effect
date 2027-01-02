import { err, ok } from '@better-effect/kernel';
import { parseJson } from '@better-effect/tools-io';
import { CheckFailed, isAnswer, UsageError } from '@better-effect/zf-model';
import type { DirectorConfig, DirectorState, StartPlan } from '@better-effect/zf-model';
import { sampleConfig, SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import type { BaseStand } from '@better-effect/zf-worktrees';
import type { LoopDeps, WiringContext } from '../../src/loop-context.ts';
import type { LeftOutJob, ReloadPort } from '../../src/reload-types.ts';
import { selfUpdateSignal } from '../../src/self-update.ts';
import type { Steps } from '../../src/steps.ts';
import { stopKind } from '../../src/stop-policy.ts';
import { rulesStepsOf } from '../../src/wiring-reload.ts';
import { testDeps } from './context.ts';
import type { TestDeps } from './context.ts';
import { drive, TEXTS, WATCH_MEMORY } from './drive.ts';
import type { Driven } from './drive.ts';
import { fakeSteps } from './fake-steps.ts';
import { done, quietSteps } from './quiet-steps.ts';

export const OLD = 'a'.repeat(40);
export const NEW = 'b'.repeat(40);
export const CONFIG_PATH = 'ze-factory/config/ze-factory.json';
export const LIMITS = '- `lease`: A claim lease is 45 minutes.';

export function hotConfig(patch: Partial<DirectorConfig['base']> = {}): DirectorConfig {
  const config = sampleConfig();
  return { ...config, base: { ...config.base, hotReload: true, ...patch } };
}

type Texts = Readonly<Record<string, string>>;

export function filesAt(sha: string, over: Texts = {}): Texts {
  const files: Record<string, string> = {};
  for (const [file, text] of Object.entries(TEXTS)) {
    files[`${sha}:${file.slice(SAMPLE_MAIN_CLONE.length + 1)}`] = text;
  }
  for (const [file, text] of Object.entries(over)) files[`${sha}:${file}`] = text;
  return files;
}

export function pendingOn(paths: readonly string[], sha = NEW): BaseStand {
  return {
    mainSha: OLD,
    dirty: [],
    newerSelf: true,
    behind: true,
    pendingSelf: true,
    changed: paths.slice(0, 5),
    newer: { sha, paths },
  };
}

export type NamedConfigs = Readonly<Record<string, Partial<DirectorConfig>>>;

function reloadOf(configs: NamedConfigs, leftOut: readonly LeftOutJob[]): ReloadPort {
  return {
    configPath: CONFIG_PATH,
    configOf: (text) => {
      const patch = configs[text];
      return patch === undefined
        ? err(new UsageError({ message: 'the config file has no valid base' }))
        : ok({ ...hotConfig(), ...patch });
    },
    answerOf: (text) => {
      const parsed = parseJson(text);
      return parsed.kind === 'ok' && isAnswer(parsed.value)
        ? ok(parsed.value)
        : err(new CheckFailed({ message: 'answer.json is not JSON', check: 'answer', fix: '' }));
    },
    jobsOf: (answer) => {
      const named = answer.jobs.map((line) => line.job);
      const left = leftOut.filter(({ job }) => named.includes(job));
      return {
        jobs: named.filter((job) => !left.some((each) => each.job === job)),
        leftOut: left,
      };
    },
  };
}

export interface ReloadWorld {
  stand: BaseStand;
  answer: string;
  readonly parts: TestDeps;
  readonly driven: Driven;
  readonly wirings: readonly WiringContext[];
}

export interface ReloadWorldInput {
  readonly stand: BaseStand;
  readonly plan?: Partial<StartPlan>;
  readonly state?: DirectorState;
  readonly files?: Texts;
  readonly configs?: NamedConfigs;
  readonly leftOutJobs?: readonly LeftOutJob[];
  readonly status?: readonly string[];
  readonly steps?: (c: WiringContext) => Partial<Steps>;
}

const QUIET_STAND: BaseStand = { mainSha: NEW, dirty: [], newerSelf: false, behind: false };

export function reloadWorld(input: ReloadWorldInput): ReloadWorld {
  const wirings: WiringContext[] = [];
  const ref = { stand: input.stand, answer: '{}' };
  const parts = testDeps({
    texts: TEXTS,
    plan: { config: hotConfig(), ...input.plan },
    git: {
      head: OLD,
      files: input.files ?? filesAt(NEW),
      ...(input.status === undefined ? {} : { status: input.status }),
    },
    ...(input.state === undefined ? {} : { state: input.state }),
  });
  const steps: LoopDeps['steps'] = (c) => {
    wirings.push(c);
    return fakeSteps({
      ...quietSteps(),
      stopKind,
      watchSlot: () => done({ kind: 'keep', memory: WATCH_MEMORY, lastActivityAt: 0 }),
      standOnBase: ({ startSha }) => done(startSha === NEW ? QUIET_STAND : ref.stand),
      checkNewCode: () => done({ sha: NEW, problems: [] }),
      selfUpdateDue: () => done(selfUpdateSignal(c.plan, c.cell.get())),
      ...rulesStepsOf(c),
      ...input.steps?.(c),
    });
  };
  const files: LoopDeps['files'] = {
    ...parts.deps.files,
    answers: { ...parts.deps.files.answers, read: () => done(ref.answer) },
  };
  const deps: LoopDeps = {
    ...parts.deps,
    files,
    steps,
    reload: reloadOf(input.configs ?? {}, input.leftOutJobs ?? []),
  };
  const live: TestDeps = { ...parts, deps };
  return Object.assign(ref, { parts: live, driven: drive(live), wirings });
}

export function detailsOf(world: ReloadWorld, name: string): readonly unknown[] {
  return world.parts.log.events.filter((each) => each.event === name).map((each) => each.detail);
}

export function movesOf(world: ReloadWorld): readonly unknown[] {
  return world.parts.git.calls
    .filter((call) => call.method === 'standOn')
    .map((call) => call.args[0]);
}

export async function stopped(world: ReloadWorld): Promise<void> {
  world.parts.signals.send('SIGINT');
  world.parts.signals.send('SIGINT');
  await world.driven.until(() => world.driven.end() !== undefined);
}
