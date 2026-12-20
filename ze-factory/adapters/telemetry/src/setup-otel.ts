import path from 'node:path';
import { op, panic, yieldNow } from '@better-effect/kernel';
import type { Op, SyncResult } from '@better-effect/kernel';
import {
  copyFile,
  parseSettings,
  makeFolder,
  removePath,
  sha256Of,
  tempFolder,
  platformOf,
  writeText,
  executableState,
  fileState,
  readText,
  readTail,
  spawnCommand,
} from './airlocks/setup-system.ts';
import {
  fileIs,
  holds,
  NOT_FOUND_STATUS,
  opencodeCandidates,
  ranOf,
  valueOf,
} from './setup-probes.ts';
import { SetupError } from './errors.ts';
import {
  hasBlock,
  linesOf,
  otelOnly,
  otelTableCount,
  sameText,
  trimmed,
  withoutOtel,
} from './setup-codex.ts';
import {
  hasGrokBlock,
  hasTelemetryTable,
  ownTableHasOtel,
  withGrokBlock,
  withoutGrokBlock,
} from './setup-grok.ts';
import {
  envHas,
  envSet,
  envUnset,
  opencodeHas,
  opencodeSet,
  opencodeUnset,
  priorOf,
  t3Missing,
  t3Set,
  t3Unset,
} from './setup-merges.ts';
import type { Doc, Prior } from './setup-merges.ts';
import type { Platform } from './setup-probes.ts';
import {
  CLAUDE_ENV,
  CODEX_BLOCK,
  collectorConfig,
  DEFAULT_MIN_SPAN_NANOS,
  HTTP,
  LABEL,
  launchdPlist,
  OTELCOL_SHA256,
  OTELCOL_VERSION,
  RELEASES,
  selfTestBody,
  SETUP_USAGE,
  SYSTEMD_UNIT,
  systemdUnit,
  T3_WANT,
} from './setup-texts.ts';

export const EXIT_OK = 0;
export const EXIT_FAILED = 1;
export const EXIT_USAGE = 2;
export const PRIVATE_FILE = 0o600;
export const PRIVATE_FOLDER = 0o700;
export const BINARY_MODE = 0o755;
export const SERVICE_SETTLE_MS = 2000;
export const UNLOAD_POLL_MS = 500;
export const UNLOAD_POLLS = 20;
export const BOOTSTRAP_TRIES = 5;
export const BOOTSTRAP_PAUSE_MS = 1000;
export const SELF_TEST_POLLS = 10;
export const SELF_TEST_PAUSE_MS = 1000;
export const NANOS_PER_MILLI = 1_000_000n;
export const LOG_TAIL = 5;
export const OTEL_PORTS: readonly number[] = Object.freeze([4317, 4318]);

const LOOPBACK: Readonly<RegExp> = Object.freeze(/^(127\.0\.0\.1|\[::1\]|::1):/);
const SERVICE_NAME = '"service\\.name","value":\\{"stringValue":"([^"]*)"';
const SEEN_TAIL_BYTES = 4_194_304;
const SIGNAL_FILES: readonly { readonly signal: string; readonly file: string }[] = Object.freeze([
  Object.freeze({ signal: 'logs', file: 'logs.jsonl' }),
  Object.freeze({ signal: 'metrics', file: 'metrics.jsonl' }),
]);
const WHITESPACE: Readonly<RegExp> = Object.freeze(/\s+/);

export type Mode = 'install' | 'check' | 'uninstall' | 'help';
export type Env = Readonly<Record<string, string | undefined>>;
type DocChange = (doc: Doc, prior: Prior) => void;

export interface Paths {
  readonly home: string;
  readonly base: string;
  readonly binDir: string;
  readonly bin: string;
  readonly conf: string;
  readonly backups: string;
  readonly prior: string;
  readonly priorCodex: string;
  readonly claude: string;
  readonly codex: string;
  readonly grokDir: string;
  readonly grok: string;
  readonly opencodeDir: string;
  readonly t3: string;
  readonly plist: string;
  readonly unit: string;
  readonly minSpanNanos: string;
  readonly searchPath: string;
}

export class Report {
  changed = false;
  failed = false;
  readonly #print: (line: string) => void;

  constructor(print: (line: string) => void) {
    this.#print = print;
  }

  say(line: string): void {
    this.#print(line);
  }

  change(what: string): void {
    this.changed = true;
    this.say(`changed: ${what}`);
  }

  pass(what: string): void {
    this.say(`OK   ${what}`);
  }

  fail(what: string): void {
    this.failed = true;
    this.say(`FAIL ${what}`);
  }

  skip(what: string): void {
    this.say(`SKIP ${what}`);
  }
}

export interface Setup {
  readonly paths: Paths;
  readonly platform: Platform;
  readonly report: Report;
  readonly now: number;
}

export function modeOf(args: readonly string[]): Mode | undefined {
  const [first = ''] = args;
  if (first === '') return 'install';
  if (first === '--check') return 'check';
  if (first === '--uninstall') return 'uninstall';
  return first === '-h' || first === '--help' ? 'help' : undefined;
}

export function pathsOf(env: Env): Paths {
  const home = env['HOME'] ?? '';
  const base = env['BE_OTEL_HOME'] ?? path.join(home, '.better-effect', 'otel');
  const binDir = path.join(base, 'bin');
  return {
    home,
    base,
    binDir,
    bin: path.join(binDir, 'otelcol-contrib'),
    conf: path.join(base, 'config.yaml'),
    backups: path.join(base, 'backups'),
    prior: path.join(base, 'prior.json'),
    priorCodex: path.join(base, 'prior-codex-otel.toml'),
    claude: path.join(home, '.claude', 'settings.json'),
    codex: path.join(env['CODEX_HOME'] ?? path.join(home, '.codex'), 'config.toml'),
    grokDir: path.join(home, '.grok'),
    grok: path.join(home, '.grok', 'config.toml'),
    opencodeDir: path.join(home, '.config', 'opencode'),
    t3: env['T3_SETTINGS'] ?? path.join(home, '.t3', 'userdata', 'settings.json'),
    plist: path.join(home, 'Library', 'LaunchAgents', `${LABEL}.plist`),
    unit: path.join(home, '.config', 'systemd', 'user', SYSTEMD_UNIT),
    minSpanNanos: env['BE_OTEL_MIN_SPAN_NANOS'] ?? DEFAULT_MIN_SPAN_NANOS,
    searchPath: env['PATH'] ?? '',
  };
}

function step<A>(result: SyncResult<A, SetupError>): Op<A, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-step')(async (ctx) => {
    await ctx.sleep(0);
    if (result.kind === 'defect') return panic(result.defect);
    return result.kind === 'ok' ? result.value : ctx.fail(result.error);
  });
}

function stampOf(now: number): string {
  const at = new Date(now);
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${String(at.getFullYear())}${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`;
}

function backupName(setup: Setup, file: string): string {
  const prefix = `${setup.paths.home}/`;
  const relative = file.startsWith(prefix) ? file.slice(prefix.length) : file;
  return (relative.startsWith('.') ? relative.slice(1) : relative).replaceAll('/', '__');
}

function backupText(setup: Setup, file: string, text: string): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-backup')(async (ctx) => {
    const name = path.join(setup.paths.backups, backupName(setup, file));
    if (!fileIs(fileState(`${name}.orig`), 'file'))
      await ctx.use(step(writeText(`${name}.orig`, text)));
    await ctx.use(step(writeText(`${name}.${stampOf(setup.now)}`, text)));
  });
}

function writeIfChanged(
  setup: Setup,
  file: string,
  content: string,
  what: string,
): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-write')(async (ctx) => {
    const current = valueOf(readText(file));
    if (current !== undefined && sameText(current, content)) return;
    if (current !== undefined) await ctx.use(backupText(setup, file, current));
    await ctx.use(step(writeText(file, `${trimmed(content)}\n`)));
    setup.report.change(`${what} (${file})`);
  });
}

function readDoc(file: string): Op<Doc, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-read-doc')(async (ctx) =>
    ctx.use(step(parseSettings(file, valueOf(readText(file))))),
  );
}

function readPrior(setup: Setup): Op<Prior, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-read-prior')(async (ctx) => {
    const doc = await ctx.use(readDoc(setup.paths.prior));
    return priorOf(doc);
  });
}

function mergeFile(
  setup: Setup,
  file: string,
  change: DocChange,
  what: string,
): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-merge')(async (ctx) => {
    const text = valueOf(readText(file));
    const doc = await ctx.use(step(parseSettings(file, text)));
    const prior = await ctx.use(readPrior(setup));
    const docBefore = JSON.stringify(doc);
    const priorBefore = JSON.stringify(prior);
    change(doc, prior);
    if (JSON.stringify(prior) !== priorBefore)
      await ctx.use(
        step(
          writeText(setup.paths.prior, `${JSON.stringify(prior, undefined, 2)}\n`, PRIVATE_FILE),
        ),
      );
    if (JSON.stringify(doc) === docBefore) return;
    if (text !== undefined && text !== '') await ctx.use(backupText(setup, file, text));
    await ctx.use(step(writeText(file, `${JSON.stringify(doc, undefined, 2)}\n`)));
    setup.report.change(`${what} (${file})`);
  });
}

function hasTool(paths: Paths, name: string, folder: string): Op<boolean> {
  return op(`setup-otel-has-${name}`)(async ({ signal }) => {
    await yieldNow();
    return (
      !signal.aborted &&
      (paths.searchPath
        .split(path.delimiter)
        .some((entry) => entry !== '' && holds(executableState(path.join(entry, name)))) ||
        fileIs(fileState(folder), 'folder'))
    );
  });
}

function hasClaude(paths: Paths): Op<boolean> {
  return hasTool(paths, 'claude', path.join(paths.home, '.claude'));
}

function hasCodex(paths: Paths): Op<boolean> {
  return hasTool(paths, 'codex', path.dirname(paths.codex));
}

function hasGrok(paths: Paths): Op<boolean> {
  return hasTool(paths, 'grok', paths.grokDir);
}

function hasOpencode(paths: Paths): Op<boolean> {
  return hasTool(paths, 'opencode', paths.opencodeDir);
}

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

function servicesSeen(base: string): Op<string> {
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

function checkCollector(setup: Setup): Op<void, SetupError> {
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

function checkCodex(setup: Setup): Op<void> {
  return op('setup-otel-check-codex')(async (ctx) => {
    const { paths, report } = setup;
    if (!(await ctx.use(hasCodex(paths)))) {
      report.skip('Codex is not installed');
      return;
    }
    const text = valueOf(readText(paths.codex)) ?? '';
    const tables = otelTableCount(text);
    if (hasBlock(text) && tables === 1) report.pass(`Codex (${paths.codex}, one [otel] table)`);
    else
      report.fail(`Codex (${paths.codex}: our block missing or ${String(tables)} [otel] tables)`);
  });
}

function checkGrok(setup: Setup): Op<void> {
  return op('setup-otel-check-grok')(async (ctx) => {
    const { paths, report } = setup;
    if (!(await ctx.use(hasGrok(paths)))) {
      report.skip('Grok is not installed');
      return;
    }
    const text = valueOf(readText(paths.grok)) ?? '';
    if (hasGrokBlock(text)) report.pass(`Grok (${paths.grok}, otel block in the config)`);
    else if (ownTableHasOtel(text))
      report.pass(`Grok (${paths.grok}, otel keys in its own [telemetry] table)`);
    else if (hasTelemetryTable(text))
      report.fail(
        `Grok (${paths.grok} has its own [telemetry] table: set the otel_* keys by hand)`,
      );
    else report.fail(`Grok (${paths.grok}: our otel block is missing)`);
  });
}

function checkHarnesses(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-check-harnesses')(async (ctx) => {
    const { paths, report } = setup;
    if (await ctx.use(hasClaude(paths))) {
      const doc = await ctx.use(readDoc(paths.claude));
      if (envHas(doc, CLAUDE_ENV)) report.pass(`Claude Code (${paths.claude} env)`);
      else report.fail(`Claude Code (${paths.claude} env)`);
    } else report.skip('Claude Code is not installed');
    await ctx.use(checkCodex(setup));
    await ctx.use(checkGrok(setup));
    if (await ctx.use(hasOpencode(paths))) {
      const file =
        opencodeCandidates(paths.opencodeDir).find((entry) => fileIs(fileState(entry), 'file')) ??
        opencodeCandidates(paths.opencodeDir)[0] ??
        '';
      const doc = await ctx.use(readDoc(file));
      if (opencodeHas(doc)) report.pass(`OpenCode (${file})`);
      else report.fail(`OpenCode (${file})`);
    } else report.skip('OpenCode is not installed');
    if (!fileIs(fileState(paths.t3), 'file')) {
      report.skip('T3 Code settings not found');
      return;
    }
    const missing = t3Missing(await ctx.use(readDoc(paths.t3)), T3_WANT);
    if (missing.length === 0)
      report.pass('T3 Code (observability, grok and opencode environments)');
    else report.fail(`T3 Code: missing ${missing.join(', ')}`);
  });
}

function check(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-check')(async (ctx) => {
    setup.report.say('-- check');
    await ctx.use(checkCollector(setup));
    await ctx.use(checkHarnesses(setup));
    const seen = await ctx.use(servicesSeen(setup.paths.base));
    setup.report.say(`services seen: ${seen === '' ? 'none yet' : seen}`);
  });
}

function installCodex(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-install-codex')(async (ctx) => {
    const { paths } = setup;
    const current = valueOf(readText(paths.codex));
    if (current !== undefined && !fileIs(fileState(paths.priorCodex), 'file') && !hasBlock(current))
      await ctx.use(step(writeText(paths.priorCodex, otelOnly(current), PRIVATE_FILE)));
    const next = current === undefined ? CODEX_BLOCK : `${withoutOtel(current)}\n\n${CODEX_BLOCK}`;
    await ctx.use(writeIfChanged(setup, paths.codex, next, 'Codex [otel]'));
  });
}

function installGrok(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-install-grok')(async (ctx) => {
    const { paths, report } = setup;
    if (!(await ctx.use(hasGrok(paths)))) {
      report.skip('Grok is not installed');
      return;
    }
    const current = valueOf(readText(paths.grok)) ?? '';
    if (!hasGrokBlock(current) && ownTableHasOtel(current)) {
      report.pass(`Grok (${paths.grok}, otel keys in its own [telemetry] table)`);
      return;
    }
    const next = withGrokBlock(current);
    if (next === undefined) {
      report.fail(
        `Grok (${paths.grok} has its own [telemetry] table: set the otel_* keys by hand)`,
      );
      return;
    }
    await ctx.use(writeIfChanged(setup, paths.grok, next, 'Grok telemetry otel_* keys'));
  });
}

function installCollector(setup: Setup): Op<void, SetupError> {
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
    await ctx.use(restartService(setup));
    report.change(`started the collector (${LABEL})`);
    await ctx.sleep(SERVICE_SETTLE_MS);
  });
}

function setClaude(doc: Doc, prior: Prior): void {
  envSet(doc, prior, CLAUDE_ENV);
}

function setT3(doc: Doc, prior: Prior): void {
  t3Set(doc, prior, T3_WANT);
}

function unsetClaude(doc: Doc, prior: Prior): void {
  envUnset(doc, prior, CLAUDE_ENV);
}

function unsetT3(doc: Doc, prior: Prior): void {
  t3Unset(doc, prior, T3_WANT);
}

function installHarnesses(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-install-harnesses')(async (ctx) => {
    const { paths, report } = setup;
    if (await ctx.use(hasClaude(paths)))
      await ctx.use(mergeFile(setup, paths.claude, setClaude, 'Claude Code telemetry env'));
    else report.skip('Claude Code is not installed');
    if (await ctx.use(hasCodex(paths))) await ctx.use(installCodex(setup));
    else report.skip('Codex is not installed');
    if (await ctx.use(hasOpencode(paths)))
      await ctx.use(
        mergeFile(
          setup,
          opencodeCandidates(paths.opencodeDir).find((file) => fileIs(fileState(file), 'file')) ??
            opencodeCandidates(paths.opencodeDir)[0] ??
            '',
          opencodeSet,
          'OpenCode experimental.openTelemetry',
        ),
      );
    else report.skip('OpenCode is not installed');
    if (fileIs(fileState(paths.t3), 'file'))
      await ctx.use(
        mergeFile(setup, paths.t3, setT3, 'T3 observability and provider environments'),
      );
    else report.skip(`T3 Code settings not found (${paths.t3})`);
    await ctx.use(installGrok(setup));
  });
}

export function install(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-install')(async (ctx) => {
    const { paths, report } = setup;
    await ctx.use(installCollector(setup));
    await ctx.use(installHarnesses(setup));
    await ctx.use(check(setup));
    if (!report.changed) {
      report.say('Nothing changed.');
      return;
    }
    report.say('');
    report.say(
      'Next: restart T3 Code once, so its server and new provider sessions read the settings.',
    );
    report.say(`Backups of each changed file: ${paths.backups}`);
  });
}

function uninstallCodex(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-uninstall-codex')(async (ctx) => {
    const { paths } = setup;
    const current = valueOf(readText(paths.codex));
    if (current === undefined || !hasBlock(current)) return;
    const prior = trimmed(valueOf(readText(paths.priorCodex)) ?? '');
    const rest = withoutOtel(current);
    const next = prior === '' ? rest : `${rest}\n\n${prior}`;
    await ctx.use(writeIfChanged(setup, paths.codex, next, 'removed Codex [otel]'));
  });
}

function uninstallGrok(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-uninstall-grok')(async (ctx) => {
    const current = valueOf(readText(setup.paths.grok));
    if (current === undefined || !hasGrokBlock(current)) return;
    await ctx.use(
      writeIfChanged(setup, setup.paths.grok, withoutGrokBlock(current), 'removed Grok otel keys'),
    );
  });
}

function removeCollector(setup: Setup): Op<void, SetupError> {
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

function removeHarnesses(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-remove-harnesses')(async (ctx) => {
    const { paths } = setup;
    if (fileIs(fileState(paths.claude), 'file'))
      await ctx.use(
        mergeFile(setup, paths.claude, unsetClaude, 'removed Claude Code telemetry env'),
      );
    await ctx.use(uninstallCodex(setup));
    await ctx.use(uninstallGrok(setup));
    const opencode =
      opencodeCandidates(paths.opencodeDir).find((file) => fileIs(fileState(file), 'file')) ??
      opencodeCandidates(paths.opencodeDir)[0] ??
      '';
    if (fileIs(fileState(opencode), 'file'))
      await ctx.use(
        mergeFile(setup, opencode, opencodeUnset, 'removed OpenCode experimental.openTelemetry'),
      );
    if (fileIs(fileState(paths.t3), 'file'))
      await ctx.use(
        mergeFile(setup, paths.t3, unsetT3, 'removed T3 observability and provider environments'),
      );
  });
}

export function uninstall(setup: Setup): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-uninstall')(async (ctx) => {
    const { paths, report } = setup;
    await ctx.use(removeCollector(setup));
    await ctx.use(removeHarnesses(setup));
    await ctx.use(step(removePath(paths.prior)));
    await ctx.use(step(removePath(paths.priorCodex)));
    report.say('');
    report.say(
      'The settings were removed key by key, and each value from before the install came back.',
    );
    report.say('A value that a person changed after the install stays.');
    report.say(`The files as they were before the first install: ${paths.backups}/*.orig`);
    report.say(`The event files stay in ${paths.base}. Delete that folder to remove them.`);
    if (!report.changed) report.say('Nothing changed.');
  });
}

export function setupOtel(
  args: readonly string[],
  env: Env,
  now: number,
  print: (line: string) => void,
): Op<number, SetupError> {
  return op<{ errors: SetupError }>('setup-otel')(async (ctx) => {
    const mode = modeOf(args);
    if (mode === undefined)
      return ctx.fail(
        new SetupError({
          message: `unknown argument: ${args[0] ?? ''}`,
          code: EXIT_USAGE,
        }),
      );
    if (mode === 'help') {
      print(SETUP_USAGE);
      return EXIT_OK;
    }
    const platform = await ctx.use(step(platformOf()));
    const setup: Setup = {
      paths: pathsOf(env),
      platform,
      report: new Report(print),
      now,
    };
    if (mode === 'install') await ctx.use(install(setup));
    else if (mode === 'check') await ctx.use(check(setup));
    else await ctx.use(uninstall(setup));
    return setup.report.failed ? EXIT_FAILED : EXIT_OK;
  });
}
