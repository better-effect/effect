import { createHash } from 'node:crypto';
import type { LaunchDeps } from './launch-kit.ts';
import { harnessLine } from './session-boot.ts';
import type { BootInput } from './session-boot.ts';
import type { SessionDeps } from './session-kit.ts';

export interface LaunchKeyInput extends BootInput {
  readonly role: string;
}

export function launchKeyOf(deps: SessionDeps, input: LaunchKeyInput): string | undefined {
  const line = harnessLine(deps, input);
  if (line === undefined) return undefined;
  const parts = [input.harness, input.model, input.role, input.place.textReply === true, line];
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

export function rememberLaunch(deps: LaunchDeps, input: LaunchKeyInput): void {
  const key = launchKeyOf(deps, input);
  if (key === undefined) deps.memory.launchKeys.delete(input.slot);
  else deps.memory.launchKeys.set(input.slot, key);
}
