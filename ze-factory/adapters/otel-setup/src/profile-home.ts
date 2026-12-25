import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { profileEnvOf } from '@better-effect/zf-harness-contract';
import { readMarked, SetupReport, step } from '@better-effect/zf-harness-contract/otel';
import type { Env, OtelSetup, OtelTarget } from '@better-effect/zf-harness-contract/otel';
import { SetupError } from '@better-effect/zf-harness-contract/otel';
import { folderState, linkLook, makePrivateFolder, pointLink } from './airlocks/profile-folder.ts';
import type { FolderState } from './airlocks/profile-folder.ts';
import { PROFILE_SYSTEM } from './airlocks/setup-system.ts';
import { DIRECTOR_PART, linkProblem, loginLinkOf } from './login-link.ts';
import type { ProfileHome } from './login-link.ts';

export const PROFILE_CONFIG_FILE = 'config.toml';

const REFUSED: Readonly<Record<Exclude<FolderState, 'missing' | 'ready'>, string>> = Object.freeze({
  link: 'is a symbolic link',
  'no-folder': 'is no folder',
  'other-owner': 'belongs to another user',
  'open-mode': 'is open to other users (it needs mode 0700)',
});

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

export function lookProfile(home: ProfileHome): Op<boolean, SetupError> {
  return op<{ errors: SetupError }>('profile-look')(async (ctx) => {
    const made = await ctx.use(guardProfile(home.folder));
    const login = loginLinkOf(home);
    const problem =
      login === undefined ? undefined : linkProblem(await ctx.use(step(linkLook(login))), login);
    return problem === undefined ? made : ctx.fail(new SetupError({ message: problem, code: 1 }));
  });
}

export function openProfile({ folder, profile }: ProfileHome): Op<void, SetupError> {
  return op<{ errors: SetupError }>('profile-open')(async (ctx) => {
    if (!(await ctx.use(guardProfile(folder)))) {
      await ctx.use(step(makePrivateFolder(folder)));
      await ctx.use(guardProfile(folder));
    }
    const login = loginLinkOf({ folder, profile });
    if (login === undefined) return;
    const look = await ctx.use(step(pointLink(login)));
    const problem = linkProblem(look, login);
    if (problem !== undefined) return ctx.fail(new SetupError({ message: problem, code: 1 }));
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
    system: PROFILE_SYSTEM,
  };
}

function telemetryProblem(
  { folder, profile, target }: ProfileCheck,
  base: OtelSetup,
): Op<string | undefined, SetupError> {
  return op<{ errors: SetupError }>('profile-telemetry')(async (ctx) => {
    const text = await ctx.use(
      step(readMarked(base.system, path.join(folder, PROFILE_CONFIG_FILE))),
    );
    const lines: string[] = [];
    const report = new SetupReport((line) => {
      lines.push(line);
    });
    await ctx.use(target.check({ ...base, report }));
    const wrong = lines.find((line) => !line.startsWith('OK'));
    return wrong ?? (profile.telemetryKept(text) ? undefined : 'the telemetry block is damaged');
  });
}

export function checkProfile(input: ProfileCheck): Op<string | undefined, SetupError> {
  return op<{ errors: SetupError }>('profile-check')(async (ctx) => {
    if (!(await ctx.use(guardProfile(input.folder)))) return 'the profile folder is missing';
    const report = new SetupReport(() => undefined);
    const setup = setupOf({ ...input, env: {}, userHome: input.folder, now: 0 }, report);
    return ctx.use(telemetryProblem(input, setup));
  });
}

export function writeProfile(input: ProfileWrite): Op<string | undefined, SetupError> {
  return op<{ errors: SetupError }>('profile-write')(async (ctx) => {
    await ctx.use(openProfile(input));
    const failed: string[] = [];
    const report = new SetupReport((line) => {
      if (line.startsWith('FAIL')) failed.push(line);
    });
    const setup = setupOf(input, report);
    await ctx.use(step(readMarked(setup.system, path.join(input.folder, PROFILE_CONFIG_FILE))));
    await ctx.use(input.target.enable(setup));
    const problem = failed[0] ?? (await ctx.use(telemetryProblem(input, setup)));
    if (problem !== undefined) return ctx.fail(new SetupError({ message: problem, code: 1 }));
    return ctx.use(input.profile.prepare({ setup, cwd: input.cwd }));
  });
}
