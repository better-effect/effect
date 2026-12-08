import { refuse } from '../airlocks/refuse.ts';
import type { Ports } from '../ports.ts';

export const PLAN_OUTSIDE_NOTE =
  'plan: the copy is in the system temp folder, so paths outside the project may not resolve';

export const PLAN_UNLINKED_NOTE =
  'plan: node_modules was not linked, so dependency types are missing';

export interface PlanWorkspace extends AsyncDisposable {
  readonly root: string;
  readonly ports: Ports;
  readonly notes: readonly string[];
}

export async function acquirePlanWorkspace(cwd: string, ports: Ports): Promise<PlanWorkspace> {
  return Promise.resolve(refuse(notImplemented(cwd, ports)));
}
