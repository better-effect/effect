import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { profileEnvOf } from '@better-effect/zf-harness-contract';
import type { HarnessProfile } from '@better-effect/zf-harness-contract';
import { SetupReport, step, valueOf, wholeMarkers } from '@better-effect/zf-harness-contract/otel';
import type { Env, OtelSetup, OtelTarget } from '@better-effect/zf-harness-contract/otel';
import { SetupError } from '@better-effect/zf-harness-contract/otel';
import { folderState, makePrivateFolder, pointLink } from './airlocks/profile-folder.ts';
import type { FolderState } from './airlocks/profile-folder.ts';
import { SETUP_SYSTEM } from './airlocks/setup-system.ts';

export const DIRECTOR_PART = '.agent-director';
export const PROFILE_CONFIG_FILE = 'config.toml';

const REFUSED: Readonly<Record<Exclude<FolderState, 'missing' | 'ready'>, string>> = Object.freeze({
  link: 'is a symbolic link',
  'no-folder': 'is no folder',
  'other-owner': 'belongs to another user',
  'open-mode': 'is open to other users (it needs mode 0700)',
});

export interface ProfileHome {
  readonly folder: string;
  readonly profile: HarnessProfile;
}
export interface ProfileCheck extends ProfileHome {
  readonly target: OtelTarget;
}
export interface ProfileWrite extends ProfileCheck {
  readonly env: Env;
  readonly userHome: string;
  readonly now: number;
  readonly cwd: string;
}

type SetupInput = Omit<ProfileWrite, 'cwd'>;

function checkedFolder(folder: string): Op<boolean, SetupError> {
  return op<{ errors: SetupError }>('profile-folder-check')(async (ctx) => {
    const state = await ctx.use(step(folderState(folder)));
    if (state === 'missing' || state === 'ready') return state === 'ready';
    const message = `the profile folder ${folder} ${REFUSED[state]}`;
    return ctx.fail(new SetupError({ message, code: 1 }));
  });
}

export function guardProfile(folder: string): Op<boolean, SetupError> {
  return op<{ errors: SetupError }>('profile-guard')(async (ctx) => {
    if (!path.isAbsolute(folder)) {
      const message = `the profile folder ${folder} is no absolute path`;
      return ctx.fail(new SetupError({ message, code: 1 }));
    }
    await ctx.use(checkedFolder(path.dirname(folder)));
    return ctx.use(checkedFolder(folder));
  });
}

export function openProfile({ folder, profile }: ProfileHome): Op<void, SetupError> {
  return op<{ errors: SetupError }>('profile-open')(async (ctx) => {
    if (!(await ctx.use(guardProfile(folder)))) {
      await ctx.use(step(makePrivateFolder(folder)));
      await ctx.use(guardProfile(folder));
    }
    const { pointer } = profile;
    if (pointer.kind === 'link') {
      await ctx.use(step(pointLink(path.join(folder, pointer.name), pointer.file)));
    }
  });
}

function setupOf(input: SetupInput, report: SetupReport): OtelSetup {
  const base = path.join(input.folder, DIRECTOR_PART);
  return {
    paths: {
      home: input.userHome,
      base,
      backups: path.join(base, 'backups'),
      prior: path.join(base, 'prior.json'),
      searchPath: '',
    },
    env: { ...input.env, ...profileEnvOf(input.profile, input.folder) },
    report,
    now: input.now,
    system: SETUP_SYSTEM,
  };
}

export function checkProfile(input: ProfileCheck): Op<string | undefined, SetupError> {
  return op<{ errors: SetupError }>('profile-check')(async (ctx) => {
    if (!(await ctx.use(guardProfile(input.folder)))) return 'the profile folder is missing';
    const lines: string[] = [];
    const report = new SetupReport((line) => {
      lines.push(line);
    });
    const setup = setupOf({ ...input, env: {}, userHome: input.folder, now: 0 }, report);
    await ctx.use(input.target.check(setup));
    const wrong = lines.find((line) => !line.startsWith('OK'));
    if (wrong !== undefined) return wrong;
    const text = await ctx.use(
      step(setup.system.readText(path.join(input.folder, PROFILE_CONFIG_FILE))),
    );
    return input.profile.telemetryKept(text) ? undefined : 'the telemetry block is damaged';
  });
}

export function writeProfile(input: ProfileWrite): Op<string | undefined, SetupError> {
  return op<{ errors: SetupError }>('profile-write')(async (ctx) => {
    await ctx.use(openProfile(input));
    const lines: string[] = [];
    const report = new SetupReport((line) => {
      lines.push(line);
    });
    const setup = setupOf(input, report);
    const file = path.join(input.folder, PROFILE_CONFIG_FILE);
    await ctx.use(step(wholeMarkers(file, valueOf(setup.system.readText(file)) ?? '')));
    await ctx.use(input.target.enable(setup));
    await ctx.use(input.target.check(setup));
    if (report.failed) {
      const message = lines.find((line) => line.startsWith('FAIL')) ?? 'the telemetry is not set';
      return ctx.fail(new SetupError({ message, code: 1 }));
    }
    return ctx.use(input.profile.prepare({ setup, cwd: input.cwd }));
  });
}
