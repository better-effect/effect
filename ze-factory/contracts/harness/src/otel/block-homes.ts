import { ok, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isString } from '@better-effect/kernel/guards';
import type { SetupError } from './errors.ts';
import { fileIs, readPrior, restoreText, writePrior } from './setup-files.ts';
import type { Prior } from './setup-merges.ts';
import type { Answer, OtelSetup, SetupSystem } from './target.ts';
import { rewriteRefusal } from './toml-guard.ts';
import type { OwnedKeys } from './toml-guard.ts';

export type SavedTexts = ReadonlyMap<string, string | undefined>;

export interface BlockRemoval {
  readonly name: string;
  readonly what: string;
  readonly section: string;
  readonly owned: OwnedKeys;
  readonly files: readonly string[];
  readonly hasBlock: (text: string) => boolean;
  readonly without: (text: string, file: string) => string;
}

function changePrior(setup: OtelSetup, change: (prior: Prior) => void): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-change-prior')(async (ctx) => {
    const prior = await ctx.use(readPrior(setup));
    const before = JSON.stringify(prior);
    change(prior);
    if (JSON.stringify(prior) !== before) await ctx.use(writePrior(setup, prior));
  });
}

export function rememberBlock(
  setup: OtelSetup,
  section: string,
  file: string,
  saved: string | undefined,
): Op<void, SetupError> {
  return changePrior(setup, (prior) => {
    const files = prior[section] ?? {};
    if (saved === undefined && Object.hasOwn(files, file)) return;
    files[file] = saved === undefined ? { had: false } : { had: true, value: saved };
    prior[section] = files;
  });
}

export function savedBlocks(setup: OtelSetup, section: string): Op<SavedTexts, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-saved-blocks')(async (ctx) => {
    const files = (await ctx.use(readPrior(setup)))[section] ?? {};
    return new Map(
      Object.entries(files).map(([file, before]) => [
        file,
        before.had && isString(before.value) ? before.value : undefined,
      ]),
    );
  });
}

export function readIfThere(system: SetupSystem, file: string): Answer<string | undefined> {
  return fileIs(system.fileState(file), 'missing') ? ok(undefined) : system.readText(file);
}

function removeBlock(
  setup: OtelSetup,
  removal: BlockRemoval,
  file: string,
): Op<boolean, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-remove-block')(async (ctx) => {
    const { name, what, section, owned, hasBlock, without } = removal;
    const read = readIfThere(setup.system, file);
    if (read.kind !== 'ok') {
      setup.report.fail(`${name} (${file} cannot be read)`);
      return false;
    }
    if (read.value !== undefined && hasBlock(read.value)) {
      const after = without(read.value, file);
      const refusal = rewriteRefusal(name, { file, before: read.value, after, owned });
      if (refusal !== undefined) {
        setup.report.fail(refusal);
        return false;
      }
      await ctx.use(restoreText(setup, file, after, what));
    }
    await ctx.use(
      changePrior(setup, (prior) => {
        const { [file]: gone, ...rest } = prior[section] ?? {};
        if (gone !== undefined) prior[section] = rest;
      }),
    );
    return true;
  });
}

export function removeBlocks(setup: OtelSetup, removal: BlockRemoval): Op<boolean, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-remove-blocks')(async (ctx) => {
    let clean = true;
    for (const file of new Set(removal.files)) {
      if (!(await ctx.use(removeBlock(setup, removal, file)))) clean = false;
    }
    return clean;
  });
}
