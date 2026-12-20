import type { Op } from '@better-effect/kernel';
import type { StateError } from '../errors.ts';
import { HARNESS_KINDS } from '../model.ts';
import type { Environment, HarnessKind } from '../model.ts';
import type { Exec, HarnessPort } from '../ports.ts';
import { claudeHarness } from './claude.ts';
import { codexHarness } from './codex.ts';
import { grokHarness } from './grok.ts';
import { opencodeHarness } from './opencode.ts';

export interface HarnessInput {
  readonly exec: Exec;
  readonly claudeModels: readonly string[];
  readonly settings?: Op<string | undefined, StateError>;
}
export interface KeyVariableHit {
  readonly name: string;
  readonly harnesses: readonly HarnessKind[];
}

function harnessFor(kind: HarnessKind, input: HarnessInput): HarnessPort {
  switch (kind) {
    case 'claude':
      return claudeHarness({
        exec: input.exec,
        models: input.claudeModels,
        ...(input.settings === undefined ? {} : { settings: input.settings }),
      });
    case 'codex':
      return codexHarness({ exec: input.exec });
    case 'opencode':
      return opencodeHarness({ exec: input.exec });
    case 'grok':
      return grokHarness({ exec: input.exec });
    default:
      return kind satisfies never;
  }
}

export function harnessRegistry(input: HarnessInput): readonly HarnessPort[] {
  return HARNESS_KINDS.map((kind) => harnessFor(kind, input));
}

export function harnessOf(
  registry: readonly HarnessPort[],
  kind: HarnessKind,
): HarnessPort | undefined {
  return registry.find((harness) => harness.kind === kind);
}

export function keyVariablesSet(
  harnesses: readonly HarnessPort[],
  env: Environment,
): readonly KeyVariableHit[] {
  const hits = new Map<string, HarnessKind[]>();
  for (const harness of harnesses) {
    for (const name of harness.keyVariables) {
      if ((env[name]?.trim() ?? '') !== '')
        hits.set(name, [...(hits.get(name) ?? []), harness.kind]);
    }
  }
  return [...hits.entries()]
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([name, kinds]) => ({ name, harnesses: kinds }));
}
