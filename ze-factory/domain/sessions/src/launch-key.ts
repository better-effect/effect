import { createHash } from 'node:crypto';
import type { JSONValue } from '@better-effect/zf-model';
import type { LaunchDeps, LaunchFacts } from './launch-kit.ts';
import { harnessLine } from './session-boot.ts';
import type { BootInput } from './session-boot.ts';
import type { SessionDeps } from './session-kit.ts';

export const DIFF_VALUE_MAX = 300;
export const START_LINE_FIELD = 'start-line';

export interface LaunchKeyInput extends BootInput {
  readonly role: string;
}

export function launchKeyOf(deps: SessionDeps, input: LaunchKeyInput): string | undefined {
  const line = harnessLine(deps, input);
  if (line === undefined) return undefined;
  const parts = [input.harness, input.model, input.role, input.place.textReply === true, line];
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

export function launchFactsOf(input: LaunchKeyInput): LaunchFacts {
  const { place } = input;
  return {
    harness: input.harness,
    model: input.model,
    role: input.role,
    textReply: String(place.textReply === true),
    confine: String(place.confine),
    root: place.root,
    writable: place.writable.join(' '),
    readOnly: (place.readOnly ?? []).join(' '),
  };
}

function cut(text: string | undefined): string | null {
  return text === undefined ? null : text.slice(0, DIFF_VALUE_MAX);
}

export function launchDiffOf(
  old: LaunchFacts | undefined,
  now: LaunchFacts,
): readonly Record<string, JSONValue>[] {
  if (old === undefined) return [{ field: 'unknown' }];
  const changed = Object.keys(now)
    .filter((field) => old[field] !== now[field])
    .map((field) => ({ field, old: cut(old[field]), new: cut(now[field]) }));
  return changed.length === 0 ? [{ field: START_LINE_FIELD }] : changed;
}

export function forgetLaunch(deps: Pick<LaunchDeps, 'memory'>, slot: string): void {
  deps.memory.launchKeys.delete(slot);
  deps.memory.launchFacts.delete(slot);
}

export function rememberLaunch(deps: LaunchDeps, input: LaunchKeyInput): void {
  const key = launchKeyOf(deps, input);
  if (key === undefined) {
    forgetLaunch(deps, input.slot);
    return;
  }
  deps.memory.launchKeys.set(input.slot, key);
  deps.memory.launchFacts.set(input.slot, launchFactsOf(input));
}
