import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GRAPH_FILE, pathMatcherOf, plannedFilesOf, rootsOfGraph } from '@better-effect/zf-gates';
import type { GateStep } from '@better-effect/zf-gates';
import { attempt } from '@better-effect/zf-model';
import type { GateFinding } from '@better-effect/zf-model';
import { runFilesOf } from '@better-effect/zf-state';
import { patchedTestsOf } from '@better-effect/zf-work-order';
import type { Held } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';

type Mode = NonNullable<ActInput['d']['commands']['planRunOnRecord']>;

const TEST_TARGET = 'test';
const SPEC_END = '.spec.ts';
const NEW_WORD: Readonly<RegExp> = Object.freeze(/\bnew\b/iu);
const EXIT =
  'Send a `run-target` request with the target `test`, each named project and the proof patch as `patch`. Repair what fails, or list it in the plan. Then write the result again.';

export function listedProjectsOf(
  files: readonly string[],
  roots: ReadonlyMap<string, string>,
): readonly string[] {
  const byLength = [...roots].toSorted(([, a], [, b]) => b.length - a.length);
  const found = files.flatMap((file) => {
    const owner = byLength.find(([, root]) => file.startsWith(`${root}/`));
    return owner === undefined ? [] : [owner[0]];
  });
  return [...new Set(found)].toSorted();
}

export function plannedNewIdsOf(plan: string): readonly string[] {
  const { files } = plannedFilesOf(plan);
  const blocks = files
    .filter(({ path: file, note }) => file.endsWith(SPEC_END) && NEW_WORD.test(note))
    .map((file) => file.text);
  const lines = plan.split(/\r?\n/u).filter((line) => NEW_WORD.test(line));
  const text = [...blocks, ...lines].join('\n');
  return [
    ...new Set(
      Array.from(
        text.matchAll(/\[([A-Z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*-\d+)\]/gu),
        ([, id = '']) => id,
      ),
    ),
  ];
}

function findingOf(what: string): GateFinding {
  return { what, logs: [], exit: EXIT };
}

function stepOf(mode: Mode, missing: readonly string[], unseen: readonly string[]): GateStep {
  const projects = `The plan run holds no \`test\` report with a patch for the project of a listed source file: ${missing.join(', ')}.`;
  const ids = `No patch and no report of the plan run names these planned new cases: ${unseen.join(', ')}.`;
  const said = [...(missing.length === 0 ? [] : [projects]), ...(unseen.length === 0 ? [] : [ids])];
  if (said.length === 0) return { kind: 'ok' };
  return missing.length > 0 && mode === 'refuse'
    ? { kind: 'follow-up', gate: 'plan-base', findings: said.map(findingOf) }
    : { kind: 'ok', notes: said.map((line) => `plan-tests: ${line}`) };
}

export function planTestsCheck(a: ActInput, held: Held, plan: string): Op<GateStep> {
  return op('finish-plan-tests')(async (ctx) => {
    const { commands, files, mainClone, readText } = a.d;
    const mode = commands.planRunOnRecord ?? 'off';
    if (mode === 'off') return { kind: 'ok' };
    const graph = await ctx.use(attempt(readText(path.join(mainClone, GRAPH_FILE))));
    const roots = rootsOfGraph(graph.kind === 'ok' ? graph.value : undefined, TEST_TARGET);
    if (roots.size === 0) {
      return { kind: 'ok', notes: ['plan-tests: not checked, the project graph has no project'] };
    }
    const frozen = pathMatcherOf(commands.frozenPaths);
    const listed = plannedFilesOf(plan)
      .files.map((file) => file.path)
      .filter((file) => !frozen(file));
    const ran = await ctx.use(patchedTestsOf(runFilesOf(files), held.run.runDir));
    const missing = listedProjectsOf(listed, roots).filter((name) => !ran.projects.includes(name));
    const unseen = plannedNewIdsOf(plan).filter((id) => !ran.text.includes(id));
    return stepOf(mode, missing, unseen);
  });
}
