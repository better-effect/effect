import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { RunFiles } from '@better-effect/zf-state';
import type { Marker } from '@better-effect/zf-process-rules';
import { lastLines } from './inputs.ts';
import type { InputFile } from './inputs.ts';
import { input } from './request-kinds.ts';

export const GATE_LOG_FOLDER = 'gate-logs';
export const GATE_LOG_INDEX = `${GATE_LOG_FOLDER}/index.md`;
export const GATE_LOG_LINES = 2000;
const HANDOFF: Readonly<RegExp> = Object.freeze(/\breason=handoff\b/u);
const RUN_FIELD: Readonly<RegExp> = Object.freeze(/\brun=(\S+)/u);
const RUN_ID: Readonly<RegExp> = Object.freeze(/^[\w@.-]+(?:\/[\w@.-]+)*$/u);
const GATE_LOG: Readonly<RegExp> = Object.freeze(/^gate-(\d+)-[\w.-]+\.log$/u);

const NO_GAP =
  'The gates passed before the push of the hand-off. This is no gap of the item: do not report it.\n';

export interface GateLogSite {
  readonly files: RunFiles;
  readonly runDir: string;
  readonly runId: string;
}

export function lastHandoffRun(markers: readonly Marker[]): string | undefined {
  return markers
    .filter((marker) => marker.key === 'released' && HANDOFF.test(marker.firstLine))
    .toReversed()
    .map((marker) => RUN_FIELD.exec(marker.firstLine)?.[1])
    .find((run): run is string => run !== undefined);
}

export function runFolderOf(site: GateLogSite, handoff: string): string | undefined {
  const suffix = `/${site.runId}`;
  if (!site.runDir.endsWith(suffix) || !RUN_ID.test(handoff) || handoff.includes('..')) {
    return undefined;
  }
  return `${site.runDir.slice(0, site.runDir.length - suffix.length)}/${handoff}`;
}

export function newestGateLogs(names: readonly string[]): readonly string[] {
  const rounds = names.flatMap((name) => {
    const round = GATE_LOG.exec(name)?.[1];
    return round === undefined ? [] : [{ name, round: Number(round) }];
  });
  const newest = Math.max(0, ...rounds.map((item) => item.round));
  return rounds
    .filter((item) => item.round === newest)
    .map((item) => item.name)
    .toSorted();
}

function none(why: string, note = ''): readonly InputFile[] {
  return [
    input(
      GATE_LOG_INDEX,
      'The gate logs of the last hand-off run of the item: none on this machine.',
      `none on this machine: ${why}\n${note}`,
    ),
  ];
}

function readNames(files: RunFiles, folder: string): Op<readonly string[] | undefined> {
  return recover(files.list(`${folder}/logs`), { StateError: (): undefined => undefined });
}

function readLog(files: RunFiles, path: string): Op<string | undefined> {
  return recover(files.readText(path), { StateError: (): undefined => undefined });
}

export interface HandoffFolder {
  readonly folder: string | undefined;
  readonly why: string;
}

export function handoffFolder(site: GateLogSite, run: string): Op<HandoffFolder> {
  return op('handoff-folder')(async (ctx) => {
    const folder = runFolderOf(site, run);
    if (folder === undefined) {
      return { folder: undefined, why: `the run folder of ${run} cannot be named` };
    }
    const there = await ctx.use(
      recover(site.files.exists(folder), { StateError: (): boolean => false }),
    );
    return there
      ? { folder, why: '' }
      : { folder: undefined, why: `the run folder of ${run} is not on this machine` };
  });
}

export function gateLogInputs(
  site: GateLogSite,
  markers: readonly Marker[],
): Op<readonly InputFile[]> {
  return op('gate-log-inputs')(async (ctx) => {
    const run = lastHandoffRun(markers);
    if (run === undefined) return none('no hand-off run of the item is on record');
    const found = await ctx.use(handoffFolder(site, run));
    if (found.folder === undefined) return none(found.why, NO_GAP);
    const folder = found.folder;
    const names = await ctx.use(readNames(site.files, folder));
    if (names === undefined) return none(`the run folder of ${run} is not on this machine`, NO_GAP);
    const newest = newestGateLogs(names);
    if (newest.length === 0) return none(`the run ${run} left no gate log`);
    const copies: InputFile[] = [];
    for (const name of newest) {
      const text = await ctx.use(readLog(site.files, `${folder}/logs/${name}`));
      if (text === undefined) continue;
      copies.push(
        input(
          `${GATE_LOG_FOLDER}/${name}`,
          `A gate log of the newest gate round of the last hand-off run ${run}. The last ${String(GATE_LOG_LINES)} lines.`,
          lastLines(text, GATE_LOG_LINES),
        ),
      );
    }
    if (copies.length === 0) return none(`the gate logs of ${run} cannot be read`);
    const list = copies.map((copy) => `- \`${copy.path}\``);
    return [
      input(
        GATE_LOG_INDEX,
        `The gate logs of the last hand-off run ${run}, copied from this machine.`,
        `Gate logs of the last hand-off run \`${run}\`, newest gate round:\n\n${list.join('\n')}\n`,
      ),
      ...copies,
    ];
  });
}
