import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CheckFailed, HOME_FILES, HOME_VARIABLE, homeOf } from '@better-effect/zf-model';
import type { DirectorState, StateError } from '@better-effect/zf-model';
import type { ContributeDeps } from './cli-types.ts';

export interface StartPlace {
  readonly repository: string;
  readonly mainClone: string;
  readonly stateFile: string;
}

function holdsWork(state: DirectorState): boolean {
  return state.slots.some((slot) => slot.run !== null || slot.session.state === 'used');
}

export function otherCloneFailure(
  saved: DirectorState | undefined,
  here: StartPlace,
): CheckFailed | undefined {
  if (saved === undefined || !holdsWork(saved)) return undefined;
  if (saved.repository === here.repository && saved.mainClone === here.mainClone) return undefined;
  return new CheckFailed({
    check: 'state',
    message: `the state file ${here.stateFile} belongs to the main clone ${saved.mainClone} of ${saved.repository}`,
    fix: `start in that clone, remove the file once no runner of that clone runs, or set ${HOME_VARIABLE} to another folder`,
  });
}

export function savedStateOf(
  deps: ContributeDeps,
  here: { readonly repository: string; readonly mainClone: string },
): Op<DirectorState | undefined, StateError | CheckFailed> {
  return op<{ errors: StateError | CheckFailed }>('saved-state')(async (ctx) => {
    const saved = await ctx.use(deps.files.state.read());
    const stateFile = path.join(homeOf(deps.env, deps.userHome), HOME_FILES.state);
    const foreign = otherCloneFailure(saved, { ...here, stateFile });
    return foreign === undefined ? saved : ctx.fail(foreign);
  });
}

export function runningLine(home: string, pid: number): string {
  return `an agent-director already runs with the home ${home} (pid ${String(pid)}). When no runner runs, remove ${path.join(home, HOME_FILES.lock)}.`;
}
