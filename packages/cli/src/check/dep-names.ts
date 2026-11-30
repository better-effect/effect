import type { Ports } from '../ports.ts';
import type { CheckFinding, ProjectInfo } from '../types.ts';

/** Finding id of the whole-program dep-name check (DL-47). */
export const DEP_NAMES_RULE = '@better-effect/consistent-dep-names';

/** L3 step: one dep name has one declared type per package; one finding per conflicting name. */
export function checkDepNames(
  _project: ProjectInfo,
  _ports: Ports,
): Promise<readonly CheckFinding[]> {
  return Promise.reject(new Error('not implemented'));
}
