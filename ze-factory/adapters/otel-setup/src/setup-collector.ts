import path from 'node:path';
import { op, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  copyFile,
  executableState,
  fileState,
  makeFolder,
  readTail,
  readText,
  removePath,
  rotateLog,
  sha256Of,
  spawnCommand,
  tempFolder,
  writeText,
} from './airlocks/setup-system.ts';
import {
  fileIs,
  holds,
  linesOf,
  sameText,
  SetupError,
  step,
  valueOf,
  writeIfChanged,
} from '@better-effect/zf-harness-contract/otel';
import {
  COLLECTOR_LOG_LIMIT_BYTES,
  collectorConfig,
  HTTP,
  LABEL,
  launchdPlist,
  OTELCOL_SHA256,
  OTELCOL_VERSION,
  RELEASES,
  selfTestBody,
  SYSTEMD_UNIT,
  systemdUnit,
} from './setup-texts.ts';
import { EXIT_FAILED, PRIVATE_FOLDER } from './setup-context.ts';
import type { Paths, Report, Setup } from './setup-context.ts';
import { NOT_FOUND_STATUS, ranOf } from './setup-probes.ts';

const BINARY_MODE = 0o755;
const SERVICE_SETTLE_MS = 2000;
const UNLOAD_POLL_MS = 500;
const UNLOAD_POLLS = 20;
const BOOTSTRAP_TRIES = 5;
const BOOTSTRAP_PAUSE_MS = 1000;
const SELF_TEST_POLLS = 10;
const SELF_TEST_PAUSE_MS = 1000;
const NANOS_PER_MILLI = 1_000_000n;
const LOG_TAIL = 5;
const OTEL_PORTS: readonly number[] = Object.freeze([4317, 4318]);

const LOOPBACK: Readonly<RegExp> = Object.freeze(/^(127\.0\.0\.1|\[::1\]|::1):/);
const SERVICE_NAME = '"service\\.name","value":\\{"stringValue":"([^"]*)"';
const SEEN_TAIL_BYTES = 4_194_304;
const SIGNAL_FILES: readonly { readonly signal: string; readonly file: string }[] = Object.freeze([
  Object.freeze({ signal: 'logs', file: 'logs.jsonl' }),
  Object.freeze({ signal: 'metrics', file: 'metrics.jsonl' }),
]);
const WHITESPACE: Readonly<RegExp> = Object.freeze(/\s+/);

function serviceText(setup: Setup): string {
  const { bin, conf, base } = setup.paths;
  return setup.platform.os === 'darwin'
    ? launchdPlist(bin, conf, base)
    : systemdUnit(bin, conf, base);
}

function servicePath(setup: Setup): string {
  return setup.platform.os === 'darwin' ? setup.paths.plist : setup.paths.unit;
}

function launchdTarget(setup: Setup): string {
  return `gui/${String(setup.platform.uid)}/${LABEL}`;
}

function serviceRunning(setup: Setup): Op<boolean> {
  return op('setup-otel-service-running')(async ({ signal }) => {
    await yieldNow();
    if (signal.aborted) return false;
    if (setup.platform.os === 'darwin')
      return ranOf(spawnCommand('launchctl', ['print', launchdTarget(setup)])).stdout.includes(
        'state = running',
      );
    return (
      ranOf(spawnCommand('systemctl', ['--user', 'is-active', '--quiet', SYSTEMD_UNIT])).status ===
      0
    );
  });
}

function commandFailure(command: string, stderr: string): SetupError {
  return new SetupError({
    message: `${command} failed: ${stderr.trim()}`,
    code: EXIT_FAILED,
  });
}

function restartService(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-restart-service')(async (ctx) => {
    if (setup.platform.os === 'linux') {
      for (const args of [
        ['--user', 'daemon-reload'],
        ['--user', 'enable', '--now', SYSTEMD_UNIT],
        ['--user', 'restart', SYSTEMD_UNIT],
      ]) {
        const ran = ranOf(spawnCommand('systemctl', args));
        if (ran.status !== 0)
          return ctx.fail(commandFailure(`systemctl ${args.join(' ')}`, ran.stderr));
      }
      return;
    }
    const target = launchdTarget(setup);
    const domain = `gui/${String(setup.platform.uid)}`;
    if (ranOf(spawnCommand('launchctl', ['print', target])).status === 0) {
      ranOf(spawnCommand('launchctl', ['bootout', target]));
      for (let poll = 0; poll < UNLOAD_POLLS; poll += 1) {
        if (ranOf(spawnCommand('launchctl', ['print', target])).status !== 0) break;
        await ctx.sleep(UNLOAD_POLL_MS);
      }
    }
    let last = '';
    for (let tried = 0; tried < BOOTSTRAP_TRIES; tried += 1) {
      const ran = ranOf(spawnCommand('launchctl', ['bootstrap', domain, setup.paths.plist]));
      if (ran.status === 0) return;
      last = ran.stderr;
      await ctx.sleep(BOOTSTRAP_PAUSE_MS);
    }
    return ctx.fail(commandFailure('launchctl bootstrap', last));
  });
}

function removeService(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-remove-service')(async (ctx) => {
    const file = servicePath(setup);
    if (setup.platform.os === 'darwin')
      ranOf(spawnCommand('launchctl', ['bootout', launchdTarget(setup)]));
    else ranOf(spawnCommand('systemctl', ['--user', 'disable', '--now', SYSTEMD_UNIT]));
    if (!fileIs(fileState(file), 'file')) return;
    await ctx.use(step(removePath(file)));
    if (setup.platform.os === 'linux')
      ranOf(spawnCommand('systemctl', ['--user', 'daemon-reload']));
    setup.report.change(`removed the service (${file})`);
  });
}

function addressesOf(output: string, column: number, header: number): readonly string[] {
  const found = linesOf(output)
    .slice(header)
    .map((line) => line.trim().split(WHITESPACE)[column] ?? '');
  return [...new Set(found.filter((address) => address !== ''))].toSorted();
}

function listeners(port: number): Op<readonly string[]> {
  return op('setup-otel-listeners')(async ({ signal }) => {
    await yieldNow();
    if (signal.aborted) return [];
    const lsof = ranOf(spawnCommand('lsof', ['-nP', `-iTCP:${String(port)}`, '-sTCP:LISTEN']));
    if (lsof.status !== NOT_FOUND_STATUS) return addressesOf(lsof.stdout, 8, 1);
    return addressesOf(
      ranOf(spawnCommand('ss', ['-Hltn', `sport = :${String(port)}`])).stdout,
      3,
      0,
    );
  });
}

function binaryCurrent(paths: Paths): Op<boolean> {
  return op('setup-otel-binary-current')(async ({ signal }) => {
    await yieldNow();
    if (signal.aborted || !holds(executableState(paths.bin))) return false;
    return ranOf(spawnCommand(paths.bin, ['--version'])).stdout.includes(OTELCOL_VERSION);
  });
}

function installBinary(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-install-binary')(async (ctx) => {
    if (await ctx.use(binaryCurrent(setup.paths))) return;
    const { os, cpu } = setup.platform;
    const folder = await ctx.use(step(tempFolder('setup-otel-dl.')));
    const asset = `otelcol-contrib_${OTELCOL_VERSION}_${os}_${cpu}.tar.gz`;
    const archive = path.join(folder, asset);
    setup.report.say(`downloading ${asset}`);
    const fetched = ranOf(
      spawnCommand('curl', ['-fsSL', '-o', archive, `${RELEASES}/v${OTELCOL_VERSION}/${asset}`]),
    );
    if (fetched.status !== 0)
      return ctx.fail(commandFailure(`download of ${asset}`, fetched.stderr));
    const want = OTELCOL_SHA256[`${os}_${cpu}`];
    const got = await ctx.use(step(sha256Of(archive)));
    if (want !== got) {
      await ctx.use(step(removePath(folder)));
      return ctx.fail(
        new SetupError({
          message: `checksum mismatch for ${asset} (want ${want ?? 'none'}, got ${got})`,
          code: EXIT_FAILED,
        }),
      );
    }
    const unpacked = ranOf(spawnCommand('tar', ['-xzf', archive, '-C', folder, 'otelcol-contrib']));
    if (unpacked.status !== 0) return ctx.fail(commandFailure('tar', unpacked.stderr));
    await ctx.use(
      step(copyFile(path.join(folder, 'otelcol-contrib'), setup.paths.bin, BINARY_MODE)),
    );
    if (os === 'darwin')
      ranOf(spawnCommand('xattr', ['-d', 'com.apple.quarantine', setup.paths.bin]));
    await ctx.use(step(removePath(folder)));
    setup.report.change(`installed otelcol-contrib ${OTELCOL_VERSION} (${setup.paths.bin})`);
  });
}

function validateConfig(setup: Setup, config: string): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-validate-config')(async (ctx) => {
    const folder = await ctx.use(step(tempFolder('setup-otel-config.')));
    const candidate = path.join(folder, 'config.yaml');
    await ctx.use(step(writeText(candidate, `${config}\n`)));
    const ran = ranOf(spawnCommand(setup.paths.bin, ['validate', '--config', candidate]));
    await ctx.use(step(removePath(folder)));
    if (ran.status === 0) return;
    const tail = linesOf(`${ran.stdout}${ran.stderr}`).slice(-LOG_TAIL).join('\n');
    return ctx.fail(
      new SetupError({
        message: `the collector refused the new config; the old config stays:\n${tail}`,
        code: EXIT_FAILED,
      }),
    );
  });
}

function selfTest(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-self-test')(async (ctx) => {
    const { base } = setup.paths;
    const id = `setup-otel-selftest-${String(Math.floor(setup.now / 1000))}-${String(ctx.random()).slice(2, 8)}`;
    const nanos = String(BigInt(setup.now) * NANOS_PER_MILLI);
    const body = selfTestBody(id, nanos);
    const sent = ranOf(
      spawnCommand('curl', [
        '-fsS',
        '-o',
        '/dev/null',
        '-H',
        'Content-Type: application/json',
        '--data',
        body,
        `http://${HTTP}/v1/logs`,
      ]),
    );
    if (sent.status !== 0) {
      setup.report.fail(`self-test: the collector did not accept an OTLP log on ${HTTP}`);
      return;
    }
    const logs = path.join(base, 'logs.jsonl');
    for (let poll = 0; poll < SELF_TEST_POLLS; poll += 1) {
      if ((valueOf(readText(logs)) ?? '').includes(id)) {
        setup.report.pass(`self-test: a log record went in on ${HTTP} and came out in ${logs}`);
        return;
      }
      await ctx.sleep(SELF_TEST_PAUSE_MS);
    }
    setup.report.fail(
      `self-test: the record did not reach ${logs} within 10 s (see ${base}/collector.log)`,
    );
  });
}

function namesIn(text: string): ReadonlySet<string> {
  return new Set(
    [...text.matchAll(new RegExp(SERVICE_NAME, 'g'))]
      .map((match) => match[1] ?? '')
      .filter((name) => name !== ''),
  );
}

export function servicesSeen(base: string): Op<string> {
  return op('setup-otel-services-seen')(async () => {
    await yieldNow();
    const signals = new Map<string, readonly string[]>();
    for (const { signal, file } of SIGNAL_FILES) {
      const text = valueOf(readTail(path.join(base, file), SEEN_TAIL_BYTES)) ?? '';
      for (const name of namesIn(text)) signals.set(name, [...(signals.get(name) ?? []), signal]);
    }
    return [...signals.entries()]
      .toSorted(([left], [right]) => left.localeCompare(right))
      .map(([name, seenIn]) => `${name} (${seenIn.join(', ')})`)
      .join('; ');
  });
}

export function checkCollector(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-check-collector')(async (ctx) => {
    const { paths, report } = setup;
    if (await ctx.use(binaryCurrent(paths))) report.pass(`collector binary ${OTELCOL_VERSION}`);
    else report.fail(`collector binary ${OTELCOL_VERSION} (${paths.bin})`);
    const conf = valueOf(readText(paths.conf));
    if (conf !== undefined && sameText(conf, collectorConfig(paths.base, paths.minSpanNanos)))
      report.pass('collector config');
    else report.fail(`collector config (${paths.conf})`);
    if (await ctx.use(serviceRunning(setup))) report.pass('collector service is running');
    else report.fail(`collector service is not running (see ${paths.base}/collector.log)`);
    for (const port of OTEL_PORTS) await ctx.use(checkPort(report, port));
    await ctx.use(selfTest(setup));
    const logs = path.join(paths.base, 'logs.jsonl');
    if (fileIs(fileState(logs), 'file')) report.pass(`file ${logs}`);
    else report.fail(`file ${logs} is missing`);
  });
}

function checkPort(report: Report, port: number): Op<void> {
  return op('setup-otel-check-port')(async (ctx) => {
    const all = await ctx.use(listeners(port));
    if (all.length === 0) report.fail(`port ${String(port)}: nothing listens`);
    else if (all.some((address) => !LOOPBACK.test(address)))
      report.fail(`port ${String(port)} listens beyond loopback: ${all.join(' ')}`);
    else report.pass(`port ${String(port)} on loopback only`);
  });
}

export function installCollector(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-install-collector')(async (ctx) => {
    const { paths, report } = setup;
    await ctx.use(step(makeFolder(paths.base, PRIVATE_FOLDER)));
    await ctx.use(installBinary(setup));
    const config = collectorConfig(paths.base, paths.minSpanNanos);
    const conf = valueOf(readText(paths.conf));
    const confChanged = conf === undefined || !sameText(conf, config);
    if (confChanged) await ctx.use(validateConfig(setup, config));
    await ctx.use(writeIfChanged(setup, paths.conf, config, 'collector config'));
    const service = serviceText(setup);
    const serviceNow = valueOf(readText(servicePath(setup)));
    const serviceChanged = serviceNow === undefined || !sameText(serviceNow, service);
    await ctx.use(writeIfChanged(setup, servicePath(setup), service, 'user service'));
    if (!confChanged && !serviceChanged && (await ctx.use(serviceRunning(setup)))) return;
    const log = path.join(paths.base, 'collector.log');
    if (await ctx.use(step(rotateLog(log, COLLECTOR_LOG_LIMIT_BYTES))))
      report.change(`moved a collector.log over 10 MB to ${log}.1`);
    await ctx.use(restartService(setup));
    report.change(`started the collector (${LABEL})`);
    await ctx.sleep(SERVICE_SETTLE_MS);
  });
}

export function removeCollector(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-remove-collector')(async (ctx) => {
    const { paths, report } = setup;
    await ctx.use(removeService(setup));
    if (fileIs(fileState(paths.binDir), 'folder')) {
      await ctx.use(step(removePath(paths.binDir)));
      report.change(`removed the binary (${paths.binDir})`);
    }
    if (!fileIs(fileState(paths.conf), 'file')) return;
    await ctx.use(step(removePath(paths.conf)));
    report.change('removed the collector config');
  });
}
