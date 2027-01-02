import { BOARD_CONFIG } from '../config.ts';
import { durationText } from './texts.ts';
import type { Finding, FindingLevel, FindingRule } from './types.ts';

type GroupText = (items: readonly Finding[], now: number) => string;

interface Rule {
  readonly level: FindingLevel;
  readonly todo: string;
  readonly group: GroupText;
}

const { limits } = BOARD_CONFIG;

function rule(level: FindingLevel, todo: string, group: GroupText): Rule {
  return { level, todo, group };
}

function many(items: readonly Finding[]): string {
  return String(items.length);
}

function oldest(items: readonly Finding[], now: number): string {
  return durationText(now - Math.min(...items.map((item) => item.at)));
}

const RULES: Readonly<Record<FindingRule, Rule>> = Object.freeze({
  'D-01': Object.freeze(
    rule(
      'HIGH',
      'Look at the machine of the runner. The next worker takes the item over.',
      (items) => `${many(items)} slots hold an item with a lease that ended`,
    ),
  ),
  'D-02': Object.freeze(
    rule(
      'HIGH',
      'Start the runner again, or release the claim by hand.',
      (items) => `${many(items)} slots hold an item and their runner stopped`,
    ),
  ),
  'D-03': Object.freeze(
    rule(
      'HIGH',
      'Look at the machine of the runner. Stop it with a stop line, or start it again.',
      (items) => `${many(items)} runners gave no sign and have no stop line`,
    ),
  ),
  'D-04': Object.freeze(
    rule(
      'HIGH',
      'Read the TRACE markers of the issue and fix the cause before the next run.',
      (items) =>
        `${many(items)} issues failed ${String(limits.failures)} or more times in 24 hours`,
    ),
  ),
  'D-05': Object.freeze(
    rule(
      'MEDIUM',
      'Read the newest markers of the run. Stop the run when it makes no progress.',
      (items) => `${many(items)} slots work for more than ${durationText(limits.longRunMs)}`,
    ),
  ),
  'D-06': Object.freeze(
    rule(
      'MEDIUM',
      `Start a runner with the job ${BOARD_CONFIG.reportJob}: it writes the morning report.`,
      () => `nobody holds the job ${BOARD_CONFIG.reportJob} and slots work`,
    ),
  ),
  'D-07': Object.freeze(
    rule(
      'MEDIUM',
      'Fix the failed checks. The verdict stands for the reviewed head only.',
      (items) => `${many(items)} PRs are approved and have failed checks`,
    ),
  ),
  'D-08': Object.freeze(
    rule(
      'MEDIUM',
      'Start a runner for this stage, or take the item by hand.',
      (items, now) =>
        `${many(items)} PRs wait in a review stage and nobody holds them · oldest ${oldest(items, now)}`,
    ),
  ),
  'D-09': Object.freeze(
    rule(
      'MEDIUM',
      'Answer the question of the issue.',
      (items) => `${many(items)} PRs wait for the owner`,
    ),
  ),
  'D-10': Object.freeze(
    rule(
      'MEDIUM',
      'Add a Closes line with the issue to the body of the PR.',
      (items) => `${many(items)} PRs close no issue`,
    ),
  ),
  'D-11': Object.freeze(
    rule(
      'LOW',
      'Add the stage label to the issue.',
      (items) => `${many(items)} PRs have an issue with no stage`,
    ),
  ),
  'D-12': Object.freeze(
    rule(
      'LOW',
      'Set the stage label of the PR to the stage of its issue.',
      (items) => `${many(items)} PRs have a stage label that differs from their issue`,
    ),
  ),
  'D-13': Object.freeze(
    rule(
      'LOW',
      'Remove the cause of the block, then remove the label blocked.',
      (items) => `${many(items)} PRs are blocked`,
    ),
  ),
  'D-14': Object.freeze(
    rule(
      'LOW',
      'Read the TRACE of the run and fix the step that left the path.',
      (items) => `${many(items)} runs left the path ${String(limits.offPath)} or more times`,
    ),
  ),
  'D-15': Object.freeze(
    rule(
      'LOW',
      'Update the runner so that its TRACE reports the tokens and the price.',
      (items) => `${many(items)} runners have traces with no tokens or no price`,
    ),
  ),
  'D-16': Object.freeze(
    rule(
      'LOW',
      'Update the runner and start it with a start line.',
      (items) => `${many(items)} authors run slots with the old worker id`,
    ),
  ),
  'D-17': Object.freeze(
    rule(
      'LOW',
      'Open the first comment that is not read and fix its marker.',
      () => 'comments are not read',
    ),
  ),
});

export function ruleTodo(name: FindingRule): string {
  return RULES[name].todo;
}

export function ruleLevel(name: FindingRule): FindingLevel {
  return RULES[name].level;
}

export function ruleGroupText(name: FindingRule, items: readonly Finding[], now: number): string {
  return RULES[name].group(items, now);
}
