import { CONSTRUCT_ROWS } from './entries-effect/construct-rows.ts';
import { TRANSFORM_ROWS } from './entries-effect/transform-rows.ts';
import { CONTROL_ROWS } from './entries-effect/control-rows.ts';
import { CONTEXT_ROWS } from './entries-effect/context-rows.ts';
import { FIBER_ROWS } from './entries-effect/fiber-rows.ts';
import { RUN_ROWS } from './entries-effect/run-rows.ts';
import type { EffectRow } from './seed.ts';

export const EFFECT_ROWS: readonly EffectRow[] = Object.freeze([
  ...CONSTRUCT_ROWS,
  ...TRANSFORM_ROWS,
  ...CONTROL_ROWS,
  ...CONTEXT_ROWS,
  ...FIBER_ROWS,
  ...RUN_ROWS,
]);
