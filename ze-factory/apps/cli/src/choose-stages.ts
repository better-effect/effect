import { mapError } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ask, endedInput } from './ask-kit.ts';
import { WORK_STATE_NAMES } from '@better-effect/zf-model';
import type { CheckFailed, WorkState } from '@better-effect/zf-model';
import type { Prompter } from '@better-effect/zf-ports';

export const ALL_STAGES = 'all';
export const STAGE_GROUPS: ReadonlyMap<string, readonly string[]> = new Map([
  ['review', Object.freeze(['plan-review', 'red-review', 'code-review'])],
  ['implementation', Object.freeze(['red', 'green'])],
]);
export const STAGE_OPTIONS: readonly string[] = Object.freeze([
  ALL_STAGES,
  ...WORK_STATE_NAMES,
  'review',
  'implementation',
]);
export const STAGES_EXPECTED = `numbers from 1 to ${String(STAGE_OPTIONS.length)}, or names of the list`;
export const STAGES_QUESTION =
  'Which stages may these workers take? (numbers, for example 2 10) [1]:';
export const STAGES_MENU_QUESTION =
  'Which stages may these workers take? No mark gives every stage.';

const WHOLE_NUMBER: Readonly<RegExp> = Object.freeze(/^\d+$/u);

function optionLabel(option: string): string {
  if (option === ALL_STAGES) return `${option}: every stage`;
  const group = STAGE_GROUPS.get(option);
  return group === undefined ? option : `${option}: ${group.join(', ')}`;
}

export const STAGE_OPTION_LINES: readonly string[] = Object.freeze(
  STAGE_OPTIONS.map((option, at) => `  ${String(at + 1)}. ${optionLabel(option)}`),
);

export const STAGE_MENU_OPTIONS: readonly string[] = Object.freeze(
  STAGE_OPTIONS.slice(1).map((option) => optionLabel(option)),
);

export type Stages = readonly WorkState[] | typeof ALL_STAGES;

export function stagesParser(text: string): Stages | undefined {
  const lower = text.toLowerCase();
  if (lower === '' || lower === ALL_STAGES) return ALL_STAGES;
  const words = lower
    .split(/[\s,]+/u)
    .filter((word) => word !== '')
    .map((word) => (WHOLE_NUMBER.test(word) ? (STAGE_OPTIONS[Number(word) - 1] ?? word) : word));
  if (words.includes(ALL_STAGES)) return ALL_STAGES;
  const named = words.flatMap((word) => STAGE_GROUPS.get(word) ?? [word]);
  if (named.some((word) => !WORK_STATE_NAMES.some((state) => state === word))) return undefined;
  const stages = WORK_STATE_NAMES.filter((state) => named.includes(state));
  return stages.length === WORK_STATE_NAMES.length ? ALL_STAGES : stages;
}

export function stagesText(stages: Stages): string {
  return stages === ALL_STAGES ? 'every stage' : stages.join(', ');
}

export function askStages(prompter: Prompter): Op<Stages, CheckFailed> {
  return op<{ errors: CheckFailed }>('ask-stages')(async (ctx) => {
    const marked =
      prompter.choose === undefined
        ? undefined
        : await ctx.use(
            mapError(prompter.choose(STAGES_MENU_QUESTION, STAGE_MENU_OPTIONS), endedInput),
          );
    if (marked !== undefined) {
      const places = marked.map((at) => String(at + 1 + 1));
      const stages = stagesParser(places.join(' ')) ?? ALL_STAGES;
      prompter.say(`Stages: ${stagesText(stages)}`);
      return stages;
    }
    for (const line of STAGE_OPTION_LINES) prompter.say(line);
    return await ctx.use(ask(prompter, STAGES_QUESTION, stagesParser, STAGES_EXPECTED));
  });
}
