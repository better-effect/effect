import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { guideMachine } from '../src/machine-flow.ts';
import type { MachinePorts, Inspection, Selection } from '../src/machine-flow.ts';
import type { Tool } from '../src/tool-names.ts';

function value<A>(data: A) {
  return op('machine-fixture')(async () => Promise.resolve(data));
}

interface Scenario {
  readonly mode?: Selection['mode'];
  readonly targets?: readonly Tool[];
  readonly saved?: readonly Tool[];
  readonly answers?: readonly string[];
  readonly absent?: readonly Tool[];
  readonly login?: readonly Tool[];
  readonly manual?: readonly Tool[];
  readonly broken?: readonly Tool[];
  readonly unattended?: boolean;
  readonly fails?: boolean;
  readonly noChange?: boolean;
}

async function scenario(input: Scenario) {
  const absent = new Set(input.absent);
  const login = new Set(input.login);
  const output: string[] = [];
  const prompts: string[] = [];
  const actions: string[] = [];
  const answers = [...(input.answers ?? [])];
  const ports: MachinePorts = {
    interactive: input.unattended !== true,
    out: (line) => {
      output.push(line);
    },
    ask: (question) => {
      prompts.push(question);
      return value(answers.shift());
    },
    inspect: (tool, auth) => {
      function status(): Inspection {
        if (absent.has(tool)) return { kind: 'missing' };
        if (input.broken?.includes(tool)) return { kind: 'error', detail: 'unknown' };
        if (auth && login.has(tool)) return { kind: 'login', detail: `${tool} login` };
        return { kind: 'ready', detail: '1.0.0' };
      }
      return value(status());
    },
    plan: (tool, mode) =>
      value({
        command: input.manual?.includes(tool) ? [] : ['manager', mode, tool],
        detail: 'vendor',
      }),
    execute: (command) => {
      actions.push(command.join(' '));
      if (!input.noChange) {
        for (const id of absent) if (id === command[2]) absent.delete(id);
      }
      return value(!input.fails);
    },
    signIn: (tool) => {
      actions.push(`login ${tool}`);
      if (!input.noChange) login.delete(tool);
      return value(!input.fails);
    },
  };
  const result = await run(
    guideMachine(
      {
        mode: input.mode ?? 'start',
        targets: input.targets ?? [],
        saved: input.saved ?? ['codex'],
        harnesses: ['codex', 'claude', 'grok', 'opencode'],
      },
      ports,
    ),
  );
  const failure = result.kind === 'failure' ? result.error.code : -1;
  return {
    code: result.kind === 'ok' ? result.value : failure,
    actions,
    prompts,
    output: output.join('\n'),
  };
}

describe('guided machine setup', () => {
  it('repairs missing tools, verifies and signs in on the same plain command', async () => {
    const result = await scenario({
      absent: ['hc', 'codex', 'herdr', 'grok'],
      login: ['codex'],
      answers: ['y', 'yes'],
    });
    expect(result.code).toBe(0);
    expect(result.actions).toEqual(['manager install hc', 'manager install codex', 'login codex']);
    expect(result.prompts).toHaveLength(2);
  });
  it('asks for tools on the first run, never silently chooses optional harnesses', async () => {
    const result = await scenario({
      saved: [],
      absent: ['codex', 'claude'],
      answers: ['claude', 'yes'],
    });
    expect(result.actions).toEqual(['manager install claude']);
    expect(result.code).toBe(0);
  });
  it('proposes missing defaults on an empty machine, then verifies each tool', async () => {
    const result = await scenario({
      saved: [],
      absent: ['git', 'gh', 'hc', 'codex', 'claude', 'grok', 'opencode'],
      answers: ['', 'yes'],
    });
    expect(result.actions).toEqual([
      'manager install git',
      'manager install gh',
      'manager install hc',
      'manager install claude',
      'manager install codex',
    ]);
    expect(result.code).toBe(0);
  });
  it('offers login for an existing tool instead of adding new defaults', async () => {
    const result = await scenario({
      saved: [],
      absent: ['claude', 'grok', 'opencode'],
      login: ['codex'],
      answers: ['', 'yes'],
    });
    expect(result.actions).toEqual(['login codex']);
    expect(result.code).toBe(0);
  });
  it('can install a desktop app and its prerequisite with one confirmation', async () => {
    const result = await scenario({
      mode: 'install',
      targets: ['herdr'],
      absent: ['hc', 'herdr'],
      answers: ['yes'],
    });
    expect(result.actions).toEqual(['manager install hc', 'manager install herdr']);
    expect(result.code).toBe(0);
  });
  it('supports partial updates and reports remaining manual steps', async () => {
    const result = await scenario({
      mode: 'update',
      targets: ['git', 'codex'],
      manual: ['git'],
      answers: ['yes'],
    });
    expect(result.actions).toEqual(['manager update codex']);
    expect(result.code).toBe(1);
  });
  it('keeps a working setup quiet', async () => {
    expect(await scenario({ absent: ['herdr', 'opencode'] })).toMatchObject({
      code: 0,
      prompts: [],
      actions: [],
    });
  });
  it('never mutates through doctor or without a terminal', async () => {
    for (const input of [
      { mode: 'doctor' },
      { mode: 'install', unattended: true },
      { mode: 'update', unattended: true },
    ] as const) {
      expect(await scenario({ ...input, absent: ['hc'], login: ['codex'] })).toMatchObject({
        code: 1,
        actions: [],
        prompts: [],
      });
    }
  });
  it('refuses by default and checks what the provider actually changed', async () => {
    expect(await scenario({ absent: ['hc'], answers: [''] })).toMatchObject({
      code: 3,
      actions: [],
    });
    expect(await scenario({ absent: ['hc'], answers: ['y'], fails: true })).toMatchObject({
      code: 1,
    });
    expect(await scenario({ absent: ['hc'], answers: ['y'], noChange: true })).toMatchObject({
      code: 1,
    });
    expect(await scenario({ login: ['codex'], answers: ['y'], noChange: true })).toMatchObject({
      code: 1,
    });
    expect(await scenario({ login: ['codex'], answers: ['n'] })).toMatchObject({
      code: 3,
      actions: [],
    });
  });
  it('does not reinstall a tool on a failed probe', async () => {
    expect(await scenario({ broken: ['codex'] })).toMatchObject({ code: 1, actions: [] });
  });
  it('installs missing tools in dependency order and only logs in selected harnesses', async () => {
    const result = await scenario({
      mode: 'install',
      absent: ['hc', 'herdr', 'grok'],
      login: ['grok'],
      answers: ['y'],
    });
    expect(result.actions).toEqual([
      'manager install hc',
      'manager install herdr',
      'manager install grok',
    ]);
    expect(result.code).toBe(0);
  });
  it('updates installed tools or just the named one', async () => {
    const absent: Tool[] = ['herdr', 'grok', 'opencode', 'claude'];
    const result = await scenario({ mode: 'update', absent, answers: ['y'] });
    expect(result.actions).toEqual([
      'manager update git',
      'manager update gh',
      'manager update hc',
      'manager update codex',
    ]);
    expect(await scenario({ mode: 'update', targets: ['codex'], answers: ['y'] })).toMatchObject({
      code: 0,
      actions: ['manager update codex'],
    });
  });
});
