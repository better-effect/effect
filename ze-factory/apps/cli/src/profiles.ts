import path from 'node:path';
import { mapError } from '@better-effect/core';
import { err, ok, op } from '@better-effect/kernel';
import type { Op, SyncResult } from '@better-effect/kernel';
import {
  beforeProfile,
  inProfile,
  profileEnvOf,
  profileLoginFix,
} from '@better-effect/zf-harness-contract';
import type { HarnessFactory, HarnessPlugin } from '@better-effect/zf-harness-contract';
import type { SetupError } from '@better-effect/zf-harness-contract/otel';
import { CheckFailed, homeOf, profileFolderOf, tried, UsageError } from '@better-effect/zf-model';
import type { DirectorConfig, Flags, HarnessID, StateError } from '@better-effect/zf-model';
import {
  loginMoves,
  lookProfile,
  openProfile,
  SETUP_SYSTEM,
  writeProfile,
} from '@better-effect/zf-otel-setup';
import type { ProfileHome } from '@better-effect/zf-otel-setup';
import { shellQuote } from '@better-effect/zf-sessions';
import { deniedOfFactories, selectFactories } from './cli-harnesses.ts';
import { lineOf } from './check-line.ts';
import type { CheckLine } from './check-line.ts';
import type { MachineReport } from './checks.ts';
import { decodeAnswer } from './choose.ts';
import { DONE } from './cli-types.ts';
import type { ContributeDeps, ContributeEnd } from './cli-types.ts';
import { eventTextOf } from './restart-answer.ts';
import { checkLine } from './summary.ts';

export const PROFILE_READY_EVENT = 'profile-ready';
export const PROFILE_LOGIN_EVENT = 'profile-login-missing';
export const PROFILE_PROBLEM_EVENT = 'profile-incomplete';

const CHECK_ID = '10b';

function pathIs(target: string, wanted: 'file' | 'missing'): boolean {
  const state = SETUP_SYSTEM.fileState(target);
  return state.kind === 'ok' && state.value === wanted;
}

function placedIn(
  factory: HarnessFactory,
  { folder, profile }: ProfileHome,
  dryRun: boolean,
): HarnessFactory {
  if (!dryRun) return inProfile(factory, folder);
  const moves = loginMoves({ folder, profile });
  return pathIs(folder, 'missing') || (moves.kind === 'ok' && moves.value)
    ? beforeProfile(factory, folder, (file) => pathIs(file, 'file'))
    : inProfile(factory, folder);
}

export function profiledFactories(
  factories: readonly HarnessFactory[],
  wanted: readonly HarnessID[],
  place: Pick<ContributeDeps, 'env' | 'userHome'>,
  dryRun: boolean,
): SyncResult<readonly HarnessFactory[], UsageError> {
  if (wanted.length === 0) return ok(factories);
  const { plugins } = deniedOfFactories(factories, place);
  for (const id of wanted) {
    const plugin = plugins.find((each) => each.id === id);
    const why = plugin === undefined ? 'which is not registered' : 'which has no profile support';
    if (plugin?.session.profile === undefined) {
      return err(new UsageError({ message: `profiles.harnesses names ${id}, ${why}` }));
    }
  }
  return ok(
    factories.map((factory, at) => {
      const plugin = plugins[at];
      const profile = plugin?.session.profile;
      return plugin !== undefined && profile !== undefined && wanted.includes(plugin.id)
        ? placedIn(
            factory,
            { folder: profileFolderOf(profilesHome(place), plugin.id), profile },
            dryRun,
          )
        : factory;
    }),
  );
}

function profilesHome(deps: Pick<ContributeDeps, 'env' | 'userHome'>): string {
  return path.resolve(homeOf(deps.env, deps.userHome));
}

export function startFactories(
  config: Pick<DirectorConfig, 'harnesses' | 'profiles'>,
  deps: Pick<ContributeDeps, 'harnesses' | 'env' | 'userHome'>,
  dryRun: boolean,
): SyncResult<readonly HarnessFactory[], UsageError> {
  const chosen = selectFactories(deps.harnesses, config.harnesses);
  if (chosen.kind !== 'ok') return chosen;
  const wanted = config.profiles?.harnesses ?? [];
  return profiledFactories(chosen.value, wanted, deps, dryRun);
}

function refused(id: HarnessID): (error: SetupError) => CheckFailed {
  return (error) =>
    new CheckFailed({
      check: `${id} profile`,
      message: `${id} profile: ${error.message}`,
      fix: 'correct or remove that profile folder, then start again',
    });
}

export interface ProfileStepInput {
  readonly plugins: readonly HarnessPlugin[];
  readonly mainClone: string;
  readonly dryRun: boolean;
}

function profileLine(
  plugin: HarnessPlugin,
  input: ProfileStepInput,
  deps: ContributeDeps,
): Op<CheckLine | undefined, CheckFailed> {
  return op<{ errors: CheckFailed }>('profile-line')(async (ctx) => {
    const { id } = plugin;
    const { profile, profileHome } = plugin.session;
    if (profile === undefined || profileHome === undefined) return undefined;
    const name = `${id} profile`;
    if (input.dryRun) {
      const made = await ctx.use(
        mapError(lookProfile({ folder: profileHome, profile }), refused(id)),
      );
      return lineOf(CHECK_ID, name, 'OK', made ? 'the folder is there' : 'would be made');
    }
    const written = await ctx.use(
      tried(
        writeProfile({
          folder: profileHome,
          profile,
          target: plugin.telemetry,
          env: deps.env,
          userHome: deps.userHome,
          now: deps.now(),
          cwd: input.mainClone,
        }),
      ),
    );
    const problem = written.ok ? written.value : written.error.message;
    if (problem === undefined) return lineOf(CHECK_ID, name, 'OK', 'written');
    const detail = { harness: id, problem };
    await ctx.use(
      tried(deps.files.appendEvent(eventTextOf(deps.now(), PROFILE_PROBLEM_EVENT, detail))),
    );
    if (!written.ok) return ctx.fail(refused(id)(written.error));
    return lineOf(CHECK_ID, name, 'WARN', problem);
  });
}

export function profileStep(input: ProfileStepInput, deps: ContributeDeps): Op<void, CheckFailed> {
  return op<{ errors: CheckFailed }>('profile-step')(async (ctx) => {
    for (const plugin of input.plugins) {
      const line = await ctx.use(profileLine(plugin, input, deps));
      if (line !== undefined) deps.prompter.say(checkLine(line));
    }
  });
}

export function savedHarnesses(
  deps: Pick<ContributeDeps, 'files'>,
): Op<readonly HarnessID[], StateError> {
  return op<{ errors: StateError }>('profile-saved-answer')(async (ctx) => {
    const text = await ctx.use(deps.files.answers.read());
    const saved = text === undefined ? undefined : decodeAnswer(text);
    return saved?.kind === 'ok'
      ? [...saved.value.lines, ...saved.value.jobs].map((line) => line.harness)
      : [];
  });
}

export function profileLogins(
  input: {
    readonly plugins: readonly HarnessPlugin[];
    readonly report: MachineReport;
    readonly flags: Pick<Flags, 'setup' | 'dryRun'>;
  },
  deps: ContributeDeps,
): Op<void, CheckFailed | StateError> {
  return op<{ errors: CheckFailed | StateError }>('profile-logins')(async (ctx) => {
    const profiled = input.plugins.filter((each) => each.session.profileHome !== undefined);
    if (profiled.length === 0) return;
    const used = input.flags.setup ? [] : await ctx.use(savedHarnesses(deps));
    const missing: HarnessPlugin[] = [];
    for (const plugin of profiled) {
      const login = input.report.lines.find((line) => line.name === `${plugin.id} login`);
      if (login === undefined) continue;
      const ready = login.level === 'OK';
      if (!ready) missing.push(plugin);
      if (input.flags.dryRun) continue;
      const event = ready ? PROFILE_READY_EVENT : PROFILE_LOGIN_EVENT;
      await ctx.use(
        tried(deps.files.appendEvent(eventTextOf(deps.now(), event, { harness: plugin.id }))),
      );
    }
    const stop = missing.find((plugin) => used.includes(plugin.id));
    if (stop === undefined || deps.restart > 0) return;
    return ctx.fail(
      new CheckFailed({
        check: `${stop.id} login`,
        message: `${stop.id} has no subscription login in its profile`,
        fix: profileLoginFix(stop.id),
      }),
    );
  });
}

export function loginRun(
  id: HarnessID,
  deps: ContributeDeps,
): Op<ContributeEnd, UsageError | CheckFailed> {
  return op<{ errors: UsageError | CheckFailed }>('login-run')(async (ctx) => {
    const { plugins } = deniedOfFactories(deps.harnesses, deps);
    const plugin = plugins.find((each) => each.id === id);
    const profile = plugin?.session.profile;
    if (plugin === undefined || profile === undefined) {
      const names = plugins.filter((each) => each.session.profile !== undefined);
      const known = names.map((each) => each.id).join(', ');
      return ctx.fail(new UsageError({ message: `--login needs one of: ${known}` }));
    }
    const folder = profileFolderOf(profilesHome(deps), id);
    await ctx.use(mapError(openProfile({ folder, profile }), refused(id)));
    const variables = Object.entries(profileEnvOf(profile, folder))
      .map(([name, value]) => `${name}=${shellQuote(value, 'posix')}`)
      .join(' ');
    const { say } = deps.prompter;
    say(`contribute: the profile of ${plugin.displayName} uses the login that you have already.`);
    say('When a start says that this login is missing, run this in your terminal:');
    say(`  ${variables} ${profile.login.join(' ')}`);
    say('Use the subscription login. An API key is refused.');
    say(`Then run the harness once in ${path.join('<main clone>', '.worktrees')}, and answer`);
    say('each screen that it shows (the trust of the folder, a notice):');
    say(`  ${variables} ${plugin.install.binary}`);
    return DONE;
  });
}
