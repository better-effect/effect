import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { join } from 'node:path';
import type { CheckOptions } from '../check.ts';
import { airlockPlacementOf } from '../init/placement.ts';
import type { Ports } from '../ports.ts';
import type { CheckFinding, CheckResult, ProjectInfo } from '../types.ts';
import { holdAirlocks } from './airlock-templates.ts';
import { AIRLOCK_DIR } from './airlocks.ts';
import {
  CONFIRM_ANSWERS,
  FIX_GENERATORS,
  applyMechanicalFixes,
  collectMechanicalFixes,
  scanFixSites,
} from './fix.ts';
import type { CheckFixHooks, CheckInteraction, MechanicalFixes } from './fix.ts';
import { dogfoodLine, runFixSteps, scopedCount } from './fix-agent.ts';
import type { CheckAgentHooks, FixSteps, StepOne } from './fix-agent.ts';
import { leftOutLines, scopeFixes } from './fix-agent-scope.ts';
import { selectedScope } from './fix-selected-scope.ts';
import { siteFinding, siteLine } from './fix-sites.ts';
import { check } from './project-check.ts';

async function confirmed(
  fixes: MechanicalFixes,
  interaction: CheckInteraction | undefined,
  yes: boolean,
): Promise<boolean> {
  if (yes || interaction?.interactive !== true) return true;
  const files = [...fixes.texts.keys()].toSorted();
  const listing = files.map(
    (file) => `  ${file} (${(fixes.producers.get(file) ?? []).join(', ')})`,
  );
  const answer = await interaction.ask(
    `${listing.join('\n')}\nApply mechanical fixes to ${String(files.length)} files? [y/N] `,
  );
  return CONFIRM_ANSWERS.includes(answer.trim().toLowerCase());
}

const NO_FIXES_LINE = 'check --fix: no mechanical fixes';

const siteFindings = (
  project: ProjectInfo,
  ports: Ports,
  hooks: CheckFixHooks | undefined,
  scope: readonly string[],
) =>
  op('siteFindings')(async (ctx): Promise<readonly CheckFinding[]> => {
    const sites = await ctx.use(
      scanFixSites(project.cwd, ports, hooks?.generators ?? FIX_GENERATORS, scope),
    );
    return sites.map(siteFinding);
  });

const withSites =
  (run: typeof check, hooks: CheckFixHooks | undefined, scope: readonly string[]): typeof check =>
  (project, options, ports) =>
    op('withSites')(async (ctx): Promise<CheckResult> => {
      const result = await ctx.use(run(project, options, ports));
      const sites = await ctx.use(siteFindings(project, ports, hooks, scope));
      if (sites.length === 0) return result;
      return { ...result, findings: [...result.findings, ...sites], exitCode: 1 };
    });

async function realAirlocksDir(cwd: string, folder: string, ports: Ports): Promise<string> {
  const path = join(cwd, folder);
  if (!(await ports.fs.exists(path))) return path;
  return (await ports.fs.realpath?.(path)) ?? path;
}

const applyFixes = (
  project: ProjectInfo,
  ports: Ports,
  hooks: CheckFixHooks | undefined,
  yes: boolean,
  scope: readonly string[],
) =>
  op('applyFixes')(async (ctx): Promise<StepOne> => {
    const placement = await ctx.use(airlockPlacementOf(project, ports));
    const collected = await ctx.use(
      collectMechanicalFixes(project.cwd, ports, hooks?.generators ?? FIX_GENERATORS, scope),
    );
    const held = holdAirlocks(
      collected,
      await realAirlocksDir(project.cwd, placement.folder, ports),
      placement.moduleFolder,
      placement.folder === AIRLOCK_DIR
        ? undefined
        : await realAirlocksDir(project.cwd, AIRLOCK_DIR, ports),
    );
    const fixes = scopeFixes(held.fixes, scope);
    const siteLines = (held.fixes.sites ?? []).map(siteLine);
    const leftOut = [...leftOutLines(held.fixes, scope), ...held.lines];
    if (fixes.texts.size === 0) {
      return { lines: [NO_FIXES_LINE, ...leftOut, ...siteLines], written: [] };
    }
    if (!(await confirmed(fixes, hooks?.interaction, yes))) {
      return { lines: ['check --fix: no files changed', ...leftOut], written: [] };
    }
    const applied = await ctx.use(applyMechanicalFixes(project.cwd, ports, fixes));
    if (applied.written) {
      return {
        lines: [...applied.lines, ...leftOut, ...siteLines],
        written: [...fixes.texts.keys()],
      };
    }
    return {
      lines: [
        `check --fix: ${applied.changed.join(', ')} changed after the fixes were computed; no files changed. Run better-effect check --fix again.`,
        ...leftOut,
      ],
      written: [],
    };
  });

export const fixStepsOf = (
  options: CheckOptions,
  project: ProjectInfo,
  ports: Ports,
  hooks: CheckAgentHooks | undefined,
): Op<FixSteps | undefined> =>
  op('fixStepsOf')(async (ctx): Promise<FixSteps | undefined> => {
    if (options.fix !== true) return Promise.resolve(undefined);
    const scoped = await ctx.use(selectedScope(project, ports, options.files ?? []));
    return ctx.use(
      runFixSteps({
        options,
        project,
        ports,
        hooks,
        runCheck: withSites(hooks?.check ?? check, hooks, scoped.kind === 'ok' ? scoped.value : []),
        stepOne: (scope) => applyFixes(project, ports, hooks, options.yes === true, scope),
      }),
    );
  });

export const countedResult = (
  steps: FixSteps | undefined,
  result: CheckResult,
  project: ProjectInfo,
  ports: Ports,
  hooks: CheckAgentHooks | undefined,
): Op<CheckResult> =>
  op('countedResult')(async (ctx): Promise<CheckResult> => {
    if (steps?.agent !== true) return result;
    const sites = await ctx.use(siteFindings(project, ports, hooks, steps.scope));
    return { ...result, findings: [...result.findings, ...sites] };
  });

export function fixReport(steps: FixSteps | undefined, result: CheckResult): readonly string[] {
  if (steps?.agent !== true) return [];
  return [dogfoodLine(steps, scopedCount(result, steps.scope), result.presets ?? [])];
}

export function exitCodeOf(steps: FixSteps | undefined, result: CheckResult): 0 | 1 {
  if (steps?.agent !== true) return result.exitCode;
  return scopedCount(result, steps.scope) === 0 ? 0 : 1;
}
