import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Command } from '@better-effect/zf-model';
import { faultOf, missingToolFault, verdictLess } from './gate-fault.ts';
import { findingOf, findingsFollowUp } from './gate-findings.ts';
import type { PlanToolName } from './gate-parse.ts';
import { mainSiteOf } from './gate-plan-base.ts';
import type { PlanBaseInput } from './gate-plan-base.ts';
import { runOf } from './gate-run.ts';
import type { Ran } from './gate-run.ts';
import { mainCloneCommandOf } from './main-clone-command.ts';
import type { GateDeps, Step } from './gate-types.ts';

const TOOLS = '{mainClone}/packages/tools';
const PLAN_GUIDE = '{mainClone}/ai-sdlc/common-knowledge/planning/plan-sections.md';
const BLOCK_GUIDE = '{mainClone}/ai-sdlc/common-knowledge/pipeline/5w1h.md';
const SHAPE_COMMAND: Command = Object.freeze([
  'node',
  '--conditions=@better-effect/source',
  `${TOOLS}/plan-shape/src/main.ts`,
  '--guide',
  PLAN_GUIDE,
  '--block-guide',
  BLOCK_GUIDE,
]);
const PLAN_TOOL_COMMANDS: Readonly<Record<PlanToolName, Command>> = Object.freeze({
  'plan-shape': Object.freeze([...SHAPE_COMMAND, '--require', 'form', '--file']),
  'plan-files': Object.freeze([...SHAPE_COMMAND, '--require', 'files', '--file']),
  'plan-tests': Object.freeze([...SHAPE_COMMAND, '--require', 'tests', '--file']),
  'plan-importers': Object.freeze([
    'node',
    '--conditions=@better-effect/source',
    `${TOOLS}/plan-readers/src/main.ts`,
    '--guide',
    PLAN_GUIDE,
    '--report',
    'importers',
    '--plan',
  ]),
});
const HEADLINE: Readonly<RegExp> = Object.freeze(
  /^plan-(?:shape: (?:the (?:block|criterion|plan) |line \d+ )|readers: the plan does not list )/u,
);
const TOOL_LINE: Readonly<RegExp> = Object.freeze(/^plan-(?:shape|readers): /u);
const PASSED: Readonly<RegExp> = Object.freeze(
  /^plan-(?:shape: the plan is complete|readers: the plan lists every )/mu,
);
const GUIDE_PREFIX = 'Guide: ';

function findingsOf(ran: Ran): Step | undefined {
  const found: string[][] = [];
  for (const line of ran.stdout.split(/\r?\n/u)) {
    if (line.trim() === '' || line.startsWith(GUIDE_PREFIX)) continue;
    if (HEADLINE.test(line)) found.push([line]);
    else if (TOOL_LINE.test(line)) return undefined;
    else found.at(-1)?.push(line);
  }
  if (found.length === 0) return undefined;
  return findingsFollowUp(
    'plan-tasks',
    found.map((lines) => findingOf(lines.join('\n'), [ran.log])),
  );
}

export function planToolGate(
  d: GateDeps,
  i: PlanBaseInput,
  tool: { readonly name: PlanToolName; readonly copy: string; readonly root?: string },
): Op<Step> {
  return op('gate-plan-tool')(async (ctx) => {
    const place = { mainClone: i.mainClone, worktree: i.mainClone };
    const made = await ctx.use(mainCloneCommandOf(PLAN_TOOL_COMMANDS[tool.name], place, d.exists));
    if (made.kind === 'missing') return missingToolFault('plan-tasks', made.path);
    const root = tool.root === undefined ? [] : ['--root', tool.root];
    const ran = await ctx.use(
      runOf(mainSiteOf(d, i), tool.name, [...made.command, tool.copy, ...root], {
        heavy: false,
        cwd: i.mainClone,
      }),
    );
    const fault = faultOf('plan-tasks', ran);
    if (fault !== undefined) return fault;
    if (ran.code === 0 && PASSED.test(ran.stdout)) return { kind: 'ok' };
    const found = ran.code === 1 ? findingsOf(ran) : undefined;
    return found ?? verdictLess('plan-tasks', ran);
  });
}
