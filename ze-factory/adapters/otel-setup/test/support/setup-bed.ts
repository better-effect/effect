import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ok, op, run } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { SetupReport } from '@better-effect/zf-harness-contract/otel';
import type { OtelTarget, SetupError } from '@better-effect/zf-harness-contract/otel';
import { SETUP_SYSTEM } from '../../src/airlocks/setup-system.ts';
import { pathsOf } from '../../src/setup-context.ts';
import type { RunCommand, Setup } from '../../src/setup-context.ts';
import { setupOtel } from '../../src/setup-otel.ts';
import type { Platform, Ran } from '../../src/setup-probes.ts';

const EXECUTABLE = 0o755;
const NOW = 1_766_000_000_000;
const DONE: Ran = Object.freeze({ status: 0, stdout: '', stderr: '' });
const VERSIONS: Readonly<Record<string, string>> = Object.freeze({
  'otelcol-contrib': 'otelcol-contrib version 0.167.0',
  jaeger: '{"gitVersion":"v2.23.0"}',
});

export type Fault = 'refuse' | 'offline' | 'ui-down' | 'no-start';

export interface Bed {
  readonly home: string;
  readonly base: string;
  readonly lines: string[];
  readonly touched: string[];
  readonly calls: string[];
  readonly faults: Set<Fault>;
  readonly running: Set<string>;
  readonly hosts: Map<number, string>;
  readonly withJaeger: () => void;
  readonly setup: (os: Platform['os']) => Setup;
  readonly setupOtel: (...args: readonly string[]) => Promise<Result<number, SetupError>>;
  readonly remove: () => void;
}

export async function runFast<A, E>(target: Op<A, E>): Promise<Result<A, E>> {
  return run(target, {}, { clock: { now: () => NOW, sleep: async () => Promise.resolve() } });
}

export function messageOf(result: Result<unknown, SetupError>): string {
  return result.kind === 'failure' ? result.error.message : `no failure: ${result.kind}`;
}

function failed(status: number, stderr = ''): Ran {
  return { status, stdout: '', stderr };
}

function targetInto(touched: string[]): OtelTarget {
  const note = (what: string) => (): Op<void> =>
    op(`note-${what}`)(async () => {
      touched.push(what);
      await Promise.resolve();
    });
  return {
    id: 'fake',
    displayName: 'Fake',
    detect: () => async () => Promise.resolve(ok(true)),
    check: note('check'),
    enable: note('enable'),
    disable: note('disable'),
  };
}

type Commands = Readonly<Record<string, (args: readonly string[]) => Ran>>;

function commandsOf({ base, faults, running, hosts }: Bed): Commands {
  const nameOf = (args: readonly string[]): string =>
    path.basename(args.at(-1) ?? '').replace(/\.plist$/u, '');
  const start = (name: string, why: string): Ran => {
    if (faults.has('no-start')) return failed(5, why);
    running.add(name);
    return DONE;
  };
  const stop = (name: string): Ran => {
    running.delete(name);
    return DONE;
  };
  return {
    launchctl: (args) => {
      if (args[0] === 'bootstrap') return start(nameOf(args), 'Input/output error\n');
      if (args[0] === 'bootout') return stop(nameOf(args));
      return running.has(nameOf(args)) ? { ...DONE, stdout: 'state = running\n' } : failed(113);
    },
    systemctl: (args) => {
      if (args[1] === 'restart') return start(nameOf(args), 'Unit is masked\n');
      if (args[1] === 'disable') return stop(nameOf(args));
      return args[1] !== 'is-active' || running.has(nameOf(args)) ? DONE : failed(3);
    },
    lsof: (args) => {
      const port = Number((args[1] ?? '').split(':')[1]);
      const host = hosts.get(port) ?? '127.0.0.1';
      const row = `x 1 u 3u IPv4 0 0t0 TCP ${host}:${String(port)} (LISTEN)\n`;
      return host === 'none' ? failed(1) : { ...DONE, stdout: `HEADER\n${row}` };
    },
    curl: (args) => {
      const url = args.at(-1) ?? '';
      if (url.endsWith('/v1/logs')) {
        appendFileSync(path.join(base, 'logs.jsonl'), `${args.at(-2) ?? ''}\n`);
        return DONE;
      }
      if (url.startsWith('http://')) return faults.has('ui-down') ? failed(7) : DONE;
      if (faults.has('offline')) return failed(6, 'no route');
      writeFileSync(args[args.indexOf('-o') + 1] ?? '', 'bogus');
      return DONE;
    },
  };
}

function commandOf(bed: Bed): RunCommand {
  const commands = commandsOf(bed);
  return (program, args) => {
    const name = path.basename(program);
    const version = VERSIONS[name];
    if (version !== undefined) {
      if (args[0] !== 'validate') return { ...DONE, stdout: version };
      return bed.faults.has('refuse') ? failed(1, 'bad key\n') : DONE;
    }
    bed.calls.push([program, ...args].join(' '));
    return commands[name]?.(args) ?? failed(127);
  };
}

export function makeBed(): Bed {
  const root = mkdtempSync(path.join(tmpdir(), 'setup-bed.'));
  const home = path.join(root, 'home');
  const base = path.join(root, 'otel');
  const given = { HOME: home, BE_OTEL_HOME: base };
  const binary = (name: string): void => {
    const file = path.join(base, 'bin', name);
    writeFileSync(file, '');
    chmodSync(file, EXECUTABLE);
  };
  const print = (line: string): void => {
    bed.lines.push(line);
  };
  const bed: Bed = {
    home,
    base,
    lines: [],
    touched: [],
    calls: [],
    faults: new Set(),
    running: new Set(),
    hosts: new Map(),
    withJaeger: () => {
      binary('jaeger');
    },
    setup: (os) => ({
      paths: pathsOf(given),
      platform: { os, cpu: 'arm64', uid: 501 },
      env: given,
      report: new SetupReport(print),
      now: NOW,
      system: SETUP_SYSTEM,
      command: commandOf(bed),
    }),
    setupOtel: async (...args) => {
      for (const list of [bed.lines, bed.touched, bed.calls]) list.length = 0;
      const target = targetInto(bed.touched);
      const order = { check: [target], install: [target] };
      return runFast(setupOtel(args, given, NOW, print, order, commandOf(bed)));
    },
    remove: () => {
      rmSync(root, { recursive: true, force: true });
    },
  };
  mkdirSync(path.join(base, 'bin'), { recursive: true });
  binary('otelcol-contrib');
  return bed;
}

export function filesGone(folder: string, names: readonly string[]): boolean {
  return names.every((name) => !existsSync(path.join(folder, name)));
}

export function textIn(folder: string, name: string): string {
  return readFileSync(path.join(folder, name), 'utf8');
}
