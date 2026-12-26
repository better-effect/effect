import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { faultOf } from './gate-fault.ts';
import { findingOf, findingsFollowUp } from './gate-findings.ts';
import { RED_SCOPE_UNREAD, gateEnv, gateOwnEnv } from './gate-parse.ts';
import type { PlanBaseInput } from './gate-plan-base.ts';
import { RED_SCOPE_LINE } from './gate-red-scope.ts';
import { runOf } from './gate-run.ts';
import type { RunSite } from './gate-run.ts';
import type { GateDeps, Step } from './gate-types.ts';

const RUN_NAME = 'plan-red-form';
const NO_TOKEN = Object.freeze({ GITHUB_TOKEN: '', GH_TOKEN: '' });
const EXIT =
  'The red-scope gate refuses this form at the RED hand-off. Change the RED part of the plan: a stub is one `return notImplemented();` with its import, and GREEN writes the logic.';

export function planRedFormGate(d: GateDeps, i: PlanBaseInput, sha: string): Op<Step> {
  return op('gate-plan-red-form')(async (ctx) => {
    const { mainClone, commands } = i;
    const site: RunSite = {
      d,
      env: gateEnv(d.env, mainClone, commands.cacheFolder, d.denied),
      ownEnv: gateOwnEnv(mainClone, commands.cacheFolder),
      i: { ...i, worktree: mainClone },
    };
    const command = [...commands.redScope, sha];
    const ran = await ctx.use(
      runOf(site, RUN_NAME, command, { heavy: false, env: NO_TOKEN, cwd: mainClone }),
    );
    if (faultOf('plan-base', ran) !== undefined) {
      return { kind: 'ok', notes: ['plan-red-form: not checked, the red-scope tool did not run'] };
    }
    const lines = ran.stdout
      .split(/\r?\n/u)
      .filter((line) => line.startsWith(RED_SCOPE_LINE) && !line.includes(RED_SCOPE_UNREAD));
    return lines.length === 0
      ? { kind: 'ok' }
      : findingsFollowUp(
          'plan-base',
          lines.map((line) =>
            findingOf(
              `The planned RED form does not pass: ${line.slice(RED_SCOPE_LINE.length)}`,
              [ran.log],
              EXIT,
            ),
          ),
        );
  });
}
