import { existsSync } from 'node:fs';
import path from 'node:path';
import { causeOf, ok, op, panic, run } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { outcomeMessage } from '@better-effect/kernel/guards';
import type { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import { parseArgs, usageError } from './parse-args.ts';
import type { UsageError } from './parse-args.ts';
import { renderPackage } from './render-package.ts';
import { updateRootConfig, writePackage } from './write-package.ts';

export const EXIT_OK = 0;
export const EXIT_FAILED = 1;
export const EXIT_USAGE = 2;

type ScaffoldFailure = UsageError | ScriptIoError;

async function execute(
  args: readonly string[],
  cwd: string,
): Promise<Result<number, ScaffoldFailure>> {
  const parsed = parseArgs(args);
  if (parsed.kind !== 'ok') return parsed;
  const options = parsed.value;
  const { packagesFolder } = options.layout;
  const packageFolder = `${packagesFolder}/${options.name}`;
  if (existsSync(path.join(cwd, packageFolder))) {
    console.error(`${packageFolder} already exists`);
    return ok(EXIT_FAILED);
  }
  const unknownPeer = options.peers.find(
    (peer) => !existsSync(path.join(cwd, packagesFolder, peer, 'package.json')),
  );
  if (unknownPeer !== undefined) return usageError(`unknown peer ${unknownPeer}`);
  const files = renderPackage(options);
  if (options.dryRun) {
    for (const file of files) console.log(file.path);
    return ok(EXIT_OK);
  }
  writePackage(cwd, files);
  const updated = await updateRootConfig(cwd, packageFolder);
  if (updated.kind !== 'ok') return updated;
  console.log(`created ${packageFolder}`);
  console.log('run: pnpm install && pnpm nx sync');
  return ok(EXIT_OK);
}

const program = (args: readonly string[], cwd: string): Op<number, ScaffoldFailure> =>
  op<{ errors: ScaffoldFailure }>('new-package')(async (ctx) => {
    const result = await execute(args, cwd);
    if (result.kind === 'ok') return result.value;
    return result.kind === 'failure' ? ctx.fail(result.error) : panic(causeOf(result));
  });

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const outcome = await run(program(args, cwd));
  if (outcome.kind === 'ok') return outcome.value;
  console.error(outcomeMessage(outcome));
  return outcome.kind === 'failure' && outcome.error.name === 'UsageError'
    ? EXIT_USAGE
    : EXIT_FAILED;
}
