import { join, matchesGlob, posix } from 'node:path';
import { NamedError, causeOf, op, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { errorMessage } from '@better-effect/kernel/guards';
import { attempt } from '../airlocks/attempt.ts';
import type { Ports } from '../ports.ts';
import { configText, depsText } from '../templates/app-layout.ts';
import type { ImportStyle } from '../types.ts';

export interface AppLayoutOptions {
  readonly cwd: string;
  readonly layout: string | undefined;
  readonly importStyle: ImportStyle;
  readonly only?: string;
}

export interface AppLayoutResult {
  readonly written: readonly string[];
  readonly lines: readonly string[];
  readonly ownDeps?: readonly string[];
  readonly stopped?: { readonly cause: unknown };
}

interface LayoutEntry {
  readonly path: string;
  readonly target: string;
  readonly text: string;
}

const MONOREPO = 'monorepo';
const APPS_FOLDER = 'apps';
const END_TO_END_SUFFIX = '-e2e';
const SOURCE_FOLDER = 'src';
const NO_APP_LINE = 'init: no app layout written (no app folder found)';

class LeftoverLayoutError extends NamedError('LeftoverLayoutError')<{
  readonly message: string;
}> {}

const foldersOf = (options: AppLayoutOptions, ports: Ports): Op<readonly string[]> =>
  op('foldersOf')(async (): Promise<readonly string[]> => {
    if (options.layout !== MONOREPO) return [''];
    const apps = join(options.cwd, APPS_FOLDER);
    if (!(await ports.fs.exists(apps))) return [];
    const names = await ports.fs.list(apps);
    return names
      .filter((name) => !name.endsWith(END_TO_END_SUFFIX))
      .toSorted()
      .map((name) => posix.join(APPS_FOLDER, name));
  });

const isApp = (folder: string, options: AppLayoutOptions, ports: Ports): Op<boolean> =>
  op('isApp')(async (): Promise<boolean> => {
    const { cwd, only } = options;
    if (only !== undefined && !matchesGlob(posix.join(folder, SOURCE_FOLDER, 'deps.ts'), only)) {
      return false;
    }
    const hasConfig = await ports.fs.exists(join(cwd, folder, 'tsconfig.json'));
    return hasConfig && (await ports.fs.exists(join(cwd, folder, SOURCE_FOLDER)));
  });

const entriesOf = (
  folder: string,
  options: AppLayoutOptions,
  ports: Ports,
): Op<readonly LayoutEntry[]> =>
  op('entriesOf')(async (): Promise<readonly LayoutEntry[]> => {
    const source = posix.join(folder, SOURCE_FOLDER);
    const config = posix.join(source, 'config.ts');
    const deps = posix.join(source, 'deps.ts');
    const ops = posix.join(source, 'ops');
    const hasUserConfig = await ports.fs.exists(join(options.cwd, config));
    return [
      { path: deps, target: deps, text: depsText(options.importStyle, hasUserConfig) },
      { path: config, target: config, text: configText() },
      { path: ops, target: posix.join(ops, '.gitkeep'), text: '' },
    ];
  });

const writeLayouts = (
  options: AppLayoutOptions,
  ports: Ports,
  created: string[],
): Op<AppLayoutResult> =>
  op('writeLayouts')(async (ctx): Promise<AppLayoutResult> => {
    const written: string[] = [];
    const lines: string[] = [];
    for (const folder of await ctx.use(foldersOf(options, ports))) {
      if (!(await ctx.use(isApp(folder, options, ports)))) continue;
      for (const entry of await ctx.use(entriesOf(folder, options, ports))) {
        if (await ports.fs.exists(join(options.cwd, entry.path))) {
          lines.push(`init: kept ${entry.path}`);
          continue;
        }
        created.push(entry.path);
        await ports.fs.writeText(join(options.cwd, entry.target), entry.text);
        written.push(entry.target);
        lines.push(`init: wrote ${entry.path}`);
      }
    }
    if (lines.length === 0) lines.push(NO_APP_LINE);
    return { written, lines };
  });

const removeCreated = (
  created: readonly string[],
  cwd: string,
  ports: Ports,
): Op<readonly string[]> =>
  op('removeCreated')(async (): Promise<readonly string[]> => {
    const left: string[] = [];
    for (const path of created) {
      const removed = await attempt(async () => ports.fs.remove(join(cwd, path)));
      if (removed.kind !== 'ok') left.push(path);
    }
    return left;
  });

export const generateAppLayout = (options: AppLayoutOptions, ports: Ports): Op<AppLayoutResult> =>
  op('generateAppLayout')(async (ctx): Promise<AppLayoutResult> => {
    const created: string[] = [];
    const outcome = await attempt(async () => ctx.use(writeLayouts(options, ports, created)));
    if (outcome.kind === 'ok') return outcome.value;
    const cause = causeOf(outcome);
    const left = await ctx.use(removeCreated(created, options.cwd, ports));
    if (left.length === 0) return panic(cause);
    return panic(
      new LeftoverLayoutError({
        message: `${errorMessage(cause)}; could not remove ${left.join(', ')}: delete them before the next run`,
      }),
    );
  });
