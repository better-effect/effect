import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isPositiveSafeInteger, isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { RunFiles } from '@better-effect/zf-state';
import { nextFollowUpIndex } from './order-write.ts';
import type { InputFile } from './inputs.ts';
import type { Gathered, InputRequest } from './request-kinds.ts';

export const REQUESTS_DONE_FILE = 'requests-done.json';

export interface RoundItem {
  readonly request: InputRequest;
  readonly slot: { readonly ordinal: number };
}

export interface OpenRound {
  readonly round: number;
  readonly found: (item: RoundItem) => Gathered | undefined;
  readonly keep: (item: RoundItem, gathered: Gathered) => Op<void>;
}

interface Stored {
  readonly round: number;
  readonly done: ReadonlyMap<string, Gathered>;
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

function storedOf(text: string | undefined, next: number): Stored | undefined {
  const parsed = parseJson(text ?? '');
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { round, followUp, done } = parsed.value;
  if (followUp !== next || !isPositiveSafeInteger(round) || !isArray(done)) return undefined;
  const entries = done.flatMap((entry): readonly (readonly [string, Gathered])[] => {
    if (!isRecord(entry) || !isString(entry['request'])) return [];
    const gathered = gatheredOf(entry['gathered']);
    return gathered === undefined ? [] : [[entry['request'], gathered]];
  });
  return { round, done: new Map(entries) };
}

function keyOf(item: RoundItem): string {
  return `${String(item.slot.ordinal)} ${JSON.stringify(item.request)}`;
}

export function plainRound(rounds: number): OpenRound {
  return {
    round: rounds + 1,
    found: () => undefined,
    keep: () => op('request-not-kept')(async () => Promise.resolve()),
  };
}

export function openRound(files: RunFiles, runDir: string, rounds: number): Op<OpenRound> {
  return op('open-round')(async (ctx) => {
    const file = `${runDir}/${REQUESTS_DONE_FILE}`;
    const names = await ctx.use(
      recover(files.list(runDir), { StateError: (): readonly string[] => [] }),
    );
    const next = nextFollowUpIndex(names);
    const text = await ctx.use(
      recover(files.readText(file), { StateError: (): undefined => undefined }),
    );
    const stored = storedOf(text, next);
    const round = stored?.round ?? rounds + 1;
    const done = new Map(stored?.done);
    const save = (): Op<void> =>
      recover(
        files.writeText(
          file,
          JSON.stringify({
            round,
            followUp: next,
            done: [...done].map(([request, gathered]) => ({ request, gathered })),
          }),
        ),
        { StateError: (): undefined => undefined },
      );
    if (stored === undefined) await ctx.use(save());
    return {
      round,
      found: (item) => done.get(keyOf(item)),
      keep: (item, { files: list, failed }) => {
        done.set(keyOf(item), { files: list, failed });
        return save();
      },
    };
  });
}
