import { describe, expect, it } from '@rstest/core';
import type { HarnessName } from '../src/polish.ts';
import { HARNESS_PROGRAM } from '../src/polish/launchers.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import { choosePolish } from '../src/upgrade/polish-choice.ts';
import { realPorts } from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

const NOTICE = (name: HarnessName): string =>
  `better-effect upgrade: polish loop on: ${name} (${HARNESS_PROGRAM[name]}) runs headless after the deterministic pass and may edit source files`;
const OFF_AUTO = 'No AI harness found in PATH; the polish loop is off.';

interface Probe {
  readonly ports: Ports;
  readonly calls: readonly string[];
}

function probe(installed: readonly string[]): Probe {
  const calls: string[] = [];
  const ports: Ports = {
    ...realPorts,
    fs: {
      ...realPorts.fs,
      exists: async (path) => (installed.includes(path) ? true : await realPorts.fs.exists(path)),
    },
    exec: {
      run: async (program: string): Promise<ExecResult> => {
        calls.push(program);
        return Promise.resolve({ code: 0, stdout: '', stderr: '' });
      },
    },
  };
  return { ports, calls };
}

describe('choosePolish', () => {
  it('[PO-03] auto takes the first installed harness of PATH and starts no process', async () => {
    const { ports, calls } = probe(['/h2/codex']);
    const chosen = await promiseOfOp(choosePolish('auto', ports, { PATH: '/h1:/h2' }));
    expect(chosen.options.polish?.harness.name).toBe('codex');
    expect(chosen.options.polishUnavailable).toBeUndefined();
    expect(chosen.line).toBe(NOTICE('codex'));
    expect(calls).toStrictEqual([]);
  });

  it('[PO-03] an installed named harness gives its notice', async () => {
    const { ports, calls } = probe(['/h1/cursor-agent']);
    const chosen = await promiseOfOp(choosePolish('cursor', ports, { PATH: '/h1' }));
    expect(chosen.options.polish?.harness.name).toBe('cursor');
    expect(chosen.line).toBe(NOTICE('cursor'));
    expect(calls).toStrictEqual([]);
  });

  it('[PO-04] a missing named harness reports why the loop is off', async () => {
    const chosen = await promiseOfOp(choosePolish('claude-code', probe([]).ports, { PATH: '/h1' }));
    const off = 'AI harness claude-code (claude) not found in PATH; the polish loop is off.';
    expect(chosen.options.polishUnavailable).toBe(off);
    expect(chosen.options.polish).toBeUndefined();
    expect(chosen.line).toBe(off);
  });

  it('[PO-04] auto with an empty or missing PATH reports that nothing was found', async () => {
    for (const env of [{ PATH: '/h1' }, {}]) {
      const chosen = await promiseOfOp(choosePolish('auto', probe([]).ports, env));
      expect(chosen.options.polishUnavailable, JSON.stringify(env)).toBe(OFF_AUTO);
      expect(chosen.line).toBe(OFF_AUTO);
    }
  });

  it('[PO-04] no missing harness starts a process', async () => {
    const missingNamed = probe([]);
    await promiseOfOp(choosePolish('gemini', missingNamed.ports, { PATH: '/h1' }));
    const missingAuto = probe([]);
    await promiseOfOp(choosePolish('auto', missingAuto.ports, {}));
    expect([...missingNamed.calls, ...missingAuto.calls]).toStrictEqual([]);
  });
});
