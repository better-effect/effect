import { err, ok } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import { HERDR_CODES, HerdrError } from '../../../agent-director/src/errors.ts';
import { HARNESS_KINDS } from '../../../agent-director/src/model.ts';
import type { AgentStatus, HerdrPlace } from '../../../agent-director/src/model.ts';
import type {
  Agent,
  HerdrPort,
  Integration,
  ScreenSource,
  Workspace,
} from '../../../agent-director/src/ports.ts';
import { bench } from './fake-bench.ts';
import type { Call } from './fake-bench.ts';

export interface HerdrSeed {
  readonly workspaces?: readonly Workspace[];
  readonly agents?: readonly Agent[];
  readonly serverId?: string;
  readonly installed?: boolean;
  readonly version?: string;
}

export interface FakeHerdr extends HerdrPort {
  readonly calls: readonly Call<keyof HerdrPort>[];
  setStatus: (name: string, status: AgentStatus) => void;
  setScreen: (name: string, source: ScreenSource, text: string) => void;
  failNext: (method: keyof HerdrPort, code: string) => void;
  setSessionRef: (name: string, ref: string) => void;
  setForeground: (paneID: string, programs: readonly string[] | undefined) => void;
  setServerID: (id: string | undefined) => void;
}

interface Entry {
  agent: Agent;
  readonly screens: Record<ScreenSource, string>;
}

const CLEAR_COMMANDS: readonly string[] = Object.freeze(['/clear', '/new']);
const EXIT_KEYS: readonly string[] = Object.freeze(['ctrl+c', 'ctrl+c']);
const VERSION = '0.0.0-fake';
const SHELL = 'zsh';

function missing(name: string): HerdrError {
  return new HerdrError({ message: `no agent ${name}`, code: HERDR_CODES.notFound });
}

function linesOf(text: string, lines: number | undefined): string {
  return lines === undefined ? text : text.split('\n').slice(-lines).join('\n');
}

function modelOf(args: readonly string[]): string {
  const at = args.findIndex((arg) => arg === '--model' || arg === '-m');
  return args[at + 1] ?? '';
}

export function fakeHerdr(seed: HerdrSeed = {}): FakeHerdr {
  const b = bench<keyof HerdrPort, HerdrError>();
  const spaces = new Map<string, Workspace>();
  const paneSpace = new Map<string, string>();
  const entries = new Map<string, Entry>();
  const foregrounds = new Map<string, readonly string[] | undefined>();
  let serverID = seed.serverId;
  let workspaceCount = (seed.workspaces ?? []).length;
  let sessionCount = 0;
  for (const space of seed.workspaces ?? []) {
    spaces.set(space.workspaceId, space);
    if (space.rootPaneId !== undefined) paneSpace.set(space.rootPaneId, space.workspaceId);
  }
  for (const agent of seed.agents ?? []) {
    entries.set(agent.name, {
      agent,
      screens: { visible: '', 'recent-unwrapped': '' },
    });
  }
  const byPane = (target: string): Entry | undefined =>
    [...entries.values()].find((entry) => entry.agent.paneId === target);
  const find = (name: string): Entry | HerdrError =>
    entries.get(name) ?? byPane(name) ?? missing(name);
  const change = (name: string, patch: Partial<Agent>): void => {
    const entry = entries.get(name);
    if (entry !== undefined) entry.agent = { ...entry.agent, ...patch };
  };
  const nextSession = (): string => {
    sessionCount += 1;
    return `session-${String(sessionCount)}`;
  };
  const withAgent = <A>(name: string, use: (entry: Entry) => A): OpResult<A, HerdrError> => {
    const entry = find(name);
    return entry instanceof HerdrError ? err(entry) : ok(use(entry));
  };
  const done = ok(undefined);
  return {
    calls: b.calls,
    failNext: (method, code) => {
      b.failNext(method, new HerdrError({ message: `fake ${method} failed: ${code}`, code }));
    },
    setStatus: (name, status) => {
      change(name, { status });
    },
    setScreen: (name, source, text) => {
      const entry = entries.get(name);
      if (entry !== undefined) entry.screens[source] = text;
    },
    setSessionRef: (name, ref) => {
      change(name, { sessionRef: ref });
    },
    setServerID: (id) => {
      serverID = id;
    },
    setForeground: (paneID, programs) => {
      foregrounds.set(paneID, programs);
    },
    version: () => b.invoke('version', [], () => ok(seed.version ?? VERSION)),
    serverRuns: () => b.invoke('serverRuns', [], () => ok(true)),
    serverID: () => b.invoke('serverID', [], () => ok(serverID)),
    schema: () => b.invoke('schema', [], () => ok({})),
    integrations: () =>
      b.invoke('integrations', [], () =>
        ok(
          HARNESS_KINDS.map((kind): Integration => ({
            kind,
            installed: seed.installed ?? true,
            outdated: false,
          })),
        ),
      ),
    installIntegration: (kind) => b.invoke('installIntegration', [kind], () => done),
    workspaces: () => b.invoke('workspaces', [], () => ok([...spaces.values()])),
    createWorkspace: (input) =>
      b.invoke('createWorkspace', [{ cwd: input.cwd, label: input.label, env: input.env }], () => {
        workspaceCount += 1;
        const place: HerdrPlace = {
          workspaceId: `ws-${String(workspaceCount)}`,
          paneId: `pane-${String(workspaceCount)}`,
        };
        spaces.set(place.workspaceId, {
          workspaceId: place.workspaceId,
          label: input.label,
          rootPaneId: place.paneId,
          cwd: input.cwd,
        });
        paneSpace.set(place.paneId, place.workspaceId);
        return ok(place);
      }),
    closeWorkspace: (workspaceID) =>
      b.invoke('closeWorkspace', [workspaceID], () => {
        spaces.delete(workspaceID);
        for (const [name, entry] of entries) {
          if (paneSpace.get(entry.agent.paneId) === workspaceID) entries.delete(name);
        }
        return done;
      }),
    renameWorkspace: (workspaceID, label) =>
      b.invoke('renameWorkspace', [workspaceID, label], () => {
        const space = spaces.get(workspaceID);
        if (space !== undefined) spaces.set(workspaceID, { ...space, label });
        return done;
      }),
    runInPane: (paneID, command) => b.invoke('runInPane', [paneID, command], () => done),
    waitOutput: (paneID, text, timeout) =>
      b.invoke('waitOutput', [paneID, text, timeout], () => done),
    setToken: (paneID, name, value) => b.invoke('setToken', [paneID, name, value], () => done),
    foreground: (paneID) =>
      b.invoke('foreground', [paneID], () => {
        if (foregrounds.has(paneID)) return ok(foregrounds.get(paneID));
        const there = [...entries.values()].find((entry) => entry.agent.paneId === paneID);
        return ok([there === undefined ? SHELL : there.agent.kind]);
      }),
    agents: () =>
      b.invoke('agents', [], () => ok([...entries.values()].map((entry) => entry.agent))),
    agent: (name) =>
      b.invoke('agent', [name], () => ok((entries.get(name) ?? byPane(name))?.agent)),
    startAgent: (input) =>
      b.invoke(
        'startAgent',
        [
          {
            name: input.name,
            kind: input.kind,
            paneId: input.paneId,
            args: input.args,
            timeout: input.timeout,
          },
        ],
        () => {
          const agent: Agent = {
            name: input.name,
            paneId: input.paneId,
            kind: input.kind,
            status: 'idle',
            sessionRef: nextSession(),
            completionSeq: undefined,
          };
          entries.set(input.name, {
            agent,
            screens: {
              visible: `${input.kind} model ${modelOf(input.args)}`,
              'recent-unwrapped': '',
            },
          });
          return ok(agent);
        },
      ),
    prompt: (name, text) =>
      b.invoke('prompt', [name, text], () =>
        withAgent(name, () => {
          change(
            name,
            CLEAR_COMMANDS.includes(text)
              ? { sessionRef: nextSession(), status: 'idle' }
              : { status: 'working' },
          );
        }),
      ),
    sendKeys: (name, keys) =>
      b.invoke('sendKeys', [name, keys], () =>
        withAgent(name, (entry) => {
          if (keys.length === EXIT_KEYS.length && keys.every((key, at) => key === EXIT_KEYS[at])) {
            entries.delete(entry.agent.name);
          }
        }),
      ),
    read: (name, source, lines) =>
      b.invoke('read', lines === undefined ? [name, source] : [name, source, lines], () =>
        withAgent(name, (entry) => linesOf(entry.screens[source], lines)),
      ),
    notify: (title, body) => b.invoke('notify', [title, body], () => done),
  };
}
