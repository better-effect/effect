import path from 'node:path';
import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isPositiveSafeInteger, isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { serialLock } from '@better-effect/zf-model';
import type { RunFiles } from '@better-effect/zf-state';
import { nextFollowUpIndex } from './order-write.ts';
import { INPUTS_FOLDER } from './inputs.ts';
import type { InputFile } from './inputs.ts';
import { requestFilesOf } from './request-kinds.ts';
import type { Gathered, InputRequest } from './request-kinds.ts';
import { namesOfRound } from './run-rules.ts';
import { logNameOf } from './test-report.ts';
import type { TreeStamp } from './tree-stamp.ts';

export const REQUESTS_DONE_FILE = 'requests-done.json';

export interface RoundItem {
  readonly request: InputRequest;
  readonly slot: { readonly ordinal: number };
}

export interface OpenRound {
  readonly round: number;
  readonly found: (item: RoundItem, stamp: TreeStamp | undefined) => Gathered | undefined;
  readonly keep: (item: RoundItem, stamp: TreeStamp | undefined, gathered: Gathered) => Op<void>;
  readonly close: () => Op<void>;
}

export interface RoundPlace {
  readonly runDir: string;
  readonly privateDir: string | undefined;
  readonly rounds: number;
}

interface Kept {
  readonly stamp: TreeStamp;
  readonly gathered: Gathered;
}

interface Stored {
  readonly round: number;
  readonly done: ReadonlyMap<string, Kept>;
}

function isInput(value: unknown): value is InputFile {
  return (
    isRecord(value) &&
    isString(value['name']) &&
    isString(value['path']) &&
    isString(value['what']) &&
    isString(value['text'])
  );
}

function isFailed(value: unknown): value is Gathered['failed'][number] {
  return isRecord(value) && isString(value['asked']) && isString(value['file']);
}

function gatheredOf(value: unknown): Gathered | undefined {
  if (!isRecord(value)) return undefined;
  const { files, failed } = value;
  if (!isArray(files) || !isArray(failed)) return undefined;
  return files.every(isInput) && failed.every(isFailed) ? { files, failed } : undefined;
}

function namesFor({ request, slot }: RoundItem, round: number): readonly string[] {
  const names = requestFilesOf(request, round, slot.ordinal);
  if (request.kind !== 'run-tests') return names;
  const own = namesOfRound(round, slot.ordinal);
  return [...names, ...request.specs.map((spec, at) => logNameOf(own, at + 1, spec))];
}

function ownFiles(gathered: Gathered, names: readonly string[]): boolean {
  return (
    gathered.files.every(
      ({ name, path: file }) => names.includes(name) && file === `${INPUTS_FOLDER}/${name}`,
    ) && gathered.failed.every(({ file }) => names.includes(file))
  );
}

function storedOf(
  text: string | undefined,
  open: { readonly next: number; readonly rounds: number },
): Stored | undefined {
  const parsed = parseJson(text ?? '');
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { round, followUp, done } = parsed.value;
  if (followUp !== open.next || round !== open.rounds) return undefined;
  if (!isPositiveSafeInteger(round) || !isArray(done)) return undefined;
  const entries = done.flatMap((entry): readonly (readonly [string, Kept])[] => {
    if (!isRecord(entry)) return [];
    const { request, head, tree } = entry;
    const gathered = gatheredOf(entry['gathered']);
    if (!isString(request) || !isString(head) || !isString(tree)) return [];
    return gathered === undefined ? [] : [[request, { stamp: { head, tree }, gathered }]];
  });
  return { round, done: new Map(entries) };
}

function sameStamp(kept: TreeStamp, now: TreeStamp | undefined): boolean {
  return kept.head === now?.head && kept.tree === now.tree;
}

function keyOf(item: RoundItem): string {
  return `${String(item.slot.ordinal)} ${JSON.stringify(item.request)}`;
}

export function plainRound(rounds: number): OpenRound {
  return {
    round: rounds + 1,
    found: () => undefined,
    keep: () => op('request-not-kept')(async () => Promise.resolve()),
    close: () => op('round-not-kept')(async () => Promise.resolve()),
  };
}

export function openRound(files: RunFiles, place: RoundPlace): Op<OpenRound> {
  return op('open-round')(async (ctx) => {
    const { runDir, privateDir, rounds } = place;
    if (privateDir === undefined) return plainRound(rounds);
    const file = path.join(privateDir, REQUESTS_DONE_FILE);
    const names = await ctx.use(
      recover(files.list(runDir), { StateError: (): readonly string[] => [] }),
    );
    const next = nextFollowUpIndex(names);
    const text = await ctx.use(
      recover(files.readText(file), { StateError: (): undefined => undefined }),
    );
    const stored = storedOf(text, { next, rounds });
    const round = stored?.round ?? rounds + 1;
    const done = new Map(stored?.done);
    const saves = serialLock();
    const save = (): Op<void> =>
      saves.run(
        op('round-save')(async (inner) => {
          await inner.use(
            recover(
              files.writeText(
                file,
                JSON.stringify({
                  round,
                  followUp: next,
                  done: [...done].map(([request, { stamp, gathered }]) => ({
                    request,
                    ...stamp,
                    gathered,
                  })),
                }),
              ),
              { StateError: (): undefined => undefined },
            ),
          );
        }),
      );
    if (stored === undefined) await ctx.use(save());
    return {
      round,
      found: (item, stamp) => {
        const kept = done.get(keyOf(item));
        if (kept === undefined || !sameStamp(kept.stamp, stamp)) return undefined;
        return ownFiles(kept.gathered, namesFor(item, round)) ? kept.gathered : undefined;
      },
      keep: (item, stamp, { files: list, failed }) => {
        if (stamp === undefined) return op('request-tree-unread')(async () => Promise.resolve());
        done.set(keyOf(item), { stamp, gathered: { files: list, failed } });
        return save();
      },
      close: () => recover(files.remove(file), { StateError: (): undefined => undefined }),
    };
  });
}
