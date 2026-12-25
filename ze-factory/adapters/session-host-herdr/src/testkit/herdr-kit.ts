import {
  answerOf,
  emptyStubState,
  result,
  rpcError,
  scriptedCore,
} from '@better-effect/zf-testkit';
import type { HcStubState, Scripted, Sent, StubTerminal } from '@better-effect/zf-testkit';
import { KIT_INSTANCE } from '@better-effect/zf-session-host-contract/testkit';
import type { HostKit, HostWorld } from '@better-effect/zf-session-host-contract/testkit';
import { corePort } from '../core.ts';

type Mode = 'serving' | 'transport' | 'malformed';

const PROGRAMS: Readonly<Record<string, string>> = Object.freeze({
  claude: 'claude',
  codex: 'codex',
  opencode: 'opencode',
  grok: 'grok',
});

function answered(state: HcStubState, sent: Sent): Scripted {
  const answer = answerOf(sent.method, { state, script: {}, params: sent.params });
  return 'result' in answer ? result(answer.result) : rpcError(answer.kind, answer.message);
}

function reply(state: HcStubState, mode: () => Mode): (sent: Sent) => Scripted {
  return (sent) => {
    const now = mode();
    if (now === 'transport') return { kind: 'exec-error', reason: 'timeout' };
    if (now === 'malformed') return { kind: 'raw', stdout: 'not json' };
    return answered(state, sent);
  };
}

function foreignTerminal(
  state: HcStubState,
  name: string,
  labels: Readonly<Record<string, string>>,
): StubTerminal {
  state.counter += 1;
  return {
    name,
    address: `f${String(state.counter)}`,
    cwd: '/kit',
    labels: { ...labels },
    state: 'live',
    screen: '',
    turn: 0,
    harness: null,
  };
}

function herdrWorld(): HostWorld {
  const state = emptyStubState();
  let mode: Mode = 'serving';
  const scripted = scriptedCore(reply(state, () => mode));
  const host = corePort({
    command: ['hc'],
    exec: scripted.exec,
    harnessOf: (program) => PROGRAMS[program],
    instance: KIT_INSTANCE,
  });
  return {
    host,
    addForeign: (name, labels = {}) => {
      state.terminals.push(foreignTerminal(state, name, labels));
    },
    snapshotOf: (name) => {
      const found = state.terminals.find((terminal) => terminal.name === name);
      return found === undefined
        ? undefined
        : JSON.stringify({ found, sent: state.sent.filter((line) => line.name === name) });
    },
    breakHost: (kind) => {
      mode = kind;
    },
  };
}

export function herdrHostKit(): HostKit {
  return {
    id: 'herdr',
    world: herdrWorld,
    missing: () =>
      corePort({
        command: ['hc'],
        exec: scriptedCore(() => ({ kind: 'exec-error', reason: 'not-installed' })).exec,
        harnessOf: (program) => PROGRAMS[program],
        instance: KIT_INSTANCE,
      }),
  };
}
