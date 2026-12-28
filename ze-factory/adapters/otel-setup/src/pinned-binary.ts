import path from 'node:path';
import { asResult, op, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { holds, SetupError, step } from '@better-effect/zf-harness-contract/otel';
import {
  copyFile,
  executableState,
  removePath,
  sha256Of,
  tempFolder,
} from './airlocks/setup-system.ts';
import { commandFailure, EXIT_FAILED } from './setup-context.ts';
import type { Setup } from './setup-context.ts';

const BINARY_MODE = 0o755;

export interface PinnedBinary {
  readonly name: string;
  readonly version: string;
  readonly versionArgs: readonly string[];
  readonly bin: string;
  readonly asset: string;
  readonly url: string;
  readonly sha256: string | undefined;
  readonly member: string;
}

export function binaryCurrent(setup: Setup, pin: PinnedBinary): Op<boolean> {
  return op('setup-otel-binary-current')(async ({ signal }) => {
    await yieldNow();
    if (signal.aborted || !holds(executableState(pin.bin))) return false;
    return setup.command(pin.bin, pin.versionArgs).stdout.includes(pin.version);
  });
}

function unpackInto(setup: Setup, pin: PinnedBinary, folder: string): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-unpack-binary')(async (ctx) => {
    const archive = path.join(folder, pin.asset);
    const fetched = setup.command('curl', ['-fsSL', '-o', archive, pin.url]);
    if (fetched.status !== 0)
      return ctx.fail(commandFailure(`download of ${pin.asset}`, fetched.stderr));
    const got = await ctx.use(step(sha256Of(archive)));
    if (pin.sha256 !== got) {
      const message = `checksum mismatch for ${pin.asset} (want ${pin.sha256 ?? 'none'}, got ${got})`;
      return ctx.fail(new SetupError({ message, code: EXIT_FAILED }));
    }
    const unpacked = setup.command('tar', ['-xzf', archive, '-C', folder, pin.member]);
    if (unpacked.status !== 0) return ctx.fail(commandFailure('tar', unpacked.stderr));
    await ctx.use(step(copyFile(path.join(folder, pin.member), pin.bin, BINARY_MODE)));
    if (setup.platform.os === 'darwin')
      setup.command('xattr', ['-d', 'com.apple.quarantine', pin.bin]);
  });
}

export function installBinary(setup: Setup, pin: PinnedBinary): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-install-binary')(async (ctx) => {
    if (await ctx.use(binaryCurrent(setup, pin))) return;
    const folder = await ctx.use(step(tempFolder('setup-otel-dl.')));
    setup.report.say(`downloading ${pin.asset}`);
    const unpacked = await ctx.use(asResult(unpackInto(setup, pin, folder)));
    await ctx.use(step(removePath(folder)));
    if (unpacked.kind === 'failure') return ctx.fail(unpacked.error);
    setup.report.change(`installed ${pin.name} ${pin.version} (${pin.bin})`);
  });
}
