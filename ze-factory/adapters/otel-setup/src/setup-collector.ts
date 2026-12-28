import path from 'node:path';
import { op, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { fileIs, step, valueOf } from '@better-effect/zf-harness-contract/otel';
import type { SetupError } from '@better-effect/zf-harness-contract/otel';
import { fileState, readTail, readText, removePath } from './airlocks/setup-system.ts';
import { checkDaemon, installDaemon } from './daemon.ts';
import type { Daemon } from './daemon.ts';
import type { Setup } from './setup-context.ts';
import {
  collectorConfig,
  HTTP,
  LABEL,
  OTELCOL_SHA256,
  OTELCOL_VERSION,
  RELEASES,
  selfTestBody,
  SYSTEMD_UNIT,
} from './setup-texts.ts';
import { viewerInstalled } from './setup-viewer.ts';
import { removeService } from './user-service.ts';
import type { UserService } from './user-service.ts';

const SELF_TEST_POLLS = 10;
const SELF_TEST_PAUSE_MS = 1000;
const NANOS_PER_MILLI = 1_000_000n;
const OTEL_PORTS: readonly number[] = Object.freeze([4317, 4318]);

const SERVICE_NAME = '"service\\.name","value":\\{"stringValue":"([^"]*)"';
const SEEN_TAIL_BYTES = 4_194_304;
const SIGNAL_FILES: readonly { readonly signal: string; readonly file: string }[] = Object.freeze([
  Object.freeze({ signal: 'logs', file: 'logs.jsonl' }),
  Object.freeze({ signal: 'metrics', file: 'metrics.jsonl' }),
]);

function collectorService({ paths }: Setup): UserService {
  return { label: LABEL, unit: SYSTEMD_UNIT, plistFile: paths.plist, unitFile: paths.unit };
}

function collectorDaemon(setup: Setup, viewer: boolean): Daemon {
  const { paths, platform } = setup;
  const asset = `otelcol-contrib_${OTELCOL_VERSION}_${platform.os}_${platform.cpu}.tar.gz`;
  return {
    name: 'collector',
    about: 'better-effect local OpenTelemetry Collector (loopback only)',
    pin: {
      name: 'otelcol-contrib',
      version: OTELCOL_VERSION,
      versionArgs: ['--version'],
      bin: paths.bin,
      asset,
      url: `${RELEASES}/v${OTELCOL_VERSION}/${asset}`,
      sha256: OTELCOL_SHA256[`${platform.os}_${platform.cpu}`],
      member: 'otelcol-contrib',
    },
    conf: paths.conf,
    config: collectorConfig(paths.base, paths.minSpanNanos, viewer),
    log: path.join(paths.base, 'collector.log'),
    service: collectorService(setup),
    ports: OTEL_PORTS,
  };
}

function selfTest(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-self-test')(async (ctx) => {
    const { base } = setup.paths;
    const id = `setup-otel-selftest-${String(Math.floor(setup.now / 1000))}-${String(ctx.random()).slice(2, 8)}`;
    const nanos = String(BigInt(setup.now) * NANOS_PER_MILLI);
    const body = selfTestBody(id, nanos);
    const sent = setup.command('curl', [
      '-fsS',
      '-o',
      '/dev/null',
      '-H',
      'Content-Type: application/json',
      '--data',
      body,
      `http://${HTTP}/v1/logs`,
    ]);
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
    const viewer = await ctx.use(viewerInstalled(setup));
    await ctx.use(
      checkDaemon(setup, collectorDaemon(setup, viewer), (what) => {
        report.fail(what);
      }),
    );
    await ctx.use(selfTest(setup));
    const logs = path.join(paths.base, 'logs.jsonl');
    if (fileIs(fileState(logs), 'file')) report.pass(`file ${logs}`);
    else report.fail(`file ${logs} is missing`);
  });
}

export function installCollector(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-install-collector')(async (ctx) => {
    const viewer = await ctx.use(viewerInstalled(setup));
    await ctx.use(installDaemon(setup, collectorDaemon(setup, viewer)));
  });
}

export function removeCollector(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-remove-collector')(async (ctx) => {
    const { paths, report } = setup;
    await ctx.use(removeService(setup, collectorService(setup)));
    if (fileIs(fileState(paths.binDir), 'folder')) {
      await ctx.use(step(removePath(paths.binDir)));
      report.change(`removed the binary (${paths.binDir})`);
    }
    if (!fileIs(fileState(paths.conf), 'file')) return;
    await ctx.use(step(removePath(paths.conf)));
    report.change('removed the collector config');
  });
}
