import {
  API_REPORT_COMMAND,
  GREEN_REPOSITORY_COMMAND,
  RED_COVERAGE_COMMAND,
  RED_REPOSITORY_COMMAND,
  REPO_CHECKS_COMMAND,
} from './gate-ci-names.ts';
import { op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { attempt } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { GateName } from './gate-parse.ts';
import {
  LINT_TYPES_AFFECTED_COMMAND,
  RED_LINT_TYPES_COMMAND,
  VOCABULARY_COMMAND,
} from './gate-parse.ts';
import { mainCloneCommandOf } from './main-clone-command.ts';
import type { GateCommands } from './gate-types.ts';

export interface StartFinding {
  readonly gate: GateName;
  readonly why: string;
}

export interface StartDeps {
  readonly exists: (file: string) => Op<boolean>;
  readonly readText: (file: string) => Op<string | undefined, StateError>;
  readonly programFound: (program: string) => Op<boolean>;
}

export interface StartInput {
  readonly mainClone: string;
  readonly commands: GateCommands;
}

const NX_BIN = 'node_modules/.bin/nx';
const RSTEST_BIN = 'node_modules/@rstest/core/bin/rstest.js';
const PNPM_TOOLS: readonly string[] = Object.freeze(['nx', 'exec', 'dlx', 'run', 'x']);

interface Entry {
  readonly gate: GateName;
  readonly words: readonly string[];
}

function entriesOf(commands: GateCommands): readonly Entry[] {
  return [
    { gate: 'preflight', words: commands.preflight },
    { gate: 'red-scope', words: commands.redScope },
    { gate: 'clean-room', words: commands.cleanRoom },
    { gate: 'plan-base', words: commands.planBase },
    { gate: 'vocabulary', words: VOCABULARY_COMMAND },
    { gate: 'red-lint-types', words: RED_LINT_TYPES_COMMAND },
    { gate: 'lint-types', words: LINT_TYPES_AFFECTED_COMMAND },
    { gate: 'api-report', words: API_REPORT_COMMAND },
    { gate: 'red-repository', words: RED_REPOSITORY_COMMAND },
    { gate: 'red-coverage', words: RED_COVERAGE_COMMAND },
    { gate: 'green-repository', words: GREEN_REPOSITORY_COMMAND },
    { gate: 'repo-checks', words: REPO_CHECKS_COMMAND },
  ];
}

function scriptOf(words: readonly string[]): string | undefined {
  if (words[0] !== 'pnpm') return undefined;
  const name = words.slice(1).find((word) => !word.startsWith('-'));
  return name === undefined || PNPM_TOOLS.includes(name) ? undefined : name;
}

function scriptsOf(text: string | undefined): ReadonlySet<string> | undefined {
  if (text === undefined) return undefined;
  const parsed = settleSync((): unknown => JSON.parse(text));
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { scripts } = parsed.value;
  return isRecord(scripts) ? new Set(Object.keys(scripts)) : new Set();
}

function scriptReason(
  deps: StartDeps,
  mainClone: string,
  words: readonly string[],
): Op<string | undefined> {
  return op('gate-start-script')(async (ctx) => {
    const script = scriptOf(words);
    if (script === undefined) return undefined;
    const text = await ctx.use(attempt(deps.readText(`${mainClone}/package.json`)));
    const scripts = scriptsOf(text.kind === 'ok' ? text.value : undefined);
    if (scripts === undefined) return 'package.json of the main clone cannot be read';
    return scripts.has(script)
      ? undefined
      : `package.json of the main clone has no script ${script}`;
  });
}

function binaryReason(deps: StartDeps, mainClone: string, entry: Entry): Op<string | undefined> {
  return op('gate-start-binary')(async (ctx) => {
    const needed = [
      ...(entry.words[1] === 'nx' ? [`${mainClone}/${NX_BIN}`] : []),
      ...(entry.gate === 'preflight' ? [`${mainClone}/${RSTEST_BIN}`] : []),
    ];
    for (const path of needed) {
      if (!(await ctx.use(deps.exists(path)))) return `the main clone has no ${path}`;
    }
    return undefined;
  });
}

function reasonsOf(deps: StartDeps, input: StartInput, entry: Entry): Op<readonly string[]> {
  return op('gate-start-reasons')(async (ctx) => {
    const { mainClone } = input;
    const reasons: (string | undefined)[] = [];
    const [program = ''] = entry.words;
    if (!(await ctx.use(deps.programFound(program)))) {
      reasons.push(`the program ${program} is not found`);
    }
    const made = await ctx.use(
      mainCloneCommandOf(entry.words, { mainClone, worktree: mainClone }, deps.exists),
    );
    if (made.kind === 'missing') reasons.push(`the main clone has no ${made.path}`);
    reasons.push(await ctx.use(scriptReason(deps, mainClone, entry.words)));
    reasons.push(await ctx.use(binaryReason(deps, mainClone, entry)));
    return reasons.filter((reason) => reason !== undefined);
  });
}

export function programFoundOf(
  path: string | undefined,
  exists: (file: string) => Op<boolean>,
): (program: string) => Op<boolean> {
  const folders = (path ?? '').split(':').filter((folder) => folder !== '');
  return (program) =>
    op('gate-start-program')(async (ctx) => {
      if (program === '') return false;
      if (program.includes('/')) return ctx.use(exists(program));
      for (const folder of folders) {
        if (await ctx.use(exists(`${folder}/${program}`))) return true;
      }
      return false;
    });
}

export function gateStartFindings(deps: StartDeps, input: StartInput): Op<readonly StartFinding[]> {
  return op('gate-start-findings')(async (ctx) => {
    const found: StartFinding[] = [];
    for (const entry of entriesOf(input.commands)) {
      const reasons = await ctx.use(reasonsOf(deps, input, entry));
      if (reasons.length > 0) found.push({ gate: entry.gate, why: reasons.join('; ') });
    }
    return found;
  });
}
