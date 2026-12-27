import { op, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { fileIs, step } from '@better-effect/zf-harness-contract/otel';
import type { SetupError } from '@better-effect/zf-harness-contract/otel';
import { fileState, removePath } from './airlocks/setup-system.ts';
import { commandFailure } from './setup-context.ts';
import type { Setup } from './setup-context.ts';

const UNLOAD_POLL_MS = 500;
const UNLOAD_POLLS = 20;
const BOOTSTRAP_TRIES = 5;
const BOOTSTRAP_PAUSE_MS = 1000;

export interface UserService {
  readonly label: string;
  readonly unit: string;
  readonly plistFile: string;
  readonly unitFile: string;
}

export function serviceFile({ platform }: Setup, service: UserService): string {
  return platform.os === 'darwin' ? service.plistFile : service.unitFile;
}

function launchdTarget(setup: Setup, { label }: UserService): string {
  return `gui/${String(setup.platform.uid)}/${label}`;
}

export function serviceRunning(setup: Setup, service: UserService): Op<boolean> {
  return op('setup-otel-service-running')(async ({ signal }) => {
    await yieldNow();
    if (signal.aborted) return false;
    if (setup.platform.os === 'darwin')
      return setup
        .command('launchctl', ['print', launchdTarget(setup, service)])
        .stdout.includes('state = running');
    return (
      setup.command('systemctl', ['--user', 'is-active', '--quiet', service.unit]).status === 0
    );
  });
}

export function restartService(setup: Setup, service: UserService): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-restart-service')(async (ctx) => {
    if (setup.platform.os === 'linux') {
      for (const args of [
        ['--user', 'daemon-reload'],
        ['--user', 'enable', '--now', service.unit],
        ['--user', 'restart', service.unit],
      ]) {
        const ran = setup.command('systemctl', args);
        if (ran.status !== 0)
          return ctx.fail(commandFailure(`systemctl ${args.join(' ')}`, ran.stderr));
      }
      return;
    }
    const target = launchdTarget(setup, service);
    const domain = `gui/${String(setup.platform.uid)}`;
    if (setup.command('launchctl', ['print', target]).status === 0) {
      setup.command('launchctl', ['bootout', target]);
      for (let poll = 0; poll < UNLOAD_POLLS; poll += 1) {
        if (setup.command('launchctl', ['print', target]).status !== 0) break;
        await ctx.sleep(UNLOAD_POLL_MS);
      }
    }
    let last = '';
    for (let tried = 0; tried < BOOTSTRAP_TRIES; tried += 1) {
      const ran = setup.command('launchctl', ['bootstrap', domain, service.plistFile]);
      if (ran.status === 0) return;
      last = ran.stderr;
      await ctx.sleep(BOOTSTRAP_PAUSE_MS);
    }
    return ctx.fail(commandFailure('launchctl bootstrap', last));
  });
}

export function removeService(setup: Setup, service: UserService): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-remove-service')(async (ctx) => {
    const file = serviceFile(setup, service);
    if (setup.platform.os === 'darwin')
      setup.command('launchctl', ['bootout', launchdTarget(setup, service)]);
    else setup.command('systemctl', ['--user', 'disable', '--now', service.unit]);
    if (!fileIs(fileState(file), 'file')) return;
    await ctx.use(step(removePath(file)));
    if (setup.platform.os === 'linux') setup.command('systemctl', ['--user', 'daemon-reload']);
    setup.report.change(`removed the service (${file})`);
  });
}
