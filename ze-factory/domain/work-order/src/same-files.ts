import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { RunFiles } from '@better-effect/zf-state';
import type { InputFile } from './inputs.ts';
import { planHeadingsOf } from './measure-kit.ts';
import type { OpenPlan, OrderTuning } from './order-tuning.ts';
import { input } from './request-kinds.ts';

export const SAME_FILES_FILE = 'same-files.md';
const WHAT = 'The open issues whose plan names a file of this plan.';
const DUTY =
  'For each issue: add a dependency, fold one issue into the other, or say in the plan why both can go on.';
const ATTRIBUTES = '.gitattributes';
const GENERATED: Readonly<RegExp> = Object.freeze(
  /^(\S+)\s(?:.*\s)?linguist-generated(?:=true)?(?:\s|$)/u,
);

function globSource(pattern: string): string {
  return pattern.replaceAll(/\*\*\/|\*\*|\*|[.+?^${}()|[\]\\]/gu, (part) => {
    if (part === '**/') return '(?:.*/)?';
    if (part === '**') return '.*';
    return part === '*' ? '[^/]*' : `\\${part}`;
  });
}

function matcherOf(pattern: string): Readonly<RegExp> {
  const source = globSource(pattern.replace(/^\//u, ''));
  return new RegExp(pattern.includes('/') ? `^${source}$` : `(?:^|/)${source}$`, 'u');
}

function isGenerated(patterns: readonly string[], file: string): boolean {
  return patterns.some((pattern) => matcherOf(pattern).test(file));
}

function filesOfPlan(text: string, patterns: readonly string[]): readonly string[] {
  const named = planHeadingsOf(text).map((heading) => heading.path);
  return [...new Set(named)].filter((file) => !isGenerated(patterns, file));
}

export function generatedPatternsOf(attributes: string): readonly string[] {
  return attributes.split(/\r?\n/u).flatMap((line) => GENERATED.exec(line)?.[1] ?? []);
}

export function sameFilesText(
  own: { readonly issue: number; readonly body: string },
  plans: readonly OpenPlan[],
  patterns: readonly string[],
): string {
  const mine = new Set(filesOfPlan(own.body, patterns));
  const rows = plans
    .filter((plan) => plan.number !== own.issue)
    .toSorted((one, two) => one.number - two.number)
    .flatMap((plan) => {
      const shared = filesOfPlan(plan.body, patterns).filter((file) => mine.has(file));
      return shared.length === 0
        ? []
        : [
            `- #${String(plan.number)} ${plan.title}: ${shared.map((file) => `\`${file}\``).join(', ')}`,
          ];
    });
  return rows.length === 0
    ? 'No other open issue has a plan that names a file of this plan.\n'
    : `${DUTY}\n\n${rows.join('\n')}\n`;
}

export function sameFilesInput(
  context: Pick<OrderTuning, 'samePlanFiles' | 'openPlans'> & { readonly files: RunFiles },
  tree: string,
  own: { readonly issue: number; readonly body: string },
): Op<readonly InputFile[]> {
  return op('same-plan-files')(async (ctx) => {
    if (context.samePlanFiles !== true || context.openPlans === undefined) return [];
    const plans = await ctx.use(context.openPlans());
    if (plans === undefined) {
      return [input(SAME_FILES_FILE, WHAT, 'not compared: the board cannot be read.\n')];
    }
    const attributes = await ctx.use(
      recover(context.files.readText(`${tree}/${ATTRIBUTES}`), {
        StateError: (): undefined => undefined,
      }),
    );
    const patterns = generatedPatternsOf(attributes ?? '');
    return [input(SAME_FILES_FILE, WHAT, sameFilesText(own, plans, patterns))];
  });
}
