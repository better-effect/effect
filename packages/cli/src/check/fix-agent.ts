import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import type { CheckOptions, check } from '../check.ts';
import type { HarnessName, PolishHarness } from '../polish.ts';
import { resolveHarness } from '../polish/launchers.ts';
import type { DetectEnv } from '../polish/launchers.ts';
import type { Ports } from '../ports.ts';
import type { CheckPreset, CheckResult, ProjectInfo } from '../types.ts';
import type { CheckFixHooks } from './fix.ts';
import { commitFiles, gitRun } from './fix-agent-git.ts';
import { runAgentStep, scopedCheck } from './fix-agent-loop.ts';
import type { AgentRun, AgentTools } from './fix-agent-loop.ts';
import {
  COMPANION_RULES,
  companionPaths,
  companionRules,
  companionsOf,
} from './fix-agent-companions.ts';
import { agentRulesOf } from './fix-agent-rules.ts';
import { NO_REALPATH_LINE, isInScope, resolveScope } from './fix-agent-scope.ts';
import { CHECK_REPORT_FILE } from './output.ts';

export { isInScope, scopeFixes } from './fix-agent-scope.ts';

export type FixAgentName = 'claude' | 'codex';

export interface CheckAgentHooks extends CheckFixHooks {
  readonly env?: DetectEnv;
  readonly harness?: PolishHarness;
  readonly check?: typeof check;
}

export interface StepOne {
  readonly lines: readonly string[];
  readonly written: readonly string[];
}

export interface FixSteps {
  readonly refusal?: string;
  readonly lines: readonly string[];
  readonly agent: boolean;
  readonly scope: readonly string[];
  readonly findings: number;
  readonly afterStepOne: number;
}

export interface FixInput {
  readonly options: CheckOptions;
  readonly project: ProjectInfo;
  readonly ports: Ports;
  readonly hooks: CheckAgentHooks | undefined;
  readonly runCheck: typeof check;
  readonly stepOne: (scope: readonly string[]) => Op<StepOne>;
}

interface AgentChoice {
  readonly agent?: FixAgentName;
  readonly harness?: PolishHarness;
  readonly lines: readonly string[];
}

export const FIX_AGENTS: Readonly<Record<FixAgentName, HarnessName>> = Object.freeze({
  claude: 'claude-code',
  codex: 'codex',
});

export const FIX_AGENT_NAMES: readonly FixAgentName[] = Object.freeze(['claude', 'codex']);

export const AGENT_STEP_FLAGS: Readonly<Record<FixAgentName, string>> = Object.freeze({
  claude: '--permission-mode acceptEdits',
  codex: '--sandbox workspace-write',
});

const CODEX_POLISH_FLAG = '--full-auto';

const CODEX_STEP_FLAGS: readonly string[] = Object.freeze(['--sandbox', 'workspace-write']);

const CODEX_PROGRAM = 'codex';

const NO_ENV: DetectEnv = Object.freeze({});

const STEP_ONE_MESSAGE = 'check --fix: step 1 mechanical fixes';

const NO_LINK_LINE =
  "check --fix: the file system port has no link, so the isolated checkout cannot get the project's dependencies; nothing was written";

const DIRTY_LINE =
  'check --fix: the working tree is not clean; commit or stash your changes first, because step 2 rolls back with git; nothing was written';

const OUTPUT_FILE_LINE = `check --fix: ${CHECK_REPORT_FILE} is untracked; add it to .gitignore or remove it, because step 2 rolls back with git and needs a clean tree; nothing was written`;

export function agentNameOf(harness: HarnessName): FixAgentName | undefined {
  return FIX_AGENT_NAMES.find((name) => FIX_AGENTS[name] === harness);
}

const notFoundLine = (name: FixAgentName): string =>
  `check --fix: agent ${name} (${name}) not found in PATH; only step 1 ran`;

const questionOf = (installed: readonly FixAgentName[]): string =>
  `Hand what step 1 leaves to an AI agent? [${[...installed, 'none'].join('/')}] `;

function stepPorts(ports: Ports): Ports {
  return {
    ...ports,
    exec: {
      run: async (command, args, cwd) =>
        ports.exec.run(
          command,
          command === CODEX_PROGRAM
            ? args.flatMap((arg, at) =>
                at === 1 && arg === CODEX_POLISH_FLAG ? CODEX_STEP_FLAGS : [arg],
              )
            : args,
          cwd,
        ),
    },
  };
}

const harnessOf = (name: FixAgentName, ports: Ports, hooks: CheckAgentHooks | undefined) =>
  op('harnessOf')(async (ctx): Promise<PolishHarness | undefined> => {
    const found = await ctx.use(
      resolveHarness(FIX_AGENTS[name], stepPorts(ports), hooks?.env ?? ports.env ?? NO_ENV),
    );
    return found.harness === undefined ? undefined : (hooks?.harness ?? found.harness);
  });

const answerOf = (ports: Ports, hooks: CheckAgentHooks | undefined) =>
  op('answerOf')(async (ctx): Promise<FixAgentName | undefined> => {
    const interaction = hooks?.interaction;
    if (interaction?.interactive !== true) return undefined;
    const installed: FixAgentName[] = [];
    for (const name of FIX_AGENT_NAMES) {
      if ((await ctx.use(harnessOf(name, ports, hooks))) !== undefined) installed.push(name);
    }
    if (installed.length === 0) return undefined;
    const answer = (await interaction.ask(questionOf(installed))).trim().toLowerCase();
    return installed.find((name) => name === answer);
  });

export const chooseAgent = (
  requested: HarnessName | undefined,
  ports: Ports,
  hooks: CheckAgentHooks | undefined,
): Op<AgentChoice> =>
  op('chooseAgent')(async (ctx): Promise<AgentChoice> => {
    const named = requested === undefined ? undefined : agentNameOf(requested);
    const agent = named ?? (await ctx.use(answerOf(ports, hooks)));
    if (agent === undefined) return { lines: [] };
    const harness = await ctx.use(harnessOf(agent, ports, hooks));
    return harness === undefined ? { lines: [notFoundLine(agent)] } : { agent, harness, lines: [] };
  });

export function agentToolsOf(ports: Ports): AgentTools | string {
  const { fs } = ports;
  if (fs.realpath === undefined) return NO_REALPATH_LINE;
  if (fs.link === undefined) return NO_LINK_LINE;
  return { realpath: fs.realpath, linkDir: fs.link };
}

async function untrackedOutputOnly(project: ProjectInfo, ports: Ports): Promise<boolean> {
  const listed = await gitRun(ports, project.cwd, ['status', '--porcelain']);
  return listed.out.trim() === `?? ${CHECK_REPORT_FILE}`;
}

export async function gitRefusal(project: ProjectInfo, ports: Ports): Promise<string | undefined> {
  const prefix = await gitRun(ports, project.cwd, ['rev-parse', '--show-prefix']);
  if (!prefix.ok) {
    return `check --fix: git is needed for the agent step, and ${project.cwd} is not in a git repository; nothing was written`;
  }
  const below = prefix.out.trim();
  if (below !== '') {
    return `check --fix: the agent step runs from the root of the git repository, not from ${below}; run it there and name the files`;
  }
  if (await ports.git.isClean(project.cwd)) return undefined;
  return (await untrackedOutputOnly(project, ports)) ? OUTPUT_FILE_LINE : DIRTY_LINE;
}

async function commitStepOne(
  project: ProjectInfo,
  ports: Ports,
  files: readonly string[],
): Promise<string | undefined> {
  if (files.length === 0) return undefined;
  const done = await commitFiles(ports, project.cwd, files, STEP_ONE_MESSAGE);
  return done.ok
    ? undefined
    : `check --fix: step 1 wrote files but git could not commit them: ${done.cause}; step 2 did not start`;
}

export function scopedCount(result: CheckResult, scope: readonly string[]): number {
  return result.findings.filter((entry) => isInScope(entry.file, scope)).length;
}

export function dogfoodLine(
  steps: FixSteps,
  left: number,
  presets: readonly CheckPreset[],
): string {
  const byTool = steps.findings - steps.afterStepOne;
  const byAgent = steps.afterStepOne - left;
  return `check --fix: DOGFOOD findings=${String(steps.findings)} fixed-by-tool=${String(byTool)} fixed-by-agent-step=${String(byAgent)} left=${String(left)} presets=${presets.join('+')}`;
}

const refused = (refusal: string): FixSteps => ({
  refusal,
  lines: [],
  agent: false,
  scope: [],
  findings: 0,
  afterStepOne: 0,
});

const agentSteps = (
  input: FixInput,
  scope: readonly string[],
  chosen: { readonly agent: FixAgentName; readonly harness: PolishHarness },
) =>
  op('agentSteps')(async (ctx): Promise<FixSteps> => {
    const { options, project, ports, runCheck } = input;
    const tools = agentToolsOf(ports);
    if (typeof tools === 'string') return refused(tools);
    const agentRules = await agentRulesOf(project);
    if (!agentRules.ok) return refused(agentRules.line);
    const refusal = await gitRefusal(project, ports);
    if (refusal !== undefined) return refused(refusal);
    const run: AgentRun = {
      project,
      options,
      ports,
      harness: chosen.harness,
      agent: chosen.agent,
      flags: AGENT_STEP_FLAGS[chosen.agent],
      scope,
      allowed: [],
      companions: [],
      companionRules: COMPANION_RULES,
      agentRules: agentRules.rules,
      blockedRules: new Set(),
      runCheck,
      tools,
    };
    const findings = (await ctx.use(scopedCheck(run, project))).findings.length;
    const one = await ctx.use(input.stepOne(scope));
    const failure = await commitStepOne(project, ports, one.written);
    if (failure !== undefined) {
      return {
        lines: [...one.lines, failure],
        agent: true,
        scope,
        findings,
        afterStepOne: findings,
      };
    }
    const first = await ctx.use(scopedCheck(run, project));
    const rules = await companionRules(project, ports);
    const companions = companionPaths(first.findings, rules);
    const allowed = await companionsOf(first.findings, project, ports);
    const lines = await ctx.use(
      runAgentStep({ ...run, allowed, companions, companionRules: rules }, first),
    );
    return {
      lines: [...one.lines, ...lines],
      agent: true,
      scope,
      findings,
      afterStepOne: first.findings.length,
    };
  });

export const runFixSteps = (input: FixInput): Op<FixSteps> =>
  op('runFixSteps')(async (ctx): Promise<FixSteps> => {
    const { options, project, ports, hooks } = input;
    const scoped = await ctx.use(resolveScope(project, ports, options.files ?? []));
    if (!scoped.ok) return refused(scoped.line);
    const choice = await ctx.use(chooseAgent(options.fixAgent, ports, hooks));
    if (choice.agent === undefined || choice.harness === undefined) {
      const one = await ctx.use(input.stepOne(scoped.scope));
      return {
        lines: [...choice.lines, ...one.lines],
        agent: false,
        scope: scoped.scope,
        findings: 0,
        afterStepOne: 0,
      };
    }
    return ctx.use(
      agentSteps(input, scoped.scope, { agent: choice.agent, harness: choice.harness }),
    );
  });
