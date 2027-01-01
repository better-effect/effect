import { join, matchesGlob, posix } from 'node:path';
import { causeOf, op, panic, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { isString } from '@better-effect/kernel/guards';
import type { Fs, Ports } from '../ports.ts';
import { configText, depsText } from '../templates/app-layout.ts';
import type { ImportStyle } from '../types.ts';
import { candidateExists, createFile, creatorOf, folderNames, namesIn } from './create-entries.ts';
import type { Creator } from './create-entries.ts';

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

interface ModulePlace {
  readonly path: string;
  readonly wanted: readonly string[];
  readonly text: string;
  readonly ownTexts: readonly string[];
}

interface ModuleFill {
  readonly own: boolean;
  readonly beside: boolean;
}

interface Progress {
  readonly cwd: string;
  readonly fs: Fs;
  readonly creator: Creator;
  readonly written: string[];
  readonly ownDeps: string[];
  readonly lines: string[];
}

const MONOREPO = 'monorepo';
const APPS_FOLDER = 'apps';
const END_TO_END_SUFFIX = '-e2e';
const SOURCE_FOLDER = 'src';
const FOLDER_MARKER = '.gitkeep';
const MODULE_ENDINGS = Object.freeze(['.ts', '.tsx', '.d.ts', '.js', '.jsx', '']);
const NO_APP_LINE = 'init: no app layout written (no app folder found)';
const NO_CREATE_LINE =
  'init: no app layout written (the file system port has no createText or no createDir)';
const STOPPED_LINE =
  'init: the app layout is not complete: the files above stay, and the next run adds the rest';

const foldersOf = (options: AppLayoutOptions, fs: Fs): Op<readonly string[]> =>
  op('foldersOf')(async (ctx): Promise<readonly string[]> => {
    if (options.layout !== MONOREPO) return [''];
    const apps = join(options.cwd, APPS_FOLDER);
    if (!(await ctx.use(candidateExists(apps, fs)))) return [];
    const names = (await ctx.use(folderNames(apps, fs))) ?? [];
    return names
      .filter((name) => !name.endsWith(END_TO_END_SUFFIX))
      .toSorted()
      .map((name) => posix.join(APPS_FOLDER, name));
  });

const isApp = (folder: string, options: AppLayoutOptions, fs: Fs): Op<boolean> =>
  op('isApp')(async (ctx): Promise<boolean> => {
    const { cwd, only } = options;
    if (only !== undefined && !matchesGlob(posix.join(folder, SOURCE_FOLDER, 'deps.ts'), only)) {
      return false;
    }
    const source = join(cwd, folder, SOURCE_FOLDER);
    const hasConfig = await ctx.use(candidateExists(join(cwd, folder, 'tsconfig.json'), fs));
    if (!hasConfig || !(await ctx.use(candidateExists(source, fs)))) return false;
    return (await ctx.use(folderNames(source, fs))) !== undefined;
  });

const moduleNames = (name: string): readonly string[] =>
  MODULE_ENDINGS.map((ending) => `${name}${ending}`);

const entriesFor = (
  source: string,
  wanted: readonly string[],
  { cwd, fs }: Progress,
): Op<readonly string[]> =>
  op('entriesFor')(async (ctx): Promise<readonly string[]> => {
    const names = await ctx.use(namesIn(join(cwd, source), fs));
    return wanted
      .flatMap((entry) => names.filter((name) => name.toLowerCase() === entry))
      .map((name) => posix.join(source, name));
  });

const shapeOf = (text: string): string => text.replaceAll(/[\s"';,()]/gu, '');

const holdsOwnText = ({ path, ownTexts }: ModulePlace, { cwd, fs }: Progress): Op<boolean> =>
  op('holdsOwnText')(async (ctx): Promise<boolean> => {
    const read = await ctx.use(
      settle(op('readModuleText')(async () => fs.readText(join(cwd, path)))),
    );
    if (read.kind === 'aborted') return panic(read.reason);
    const held: unknown = read.kind === 'ok' ? read.value : undefined;
    return isString(held) && ownTexts.some((text) => shapeOf(text) === shapeOf(held));
  });

const fillModule = (place: ModulePlace, progress: Progress): Op<ModuleFill> =>
  op('fillModule')(async (ctx): Promise<ModuleFill> => {
    const { cwd, creator, written, lines } = progress;
    const { path, wanted, text } = place;
    const source = posix.dirname(path);
    const [found] = await ctx.use(entriesFor(source, wanted, progress));
    const isMade =
      found === undefined && (await ctx.use(createFile(join(cwd, path), text, creator)));
    if (!isMade) {
      const kept = found ?? path;
      lines.push(`init: kept ${kept}`);
      const own = kept === path && (await ctx.use(holdsOwnText(place, progress)));
      return { own, beside: false };
    }
    written.push(path);
    lines.push(`init: wrote ${path}`);
    const now = await ctx.use(entriesFor(source, wanted, progress));
    const other = now.find((entry) => entry !== path);
    if (other === undefined) return { own: true, beside: false };
    lines.push(`init: ${other} appeared while ${path} was written: keep only one of them`);
    return { own: true, beside: true };
  });

const isEmptyFolder = (at: string, fs: Fs): Op<boolean> =>
  op('isEmptyFolder')(async (ctx): Promise<boolean> => {
    const names = await ctx.use(folderNames(at, fs));
    return names?.length === 0;
  });

const fillOps = (source: string, progress: Progress): Op<void> =>
  op('fillOps')(async (ctx): Promise<void> => {
    const { cwd, fs, creator, written, lines } = progress;
    const [found] = await ctx.use(entriesFor(source, ['ops'], progress));
    const folder = found ?? posix.join(source, 'ops');
    const at = join(cwd, folder);
    const isOpen =
      found === undefined ? await creator.createDir(at) : await ctx.use(isEmptyFolder(at, fs));
    const marker = posix.join(folder, FOLDER_MARKER);
    const isMade = isOpen && (await ctx.use(createFile(join(cwd, marker), '', creator)));
    if (isMade) written.push(marker);
    lines.push(`init: ${isMade ? 'wrote' : 'kept'} ${folder}`);
  });

const fillApp = (source: string, importStyle: ImportStyle, progress: Progress): Op<void> =>
  op('fillApp')(async (ctx): Promise<void> => {
    const config = {
      path: posix.join(source, 'config.ts'),
      wanted: moduleNames('config'),
      text: configText(),
      ownTexts: [configText()],
    };
    const configFill = await ctx.use(fillModule(config, progress));
    const importsConfig = configFill.own && !configFill.beside;
    const deps = {
      path: posix.join(source, 'deps.ts'),
      wanted: moduleNames('deps'),
      text: depsText(importStyle, !importsConfig),
      ownTexts: [depsText(importStyle, true), depsText(importStyle, false)],
    };
    const depsFill = await ctx.use(fillModule(deps, progress));
    if (depsFill.own) progress.ownDeps.push(deps.path);
    await ctx.use(fillOps(source, progress));
  });

const fillApps = (options: AppLayoutOptions, progress: Progress): Op<void> =>
  op('fillApps')(async (ctx): Promise<void> => {
    const { fs, lines } = progress;
    for (const folder of await ctx.use(foldersOf(options, fs))) {
      if (!(await ctx.use(isApp(folder, options, fs)))) continue;
      const source = posix.join(folder, SOURCE_FOLDER);
      await ctx.use(fillApp(source, options.importStyle, progress));
    }
    if (lines.length === 0) lines.push(NO_APP_LINE);
  });

export const generateAppLayout = (options: AppLayoutOptions, ports: Ports): Op<AppLayoutResult> =>
  op('generateAppLayout')(async (ctx): Promise<AppLayoutResult> => {
    const { cwd, layout, importStyle, only } = options;
    const given = { cwd, layout, importStyle, ...(only === undefined ? {} : { only }) };
    const { fs } = ports;
    const creator = creatorOf(fs);
    if (creator === undefined) return { written: [], lines: [NO_CREATE_LINE] };
    const written: string[] = [];
    const ownDeps: string[] = [];
    const lines: string[] = [];
    const progress: Progress = { cwd, fs, creator, written, ownDeps, lines };
    const outcome = await ctx.use(settle(fillApps(given, progress)));
    if (outcome.kind === 'ok') return { written, ownDeps, lines };
    if (written.length > 0) lines.push(STOPPED_LINE);
    return { written, ownDeps, lines, stopped: { cause: causeOf(outcome) } };
  });
