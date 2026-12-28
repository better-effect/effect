import { err, ok } from '@better-effect/kernel';
import type { Op, OpResult } from '@better-effect/kernel';
import { CORE_LABELS, CORE_OWNER, CORE_CODES, CoreError } from '@better-effect/zf-model';
import type { AgentStatus, JSONValue } from '@better-effect/zf-model';
import type {
  Agent,
  HostGap,
  HostTerminal,
  SessionHost,
} from '@better-effect/zf-session-host-contract';
import { bench } from './fake-bench.ts';
import type { Call } from './fake-bench.ts';

const FAKE_KINDS: readonly string[] = Object.freeze(['claude', 'codex', 'opencode', 'grok']);

export interface FakeTerminal {
  readonly name: string;
  readonly address?: string;
  readonly ours?: boolean;
  readonly slot?: string;
  readonly instance?: string;
  readonly placement?: string;
  readonly foreground?: readonly string[];
  readonly kind?: string;
  readonly status?: AgentStatus;
  readonly turn?: number;
  readonly screen?: string;
}

export interface SessionHostSeed {
  readonly terminals?: readonly FakeTerminal[];
  readonly agents?: readonly Agent[];
  readonly coreId?: string;
  readonly instance?: string;
  readonly version?: string;
  readonly gaps?: readonly HostGap[];
  readonly name?: string;
  readonly workerRules?: readonly string[];
  readonly echoTyped?: boolean;
}

export interface FakeSessionHost extends SessionHost {
  readonly calls: readonly Call<keyof SessionHost>[];
  setStatus: (name: string, status: AgentStatus) => void;
  setScreen: (name: string, text: string) => void;
  setForeground: (name: string, programs: readonly string[] | undefined) => void;
  setInstanceID: (id: string | undefined) => void;
  setAnswers: (answers: boolean) => void;
  failNext: (method: keyof SessionHost, code: string) => void;
  failAll: (code: string | undefined) => void;
  addForeign: (name: string, address?: string) => void;
  exitHarness: (name: string) => void;
  endTerminal: (name: string, reason: string | undefined) => void;
  labelsOf: (name: string) => Readonly<Record<string, string>> | undefined;
  addressOf: (name: string) => string | undefined;
  cwdOf: (name: string) => string | undefined;
  snapshotOf: (name: string) => string | undefined;
}

interface Entry {
  name: string;
  address: string;
  labels: Record<string, string>;
  placement: string | undefined;
  foreground: readonly string[] | undefined;
  agent: { kind: string; status: AgentStatus; turn: number } | undefined;
  screen: string;
  cwd?: string;
  ended?: string;
}

const CLEAR_COMMANDS: readonly string[] = Object.freeze(['/clear', '/new']);
const EXIT_KEYS: readonly string[] = Object.freeze(['ctrl+c', 'ctrl+c']);
const VERSION = '0.0.0-fake';
const NAME = 'fake-host';
const RULES: readonly string[] = Object.freeze([
  'Do not touch another terminal of the session host. Never end or close a session.',
]);
const SHELL = 'zsh';
const LAUNCHER = '/bin/sh -c ';
const ENV_PRINT: Readonly<RegExp> = Object.freeze(/printf 'ad-env-%s-%s\\n' (\S+) (\S+)/u);

function missing(name: string): CoreError {
  return new CoreError({ message: `no terminal ${name}`, code: CORE_CODES.notFound });
}

function notOurs(name: string): CoreError {
  return new CoreError({ message: `${name} is not ours`, code: CORE_CODES.notOurs });
}

function linesOf(text: string, lines: number | undefined): string {
  return lines === undefined || lines === 0 ? text : text.split('\n').slice(-lines).join('\n');
}

function wordsOf(line: string): readonly string[] {
  return [...line.matchAll(/'((?:[^']|'\\'')*)'/gu)].map((match) =>
    (match[1] ?? '').replaceAll("'\\''", "'"),
  );
}

function modelOf(words: readonly string[]): string {
  const at = words.findIndex((word) => word === '--model' || word === '-m');
  return words[at + 1] ?? '';
}

function ownLabels(
  name: string,
  slot: string | undefined,
  instance: string | undefined,
): Record<string, string> {
  return {
    [CORE_LABELS.owner]: CORE_OWNER,
    [CORE_LABELS.slot]: slot ?? name,
    [CORE_LABELS.summary]: 'free',
    ...(instance === undefined ? {} : { [CORE_LABELS.instance]: instance }),
  };
}

export function fakeSessionHost(seed: SessionHostSeed = {}): FakeSessionHost {
  const b = bench<keyof SessionHost, CoreError>();
  let broken: string | undefined;
  const entries = new Map<string, Entry>();
  let instanceID = seed.coreId;
  let answering = true;
  let count = 0;
  const nextAddress = (): string => {
    count += 1;
    return `t${String(count)}`;
  };
  const call = <A>(
    method: keyof SessionHost,
    args: readonly JSONValue[],
    act: () => OpResult<A, CoreError>,
  ): Op<A, CoreError> =>
    b.invoke(method, args, () =>
      broken === undefined
        ? act()
        : err(new CoreError({ message: `the fake host is broken: ${broken}`, code: broken })),
    );
  const add = (terminal: FakeTerminal): void => {
    const agent =
      terminal.kind === undefined
        ? undefined
        : { kind: terminal.kind, status: terminal.status ?? 'idle', turn: terminal.turn ?? 0 };
    entries.set(terminal.name, {
      name: terminal.name,
      address: terminal.address ?? nextAddress(),
      labels:
        terminal.ours === false ? {} : ownLabels(terminal.name, terminal.slot, terminal.instance),
      placement: terminal.placement,
      foreground: terminal.foreground ?? [terminal.kind ?? SHELL],
      agent,
      screen: terminal.screen ?? '',
    });
  };
  for (const terminal of seed.terminals ?? []) add(terminal);
  for (const agent of seed.agents ?? []) {
    add({
      name: agent.name,
      address: agent.address,
      kind: agent.kind,
      status: agent.status,
      turn: agent.turn,
    });
  }
  const agentOf = (entry: Entry): Agent | undefined =>
    entry.agent === undefined || entry.ended !== undefined
      ? undefined
      : {
          name: entry.name,
          address: entry.address,
          kind: entry.agent.kind,
          status: entry.agent.status,
          turn: entry.agent.turn,
        };
  const rowOf = (entry: Entry): HostTerminal => ({
    name: entry.name,
    address: entry.address,
    ours: entry.labels[CORE_LABELS.owner] === CORE_OWNER,
    slot: entry.labels[CORE_LABELS.slot],
    placement: entry.placement,
    agent: agentOf(entry),
    ...(entry.ended === undefined ? {} : { ended: entry.ended }),
    ...(entry.ended !== undefined || entry.foreground === undefined
      ? {}
      : { foreground: entry.foreground }),
  });
  const find = (name: string): Entry | CoreError => entries.get(name) ?? missing(name);
  const ourEntry = (name: string): Entry | CoreError => {
    const entry = find(name);
    if (entry instanceof CoreError) return entry;
    if (entry.labels[CORE_LABELS.owner] !== CORE_OWNER) return notOurs(name);
    const held = entry.labels[CORE_LABELS.instance];
    if (seed.instance === undefined || held === seed.instance) return entry;
    if (held !== undefined) return notOurs(name);
    entry.labels[CORE_LABELS.instance] = seed.instance;
    return entry;
  };
  const withOurs = <A>(name: string, use: (entry: Entry) => A): OpResult<A, CoreError> => {
    const entry = ourEntry(name);
    if (entry instanceof CoreError) return err(entry);
    if (entry.ended !== undefined) {
      return err(new CoreError({ message: `${name} has finished`, code: CORE_CODES.finished }));
    }
    return ok(use(entry));
  };
  const startAgent = (entry: Entry, line: string): boolean => {
    const quoted = wordsOf(line);
    const launched = line.startsWith(LAUNCHER);
    const words = launched ? quoted.slice(2) : quoted;
    if (launched && quoted[1] !== undefined) entry.cwd = quoted[1];
    const kind = FAKE_KINDS.find((candidate) => candidate === words[0]);
    if (kind === undefined) return false;
    entry.agent = { kind, status: 'idle', turn: 0 };
    entry.foreground = [kind];
    entry.screen =
      seed.echoTyped === true ? `${entry.screen}\n${line}` : `${kind} model ${modelOf(words)}`;
    return true;
  };
  const sendTo = (entry: Entry, text: string): void => {
    const marked = ENV_PRINT.exec(text);
    if (marked !== null) {
      entry.screen = `${entry.screen}\nad-env-${marked[1] ?? ''}-${marked[2] ?? ''}`;
      return;
    }
    if (entry.agent === undefined) {
      if (!startAgent(entry, text)) entry.screen = `${entry.screen}\n${text}`;
      return;
    }
    if (CLEAR_COMMANDS.includes(text)) {
      entry.agent = { ...entry.agent, status: 'idle', turn: entry.agent.turn + 1 };
      entry.screen = `${entry.agent.kind} cleared`;
      return;
    }
    entry.agent = { ...entry.agent, status: 'working' };
  };
  const exit = (entry: Entry): void => {
    entry.agent = undefined;
    entry.foreground = [SHELL];
  };
  return {
    name: seed.name ?? NAME,
    workerRules: seed.workerRules ?? RULES,
    calls: b.calls,
    failNext: (method, code) => {
      b.failNext(method, new CoreError({ message: `fake ${method} failed: ${code}`, code }));
    },
    setStatus: (name, status) => {
      const entry = entries.get(name);
      if (entry?.agent !== undefined) entry.agent = { ...entry.agent, status };
    },
    setScreen: (name, text) => {
      const entry = entries.get(name);
      if (entry !== undefined) entry.screen = text;
    },
    setForeground: (name, programs) => {
      const entry = entries.get(name);
      if (entry !== undefined) entry.foreground = programs;
    },
    setInstanceID: (id) => {
      instanceID = id;
    },
    setAnswers: (answers) => {
      answering = answers;
    },
    failAll: (code) => {
      broken = code;
    },
    addForeign: (name, address) => {
      add({ name, ours: false, ...(address === undefined ? {} : { address }) });
    },
    exitHarness: (name) => {
      const entry = entries.get(name);
      if (entry !== undefined) exit(entry);
    },
    endTerminal: (name, reason) => {
      const entry = entries.get(name);
      if (entry === undefined) return;
      if (reason === undefined) {
        entries.delete(name);
        return;
      }
      entry.ended = reason;
      entry.agent = undefined;
      entry.foreground = undefined;
    },
    labelsOf: (name) => entries.get(name)?.labels,
    addressOf: (name) => entries.get(name)?.address,
    cwdOf: (name) => entries.get(name)?.cwd,
    snapshotOf: (name) => {
      const entry = entries.get(name);
      return entry === undefined ? undefined : JSON.stringify(entry);
    },
    version: () => call('version', [], () => ok(seed.version ?? VERSION)),
    answers: () => call('answers', [], () => ok(answering)),
    instanceID: () => call('instanceID', [], () => ok(instanceID)),
    gaps: () => call('gaps', [], () => ok(seed.gaps ?? [])),
    terminals: () => call('terminals', [], () => ok([...entries.values()].map(rowOf))),
    open: (input) =>
      call(
        'open',
        [
          {
            name: input.name,
            cwd: input.cwd,
            shell: input.shell,
            where: input.where,
            ...(input.placement === undefined ? {} : { placement: input.placement }),
          },
        ],
        () => {
          if (entries.get(input.name)?.ended === undefined && entries.has(input.name)) {
            return err(new CoreError({ message: 'taken', code: CORE_CODES.nameTaken }));
          }
          add({
            name: input.name,
            slot: input.name,
            foreground: [SHELL],
            ...(seed.instance === undefined ? {} : { instance: seed.instance }),
          });
          const made = entries.get(input.name);
          if (made === undefined) return err(missing(input.name));
          made.labels[CORE_LABELS.where] = input.where;
          made.placement = input.placement;
          return ok({ name: made.name, address: made.address });
        },
      ),
    terminalLabels: (terminal) =>
      call('terminalLabels', [terminal], () => {
        const entry = find(terminal);
        return entry instanceof CoreError ? err(entry) : ok({ ...entry.labels });
      }),
    label: (name, labels) =>
      call('label', [name, labels], () =>
        withOurs(name, (entry) => {
          Object.assign(entry.labels, labels);
        }),
      ),
    place: (name, placement) =>
      call('place', [name, placement], () =>
        withOurs(name, (entry) => {
          entry.placement = placement;
        }),
      ),
    placementOf: (terminal) =>
      call('placementOf', [terminal], () => {
        const entry = find(terminal);
        return entry instanceof CoreError ? err(entry) : ok(entry.placement);
      }),
    send: (name, text) =>
      call('send', [name, text], () =>
        withOurs(name, (entry) => {
          sendTo(entry, text);
        }),
      ),
    keys: (name, keys) =>
      call('keys', [name, keys], () =>
        withOurs(name, (entry) => {
          if (keys.length === EXIT_KEYS.length && keys.every((key, at) => key === EXIT_KEYS[at])) {
            exit(entry);
          }
        }),
      ),
    foreground: (name) =>
      call('foreground', [name], () => {
        const entry = find(name);
        return entry instanceof CoreError ? err(entry) : ok(entry.foreground);
      }),
    agent: (name) =>
      call('agent', [name], () => {
        const entry = entries.get(name);
        return ok(entry === undefined ? undefined : agentOf(entry));
      }),
    read: (name, lines) =>
      call('read', lines === undefined ? [name] : [name, lines], () => {
        const entry = find(name);
        return entry instanceof CoreError ? err(entry) : ok(linesOf(entry.screen, lines));
      }),
  };
}
