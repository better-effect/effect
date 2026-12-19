import { readFileSync } from 'node:fs';
import path from 'node:path';
import { err, ok } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import { CORE_GENERATION, CORE_LABELS, CORE_OWNER } from '../../../agent-director/src/constants.ts';
import { CORE_METHODS } from '../../../agent-director/src/core-decode.ts';
import { CORE_CODES, CoreError } from '../../../agent-director/src/errors.ts';
import { HARNESS_KINDS } from '../../../agent-director/src/model.ts';
import type { AgentStatus } from '../../../agent-director/src/model.ts';
import type {
  Agent,
  CoreContract,
  CorePort,
  TerminalRow,
} from '../../../agent-director/src/ports.ts';
import { bench } from './fake-bench.ts';
import type { Call } from './fake-bench.ts';

export const FULL_DOC: unknown = Object.freeze(
  JSON.parse(readFileSync(path.join(import.meta.dirname, 'hc-openrpc.json'), 'utf8')),
);

export interface FakeTerminal {
  readonly name: string;
  readonly address?: string;
  readonly ours?: boolean;
  readonly slot?: string;
  readonly space?: string;
  readonly foreground?: readonly string[];
  readonly kind?: string;
  readonly status?: AgentStatus;
  readonly turn?: number;
  readonly screen?: string;
}

export interface CoreSeed {
  readonly terminals?: readonly FakeTerminal[];
  readonly agents?: readonly Agent[];
  readonly coreId?: string;
  readonly version?: string;
  readonly contract?: CoreContract;
  readonly echoTyped?: boolean;
}

export interface FakeCore extends CorePort {
  readonly calls: readonly Call<keyof CorePort>[];
  setStatus: (name: string, status: AgentStatus) => void;
  setScreen: (name: string, text: string) => void;
  setForeground: (name: string, programs: readonly string[] | undefined) => void;
  setCoreID: (id: string | undefined) => void;
  failNext: (method: keyof CorePort, code: string) => void;
  addForeign: (name: string, address?: string) => void;
  exitHarness: (name: string) => void;
  endTerminal: (name: string, reason: string | undefined) => void;
  labelsOf: (name: string) => Readonly<Record<string, string>> | undefined;
  addressOf: (name: string) => string | undefined;
}

interface Entry {
  name: string;
  address: string;
  labels: Record<string, string>;
  foreground: readonly string[] | undefined;
  agent: { kind: string; status: AgentStatus; turn: number } | undefined;
  screen: string;
  ended?: string;
}

const CLEAR_COMMANDS: readonly string[] = Object.freeze(['/clear', '/new']);
const EXIT_KEYS: readonly string[] = Object.freeze(['ctrl+c', 'ctrl+c']);
const VERSION = '0.0.0-fake';
const SHELL = 'zsh';
const ENV_PRINT = /printf 'ad-env-%s-%s\\n' (\S+) (\S+)/u;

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

function ownLabels(name: string, slot: string | undefined): Record<string, string> {
  return {
    [CORE_LABELS.owner]: CORE_OWNER,
    [CORE_LABELS.slot]: slot ?? name,
    [CORE_LABELS.summary]: 'free',
  };
}

export function fakeCore(seed: CoreSeed = {}): FakeCore {
  const b = bench<keyof CorePort, CoreError>();
  const entries = new Map<string, Entry>();
  let coreID = seed.coreId;
  let count = 0;
  const nextAddress = (): string => {
    count += 1;
    return `t${String(count)}`;
  };
  const add = (terminal: FakeTerminal): void => {
    const agent =
      terminal.kind === undefined
        ? undefined
        : { kind: terminal.kind, status: terminal.status ?? 'idle', turn: terminal.turn ?? 0 };
    entries.set(terminal.name, {
      name: terminal.name,
      address: terminal.address ?? nextAddress(),
      labels:
        terminal.ours === false
          ? {}
          : {
              ...ownLabels(terminal.name, terminal.slot),
              ...(terminal.space === undefined ? {} : { [CORE_LABELS.space]: terminal.space }),
            },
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
  const rowOf = (entry: Entry): TerminalRow => ({
    name: entry.name,
    address: entry.address,
    ours: entry.labels[CORE_LABELS.owner] === CORE_OWNER,
    slot: entry.labels[CORE_LABELS.slot],
    space: entry.labels[CORE_LABELS.space],
    agent: agentOf(entry),
    ...(entry.ended === undefined ? {} : { ended: entry.ended }),
  });
  const find = (name: string): Entry | CoreError => entries.get(name) ?? missing(name);
  const ourEntry = (name: string): Entry | CoreError => {
    const entry = find(name);
    if (entry instanceof CoreError) return entry;
    return entry.labels[CORE_LABELS.owner] === CORE_OWNER ? entry : notOurs(name);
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
    const words = wordsOf(line);
    const kind = HARNESS_KINDS.find((candidate) => candidate === words[0]);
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
    entry.agent = { ...entry.agent, status: 'working', turn: entry.agent.turn + 1 };
  };
  const exit = (entry: Entry): void => {
    entry.agent = undefined;
    entry.foreground = [SHELL];
  };
  return {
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
    setCoreID: (id) => {
      coreID = id;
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
    version: () => b.invoke('version', [], () => ok(seed.version ?? VERSION)),
    answers: () => b.invoke('answers', [], () => ok(true)),
    coreID: () => b.invoke('coreID', [], () => ok(coreID)),
    contract: () =>
      b.invoke('contract', [], () =>
        ok(seed.contract ?? { methods: CORE_METHODS, generation: CORE_GENERATION, doc: FULL_DOC }),
      ),
    terminals: () => b.invoke('terminals', [], () => ok([...entries.values()].map(rowOf))),
    open: (input) =>
      b.invoke(
        'open',
        [
          {
            name: input.name,
            cwd: input.cwd,
            shell: input.shell,
            where: input.where,
            ...(input.space === undefined ? {} : { space: input.space }),
          },
        ],
        () => {
          if (entries.get(input.name)?.ended === undefined && entries.has(input.name)) {
            return err(new CoreError({ message: 'taken', code: CORE_CODES.nameTaken }));
          }
          add({ name: input.name, slot: input.name, foreground: [SHELL] });
          const made = entries.get(input.name);
          if (made === undefined) return err(missing(input.name));
          made.labels[CORE_LABELS.where] = input.where;
          if (input.space !== undefined) made.labels[CORE_LABELS.space] = input.space;
          return ok({ name: made.name, address: made.address });
        },
      ),
    terminalLabels: (terminal) =>
      b.invoke('terminalLabels', [terminal], () => {
        const entry = find(terminal);
        return entry instanceof CoreError ? err(entry) : ok({ ...entry.labels });
      }),
    label: (name, labels) =>
      b.invoke('label', [name, labels], () =>
        withOurs(name, (entry) => {
          Object.assign(entry.labels, labels);
        }),
      ),
    send: (name, text) =>
      b.invoke('send', [name, text], () =>
        withOurs(name, (entry) => {
          sendTo(entry, text);
        }),
      ),
    keys: (name, keys) =>
      b.invoke('keys', [name, keys], () =>
        withOurs(name, (entry) => {
          if (keys.length === EXIT_KEYS.length && keys.every((key, at) => key === EXIT_KEYS[at])) {
            exit(entry);
          }
        }),
      ),
    foreground: (name) =>
      b.invoke('foreground', [name], () => {
        const entry = find(name);
        return entry instanceof CoreError ? err(entry) : ok(entry.foreground);
      }),
    agent: (name) =>
      b.invoke('agent', [name], () => {
        const entry = entries.get(name);
        return ok(entry === undefined ? undefined : agentOf(entry));
      }),
    read: (name, lines) =>
      b.invoke('read', lines === undefined ? [name] : [name, lines], () => {
        const entry = find(name);
        return entry instanceof CoreError ? err(entry) : ok(linesOf(entry.screen, lines));
      }),
  };
}
