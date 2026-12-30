import { op, run as runOp } from '@better-effect/kernel';
import { PlanBaseError } from '@better-effect/tools-plan-base-check';
import type { PlanSource } from '@better-effect/tools-plan-base-check';
import { assertOk } from '../../../../kernel/test/support/outcomes.ts';
import { planShape } from '../../src/index.ts';
import type { Outcome } from '../../src/index.ts';

export const BASE = 'Base: e54af2fd1519b0c219876c8be5f8ea1789263daa';
export const GUIDE = 'docs/plan-guide.md';
export const BLOCK_GUIDE = 'docs/block-guide.md';
export const GUIDE_ARGS: readonly string[] = Object.freeze([
  '--guide',
  GUIDE,
  '--block-guide',
  BLOCK_GUIDE,
]);

export function block(name: string, lines: readonly string[]): string {
  return [`### ${name}`, ...lines].join('\n');
}

export function validBlock(name = 'packages/tools/plan-shape/src/index.ts'): string {
  return block(name, [
    '- Who: RED and GREEN.',
    '- What: the plan shape tool.',
    '- Where: packages/tools/plan-shape.',
    '- When: before hand-off.',
    '- Why: the acceptance criteria.',
    '- How: write and check the change.',
  ]);
}

export function plan(parts: readonly string[]): string {
  return [BASE, '', '## How', ...parts].join('\n');
}

export function fakeSource(text: string): PlanSource {
  return () => op('source')(async () => Promise.resolve(text));
}

export function failingSource(message: string): PlanSource {
  return () =>
    op<{ errors: PlanBaseError }>('source')(async (ctx) =>
      Promise.resolve(ctx.fail(new PlanBaseError({ message }))),
    );
}

export async function runArgs(args: readonly string[], source?: PlanSource): Promise<Outcome> {
  return assertOk(await runOp(planShape(args, source)));
}

export async function runShape(args: readonly string[], source?: PlanSource): Promise<Outcome> {
  return runArgs([...GUIDE_ARGS, ...args], source);
}
