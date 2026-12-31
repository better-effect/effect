import type { Flags } from '@better-effect/zf-model';
import { homedir } from 'node:os';
import process, { argv, cwd, env } from 'node:process';
import { DEFAULT_CLOCK, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { execOf } from '@better-effect/zf-host-node';
import { HOME_FILES, homeOf, MINUTE_MS } from '@better-effect/zf-model';
import { claimsLive } from './live-claims.ts';
import { loadCheck } from './start-failure.ts';
import { supervisorEntry } from './supervisor-entry.ts';
import { healer, newHealState } from './supervisor-heal.ts';
import type { HealState } from './supervisor-heal.ts';
import { renewer, settingsOf, ownEnv } from './supervisor-renew.ts';
import type { Handover } from './handover.ts';
import { healOpenOf } from './supervisor-heal-open.ts';
import type { ContributeExit } from './exit-report.ts';
import { installClone, RESUME_INSTALL_MS } from './install-clone.ts';
import { processTargets } from './process-targets.ts';
import { isAlive } from './main-runtime.ts';
import type { MainRuntime } from './main-runtime.ts';

function supervisorHeal(
  runtime: MainRuntime,
  baseRef: string,
  state: HealState,
  onBad: (sha: string | undefined) => void,
): ReturnType<typeof healer> {
  const exec = execOf(env);
  const { reportLog, noteEvent } = runtime;
  return healer({
    open: healOpenOf({ exec, env, cwd: cwd() }),
    install: (mainClone) => installClone(exec, mainClone, RESUME_INSTALL_MS),
    state,
    onBad,
    baseRef,
    event: noteEvent,
    say: reportLog.warn,
  });
}

export function supervisorOf(
  runtime: MainRuntime,
  flags: Flags,
  handover: Handover | undefined,
  launcher: { readonly attempt: string | undefined } | undefined,
): Op<number, ContributeExit> {
  const targets = processTargets();
  const { ownFiles, reportLog, noteEvent } = runtime;
  const heal = handover?.heal ?? newHealState();
  const bad: { sha: string | undefined } = { sha: undefined };
  const settings = settingsOf({ config: flags.config, read: ownFiles.readText });
  const exec = execOf(env);
  const parent = process.ppid;
  const home = homeOf(env, homedir());
  return supervisorEntry({
    args: argv.slice(2),
    env: ownEnv(env),
    target: process,
    clock: DEFAULT_CLOCK,
    beforeStart: supervisorHeal(runtime, flags.baseRef, heal, (sha) => {
      bad.sha = sha;
    }),
    targets,
    revision: () => heal.startHead,
    badCommit: () => bad.sha,
    event: noteEvent,
    afterEnd: loadCheck({ exec, entry: targets.director, event: noteEvent }),
    claimsLive: claimsLive({ state: ownFiles.state, now: DEFAULT_CLOCK.now }),
    say: reportLog.warn,
    ...(handover === undefined ? {} : { from: handover }),
    renew: renewer({
      targets,
      exec,
      settings,
      heal,
      event: noteEvent,
      write: (text) => ownFiles.runs.write(home, HOME_FILES.handover, text),
      attempt: launcher?.attempt,
      hasParent: () => launcher !== undefined && process.ppid === parent && isAlive(parent),
    }),
    stableMs: () =>
      op('supervisor-stable')(
        async (ctx) => (await ctx.use(settings())).healthyMinutes * MINUTE_MS,
      ),
  });
}
