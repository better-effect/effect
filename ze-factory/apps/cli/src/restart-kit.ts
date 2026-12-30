import { op } from '@better-effect/kernel';
import { PromptError, RESTART_VARIABLE } from '@better-effect/zf-model';
import type { Environment, Flags } from '@better-effect/zf-model';
import type { Prompter } from '@better-effect/zf-ports';

export const MINUTES_A_DAY = 1440;

export function silentPrompter(prompter: Prompter): Prompter {
  return {
    say: prompter.say,
    ask: () =>
      op<{ errors: PromptError }>('restart-asks-nothing')(async (ctx) =>
        Promise.resolve(ctx.fail(new PromptError({ message: 'a restart asks no question' }))),
      ),
  };
}

export function maxMinutesWarning(flags: Flags): readonly string[] {
  const minutes = flags.maxMinutes;
  return minutes !== undefined && minutes < MINUTES_A_DAY
    ? [
        `WARN --max-minutes ${String(minutes)} ends the runner after ${String(minutes)} minutes; a runner meant to work alone starts with no --max-minutes`,
      ]
    : [];
}

export function restartOf(env: Environment): number {
  const text = env[RESTART_VARIABLE] ?? '';
  return /^\d{1,6}$/u.test(text) ? Number(text) : 0;
}
