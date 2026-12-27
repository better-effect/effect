import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import type { GateDeps, Step } from './gate-types.ts';

const ASKED_PREFIX = 'gate-asked-';

export function askedMarkOf(runDir: string, name: string): string {
  return path.join(runDir, 'logs', `${ASKED_PREFIX}${name}`);
}

export function askedOnce(
  d: Pick<GateDeps, 'clearLog' | 'exists'>,
  at: { readonly runDir: string; readonly name: string },
  step: Step,
): Op<Step, StateError> {
  return op<{ errors: StateError }>('gate-ask-once')(async (ctx) => {
    if (step.kind !== 'follow-up') return step;
    const mark = askedMarkOf(at.runDir, at.name);
    if (await ctx.use(d.exists(mark))) {
      return { kind: 'ok', notes: step.findings.map((found) => `${at.name}: ${found.what}`) };
    }
    await ctx.use(d.clearLog(mark));
    return step;
  });
}
