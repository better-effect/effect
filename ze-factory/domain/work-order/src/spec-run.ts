import { all, recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  E2E_CONFIG,
  GRAPH_FILE,
  readReport,
  rootsOfGraph,
  rstestCommand,
} from '@better-effect/zf-gates';
import type { ReportRead } from '@better-effect/zf-gates';
import type { Environment } from '@better-effect/zf-model';
import { ranOf } from '@better-effect/zf-ports';
import { prepareEnv } from '@better-effect/zf-worktrees';
import { MEASURE_LIMIT_MS } from './measure-kit.ts';
import type { ScratchContext } from './scratch-request.ts';

export type SpecContext = Pick<
  ScratchContext,
  'exec' | 'files' | 'mainClone' | 'nxCacheFolder' | 'signal' | 'measureMs' | 'orderSpeed'
>;

export interface SpecRun {
  readonly spec: string;
  readonly where: string;
  readonly cwd: string;
  readonly line: string;
  readonly code: number | undefined;
  readonly note: string | undefined;
  readonly read: ReportRead | undefined;
  readonly output: string;
}

export const AGENT_NAME = 'agent-director';
export const RSTEST_BIN = 'node_modules/@rstest/core/bin/rstest.js';
const PACKAGE_FILE = 'package.json';

export function runEnv(context: SpecContext): Environment {
  return { ...prepareEnv(context.mainClone, context.nxCacheFolder), AI_AGENT: AGENT_NAME };
}

function existsIn(context: SpecContext, path: string): Op<boolean> {
  return recover(context.files.exists(path), { StateError: (): boolean => false });
}

function readIn(context: SpecContext, path: string): Op<string | undefined> {
  return recover(context.files.readText(path), { StateError: (): undefined => undefined });
}

function parentOf(path: string): string {
  const at = path.lastIndexOf('/');
  return at < 0 ? '' : path.slice(0, at);
}

export function projectRootOf(context: SpecContext, tree: string, spec: string): Op<string> {
  return op('spec-project-root')(async (ctx) => {
    const graph = await ctx.use(readIn(context, `${tree}/${GRAPH_FILE}`));
    const named = [...rootsOfGraph(graph).values()]
      .filter((root) => spec.startsWith(`${root}/`))
      .toSorted((a, b) => b.length - a.length)
      .at(0);
    if (named !== undefined) return named;
    let folder = parentOf(spec);
    while (folder !== '') {
      if (await ctx.use(existsIn(context, `${tree}/${folder}/${PACKAGE_FILE}`))) return folder;
      folder = parentOf(folder);
    }
    return '';
  });
}

const E2E_SUFFIX = '.e2e.spec.ts';

function configOf(context: SpecContext, cwd: string, relative: string): Op<string | undefined> {
  return op('spec-config')(async (ctx) => {
    if (!relative.endsWith(E2E_SUFFIX)) return undefined;
    return (await ctx.use(existsIn(context, `${cwd}/${E2E_CONFIG}`))) ? E2E_CONFIG : undefined;
  });
}

function lineOf(rstest: string, relative: string, config: string | undefined): string {
  return rstestCommand(rstest, [relative], config)
    .map((word) => (word === rstest ? RSTEST_BIN : word))
    .join(' ');
}

export function noteOf(read: ReportRead): string | undefined {
  if (read.counts === undefined)
    return 'the run printed no report that the agent-director can read';
  return read.complete ? undefined : 'the report of the run is not complete';
}

export function runSpec(
  context: SpecContext,
  place: { readonly tree: string; readonly where: string },
  spec: string,
): Op<SpecRun> {
  return op('run-spec')(async (ctx) => {
    const root = await ctx.use(projectRootOf(context, place.tree, spec));
    const relative = root === '' ? spec : spec.slice(root.length + 1);
    const cwd = root === '' ? place.tree : `${place.tree}/${root}`;
    const rstest = `${context.mainClone}/${RSTEST_BIN}`;
    const config = await ctx.use(configOf(context, cwd, relative));
    const line = lineOf(rstest, relative, config);
    const base = { spec, where: place.where, cwd, line };
    if (!(await ctx.use(existsIn(context, `${place.tree}/${spec}`)))) {
      return {
        ...base,
        code: undefined,
        note: 'not run: the spec does not exist there',
        read: undefined,
        output: '',
      };
    }
    if (!(await ctx.use(existsIn(context, rstest)))) {
      return {
        ...base,
        code: undefined,
        note: `not run: the main clone has no ${RSTEST_BIN}`,
        read: undefined,
        output: '',
      };
    }
    const [program = 'node', ...args] = rstestCommand(rstest, [relative], config);
    const ran = await ctx.use(
      ranOf(
        context.exec({
          command: program,
          args,
          cwd,
          env: runEnv(context),
          timeout: context.measureMs ?? MEASURE_LIMIT_MS,
          abort: context.signal,
          heavy: true,
        }),
      ),
    );
    if (ran.kind === 'error') {
      return {
        ...base,
        code: undefined,
        note: `not run: ${ran.text}`,
        read: undefined,
        output: '',
      };
    }
    const output = `${ran.output.stdout}${ran.output.stderr}`;
    const read = readReport(output.split(/\r?\n/u));
    return { ...base, code: ran.output.code, note: noteOf(read), read, output };
  });
}

function runTogether(
  context: SpecContext,
  place: { readonly tree: string; readonly where: string },
  specs: readonly string[],
): Op<readonly SpecRun[]> {
  const isE2e = (spec: string): boolean => spec.endsWith(E2E_SUFFIX);
  return op('run-specs-together')(async (ctx) => {
    const plain = specs.filter((spec) => !isE2e(spec));
    const runs = new Map<string, SpecRun>();
    const kept = await ctx.use(all(plain.map((spec) => runSpec(context, place, spec))));
    for (const run of kept) runs.set(run.spec, run);
    for (const spec of specs.filter(isE2e)) {
      if (context.signal.aborted) break;
      runs.set(spec, await ctx.use(runSpec(context, place, spec)));
    }
    return specs.flatMap((spec) => runs.get(spec) ?? []);
  });
}

export function runSpecs(
  context: SpecContext,
  place: { readonly tree: string; readonly where: string },
  specs: readonly string[],
): Op<readonly SpecRun[] | undefined> {
  return op('run-specs')(async (ctx) => {
    if (context.orderSpeed?.parallelRuns === true) {
      const runs = await ctx.use(runTogether(context, place, specs));
      return context.signal.aborted ? undefined : runs;
    }
    const done: SpecRun[] = [];
    for (const spec of specs) {
      done.push(await ctx.use(runSpec(context, place, spec)));
      if (context.signal.aborted) return undefined;
    }
    return done;
  });
}
