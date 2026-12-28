import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  linesOf,
  sameText,
  SetupError,
  step,
  valueOf,
  writeIfChanged,
} from '@better-effect/zf-harness-contract/otel';
import {
  makeFolder,
  readText,
  removePath,
  rotateLog,
  tempFolder,
  writeText,
} from './airlocks/setup-system.ts';
import { portProblem } from './loopback-ports.ts';
import { binaryCurrent, installBinary } from './pinned-binary.ts';
import type { PinnedBinary } from './pinned-binary.ts';
import { EXIT_FAILED, PRIVATE_FOLDER } from './setup-context.ts';
import type { Setup } from './setup-context.ts';
import { COLLECTOR_LOG_LIMIT_BYTES, launchdPlist, systemdUnit } from './setup-texts.ts';
import { restartService, serviceFile, serviceRunning } from './user-service.ts';
import type { UserService } from './user-service.ts';

const SERVICE_SETTLE_MS = 2000;
const LOG_TAIL = 5;

export interface Daemon {
  readonly name: string;
  readonly about: string;
  readonly pin: PinnedBinary;
  readonly conf: string;
  readonly config: string;
  readonly log: string;
  readonly service: UserService;
  readonly ports: readonly number[];
}

function serviceText(setup: Setup, { about, pin, conf, log, service }: Daemon): string {
  const text = { about, label: service.label, bin: pin.bin, conf, log };
  return setup.platform.os === 'darwin' ? launchdPlist(text) : systemdUnit(text);
}

function validateConfig(setup: Setup, { name, pin, config }: Daemon): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-validate-config')(async (ctx) => {
    const folder = await ctx.use(step(tempFolder('setup-otel-config.')));
    const candidate = path.join(folder, 'config.yaml');
    await ctx.use(step(writeText(candidate, `${config}\n`)));
    const ran = setup.command(pin.bin, ['validate', '--config', candidate]);
    await ctx.use(step(removePath(folder)));
    if (ran.status === 0) return;
    const tail = linesOf(`${ran.stdout}${ran.stderr}`).slice(-LOG_TAIL).join('\n');
    const message = `the ${name} refused the new config; the old config stays:\n${tail}`;
    return ctx.fail(new SetupError({ message, code: EXIT_FAILED }));
  });
}

export function installDaemon(setup: Setup, daemon: Daemon): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-install-daemon')(async (ctx) => {
    const { report } = setup;
    const { name, conf, config, log, service } = daemon;
    await ctx.use(step(makeFolder(setup.paths.base, PRIVATE_FOLDER)));
    await ctx.use(installBinary(setup, daemon.pin));
    const confNow = valueOf(readText(conf));
    const confChanged = confNow === undefined || !sameText(confNow, config);
    if (confChanged) await ctx.use(validateConfig(setup, daemon));
    await ctx.use(writeIfChanged(setup, conf, config, `${name} config`));
    const text = serviceText(setup, daemon);
    const file = serviceFile(setup, service);
    const textNow = valueOf(readText(file));
    const textChanged = textNow === undefined || !sameText(textNow, text);
    await ctx.use(writeIfChanged(setup, file, text, 'user service'));
    if (!confChanged && !textChanged && (await ctx.use(serviceRunning(setup, service)))) return;
    if (await ctx.use(step(rotateLog(log, COLLECTOR_LOG_LIMIT_BYTES))))
      report.change(`moved a ${path.basename(log)} over 10 MB to ${log}.1`);
    await ctx.use(restartService(setup, service));
    report.change(`started the ${name} (${service.label})`);
    await ctx.sleep(SERVICE_SETTLE_MS);
  });
}

export function checkDaemon(
  setup: Setup,
  { name, pin, conf, config, log, service, ports }: Daemon,
  wrong: (what: string) => void,
): Op<void> {
  return op('setup-otel-check-daemon')(async (ctx) => {
    const { report } = setup;
    const binary = `${name} binary ${pin.version}`;
    if (await ctx.use(binaryCurrent(setup, pin))) report.pass(binary);
    else wrong(`${binary} (${pin.bin})`);
    const confNow = valueOf(readText(conf));
    if (confNow !== undefined && sameText(confNow, config)) report.pass(`${name} config`);
    else wrong(`${name} config (${conf})`);
    if (await ctx.use(serviceRunning(setup, service))) report.pass(`${name} service is running`);
    else wrong(`${name} service is not running (see ${log})`);
    for (const port of ports) {
      const problem = await ctx.use(portProblem(setup, port));
      if (problem === undefined) report.pass(`port ${String(port)} on loopback only`);
      else wrong(problem);
    }
  });
}
