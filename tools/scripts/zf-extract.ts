import { argv } from 'node:process';
import { outcomeMessage } from '@better-effect/kernel/guards';
import {
  FACTORY_ROOT,
  LEGACY_SRC,
  LEGACY_TEST,
  OWNER_TABLE,
  dirtyPaths,
  exportsOf,
  filesUnder,
  formatFiles,
  git,
  gitMove,
  readText,
  writeText,
} from './airlocks/zf-extract-io.ts';
import type { Done, ModuleExports } from './airlocks/zf-extract-io.ts';
import { checkProblems, depsOf, ownerTableOf, planMove, planSpec } from './zf-extract-check.ts';
import type { MovePlan } from './zf-extract-check.ts';
import {
  PACKAGES,
  declaredOf,
  deepSpecifier,
  isShimText,
  ownerIndex,
  shimText,
  targetOf,
} from './zf-extract-plan.ts';
import { splitOfShim } from './zf-extract-split.ts';
import type { SplitMap, Splits } from './zf-extract-split.ts';

type Place = readonly [module: string, to: string];

export interface Outcome {
  readonly code: number;
  readonly lines: readonly string[];
}

export type Formatter = (root: string, files: readonly string[]) => Done<string>;

export const EXIT_DONE = 0;
export const EXIT_FINDINGS = 1;
export const EXIT_PRECONDITION = 2;

export const USAGE =
  'usage: node --conditions=@better-effect/source tools/scripts/zf-extract.ts <move|specs|check|deps> --owner <owner> [--names a,b] [--dry-run]';

const stop = (...lines: readonly string[]): Outcome => ({ code: EXIT_PRECONDITION, lines });
const failed = (done: Done<unknown>): Outcome | undefined =>
  done.kind === 'ok' ? undefined : stop(`zf-extract: ${outcomeMessage(done)}`);

function read(root: string, relative: string): string | undefined {
  const done = readText(root, relative);
  return done.kind === 'ok' ? done.value : undefined;
}

function filesOf(root: string, relative: string): ReadonlyMap<string, string> {
  const done = filesUnder(root, relative);
  return done.kind === 'ok' ? done.value : new Map<string, string>();
}

function flagOf(args: readonly string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
}

interface Context {
  readonly root: string;
  readonly owner: string;
  readonly modules: readonly string[];
  readonly index: ReadonlyMap<string, string>;
  readonly folder: string;
  readonly name: string;
  readonly format: Formatter;
}

function contextOf(args: readonly string[], root: string, format: Formatter): Context | Outcome {
  const owner = flagOf(args, '--owner');
  const text = read(root, OWNER_TABLE);
  const table = text === undefined ? undefined : ownerTableOf(text);
  if (table === undefined)
    return stop(`zf-extract: the owner table ${OWNER_TABLE} is not readable`);
  const info = owner === undefined ? undefined : PACKAGES[owner];
  const modules = owner === undefined ? undefined : table[owner];
  if (owner === undefined || info === undefined || modules === undefined) {
    return stop(USAGE);
  }
  return {
    root,
    owner,
    modules,
    index: ownerIndex(table),
    folder: `${FACTORY_ROOT}/${info.folder}`,
    name: info.name,
    format,
  };
}

const legacyFile = (module: string): string => `${LEGACY_SRC}/${module}.ts`;

function legacyTexts(context: Context, modules: readonly string[]): ReadonlyMap<string, string> {
  return new Map(
    modules.flatMap((module) => {
      const text = read(context.root, legacyFile(module));
      return text === undefined ? [] : [[module, text] as const];
    }),
  );
}

function extractedOf(context: Context): ReadonlySet<string> {
  const extracted = new Set<string>();
  for (const module of context.index.keys()) {
    const text = read(context.root, legacyFile(module));
    if (text !== undefined && isShimText(text)) extracted.add(module);
  }
  return extracted;
}

function splitsOf(context: Context): Splits {
  const splits = new Map<string, SplitMap>();
  for (const module of context.index.keys()) {
    const text = read(context.root, legacyFile(module));
    const split = text !== undefined && isShimText(text) ? splitOfShim(text) : undefined;
    if (split !== undefined) splits.set(module, split);
  }
  return splits;
}

function dirtyOutcome(context: Context, paths: readonly string[]): Outcome | undefined {
  const dirty = dirtyPaths(context.root, paths);
  if (dirty.kind !== 'ok') return failed(dirty) ?? stop();
  return dirty.value.length === 0
    ? undefined
    : stop(`zf-extract: the work tree has changes in: ${dirty.value.join(', ')}`);
}

function relocate(
  context: Context,
  plan: MovePlan,
  place: Place,
  names: ModuleExports | undefined,
): Outcome | undefined {
  const [module, to] = place;
  const shim = shimText(
    deepSpecifier(context.owner, module),
    names?.values ?? [],
    names?.types ?? [],
  );
  return (
    failed(gitMove(context.root, legacyFile(module), to)) ??
    failed(writeText(context.root, to, plan.rewritten.get(module) ?? '')) ??
    failed(writeText(context.root, legacyFile(module), shim)) ??
    failed(git(context.root, ['add', '--', legacyFile(module)]))
  );
}

function preflight(context: Context): MovePlan | Outcome {
  const missing = context.modules.filter(
    (module) => read(context.root, legacyFile(module)) === undefined,
  );
  if (missing.length > 0)
    return stop(...missing.map((module) => `${module}.ts: the module file is missing`));
  const dirty = dirtyOutcome(context, [...context.modules.map(legacyFile), context.folder]);
  if (dirty !== undefined) return dirty;
  const plan = planMove({
    owner: context.owner,
    modules: context.modules,
    texts: legacyTexts(context, context.modules),
    index: context.index,
    extracted: extractedOf(context),
    splits: splitsOf(context),
  });
  return plan.problems.length > 0 ? stop(...plan.problems) : plan;
}

function move(context: Context, dryRun: boolean): Outcome {
  const plan = preflight(context);
  if ('code' in plan) return plan;
  const places = context.modules.map((module): Place => [
    module,
    `${context.folder}/src/${targetOf(module)}`,
  ]);
  if (dryRun) {
    return {
      code: EXIT_DONE,
      lines: [
        ...places.map(([module, to]) => `would move ${module}.ts -> ${to}`),
        ...plan.warnings,
      ],
    };
  }
  const exported = exportsOf(context.root, context.modules);
  if (exported.kind !== 'ok') return failed(exported) ?? stop();
  for (const place of places) {
    const problem = relocate(context, plan, place, exported.value.get(place[0]));
    if (problem !== undefined) return problem;
  }
  const touched = places.flatMap(([module, to]) => [to, legacyFile(module)]);
  return (
    failed(context.format(context.root, touched)) ?? {
      code: EXIT_DONE,
      lines: [...places.map(([module, to]) => `moved ${module}.ts -> ${to}`), ...plan.warnings],
    }
  );
}

function specs(context: Context, names: readonly string[]): Outcome {
  const sources = names.map(
    (name) => [name, `${LEGACY_TEST}/agent-director-${name}.spec.ts`] as const,
  );
  const missing = sources.filter(([, file]) => read(context.root, file) === undefined);
  if (missing.length > 0)
    return stop(...missing.map(([, file]) => `${file}: the spec file is missing`));
  const dirty = dirtyOutcome(
    context,
    sources.map(([, file]) => file),
  );
  if (dirty !== undefined) return dirty;
  const extracted = extractedOf(context);
  const splits = splitsOf(context);
  const plans = sources.map(([name, file]) => ({
    name,
    file,
    plan: planSpec({
      owner: context.owner,
      name,
      text: read(context.root, file) ?? '',
      index: context.index,
      extracted,
      splits,
    }),
  }));
  const problems = plans.flatMap(({ plan }) => plan.problems);
  if (problems.length > 0) return stop(...problems);
  const touched: string[] = [];
  for (const { name, file, plan } of plans) {
    const to = `${context.folder}/test/${name}.spec.ts`;
    const problem =
      failed(gitMove(context.root, file, to)) ?? failed(writeText(context.root, to, plan.text));
    if (problem !== undefined) return problem;
    touched.push(to);
  }
  const formatted = failed(context.format(context.root, touched));
  return (
    formatted ?? {
      code: EXIT_DONE,
      lines: plans.map(
        ({ file, name }) => `moved ${file} -> ${context.folder}/test/${name}.spec.ts`,
      ),
    }
  );
}

function check(context: Context): Outcome {
  const legacy = new Map(
    context.modules.map((module) => [module, read(context.root, legacyFile(module))] as const),
  );
  const files = new Map([
    ...[...filesOf(context.root, `${context.folder}/src`)].map(
      ([file, text]) => [`src/${file}`, text] as const,
    ),
    ...[...filesOf(context.root, `${context.folder}/test`)].map(
      ([file, text]) => [`test/${file}`, text] as const,
    ),
  ]);
  const declared = declaredOf(read(context.root, `${context.folder}/package.json`) ?? '');
  const problems = checkProblems({
    owner: context.owner,
    modules: context.modules,
    legacy,
    files,
    declared,
  });
  return problems.length === 0
    ? { code: EXIT_DONE, lines: [`zf-extract check: ${context.owner}: 0 problems`] }
    : { code: EXIT_FINDINGS, lines: problems };
}

function deps(context: Context): Outcome {
  const texts = new Map(
    context.modules.flatMap((module) => {
      const own = read(context.root, legacyFile(module));
      const text =
        own !== undefined && !isShimText(own)
          ? own
          : read(context.root, `${context.folder}/src/${targetOf(module)}`);
      return text === undefined ? [] : [[module, text] as const];
    }),
  );
  const declared = declaredOf(read(context.root, `${context.folder}/package.json`) ?? '');
  const missing = depsOf(context.owner, context.modules, texts, context.index).filter(
    (name) => !declared.has(name),
  );
  return { code: EXIT_DONE, lines: missing.map((name) => `${context.owner}: ${name}`) };
}

export function run(
  args: readonly string[],
  root: string,
  format: Formatter = formatFiles,
): Outcome {
  const [command] = args;
  const context = contextOf(args, root, format);
  if ('code' in context) return context;
  if (command === 'move') return move(context, args.includes('--dry-run'));
  if (command === 'specs') {
    const names = (flagOf(args, '--names') ?? '').split(',').filter((name) => name !== '');
    return names.length === 0 ? stop(USAGE) : specs(context, names);
  }
  if (command === 'check') return check(context);
  if (command === 'deps') return deps(context);
  return stop(USAGE);
}

if (argv[1] === import.meta.filename) {
  const outcome = run(argv.slice(2), process.cwd());
  for (const line of outcome.lines)
    (outcome.code === EXIT_DONE ? console.log : console.error)(line);
  process.exitCode = outcome.code;
}
