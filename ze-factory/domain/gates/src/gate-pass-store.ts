import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { decodePasses, encodePasses, withPass } from './gate-pass.ts';
import type { GatePass } from './gate-pass.ts';

export interface GatePassStore {
  readonly read: () => Op<readonly GatePass[]>;
  readonly save: (pass: GatePass, now: number) => Op<void>;
}
export interface PassFiles {
  readonly readText: (path: string) => Op<string | undefined, StateError>;
  readonly writeText: (path: string, text: string) => Op<void, StateError>;
  readonly rename: (from: string, to: string) => Op<void, StateError>;
  readonly remove: (path: string) => Op<void, StateError>;
}

export function gatePassStore(files: PassFiles, file: string): GatePassStore {
  let writes = 0;
  const read = (): Op<readonly GatePass[]> =>
    op('gate-pass-read')(async (ctx) => {
      const text = await ctx.use(attempt(files.readText(file)));
      return text.kind === 'ok' ? decodePasses(text.value) : [];
    });
  const save = (pass: GatePass, now: number): Op<void> =>
    op('gate-pass-save')(async (ctx) => {
      const current = await ctx.use(read());
      writes += 1;
      const temp = `${file}.${String(writes)}.tmp`;
      const written = await ctx.use(
        attempt(files.writeText(temp, encodePasses(withPass(current, pass, now)))),
      );
      if (written.kind !== 'ok') return;
      const renamed = await ctx.use(attempt(files.rename(temp, file)));
      if (renamed.kind !== 'ok') await ctx.use(attempt(files.remove(temp)));
    });
  return { read, save };
}
