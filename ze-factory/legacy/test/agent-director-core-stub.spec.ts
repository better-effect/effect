import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run as runOp } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { execOf } from '../agent-director/src/airlocks/exec.ts';
import { corePort } from '../agent-director/src/core.ts';
import type { CorePort } from '../agent-director/src/ports.ts';
import { hcStubCommand } from './support/agent-director/hc-stub.ts';
import type { StubScript } from './support/agent-director/hc-stub.ts';
import { KNOWN_PROGRAMS, sampleOrder } from './support/agent-director/fixtures.ts';
import { valueOf } from './support/results.ts';

const LIMIT = 10_000;
const ENV_LINE = "export A='1' && printf 'ad-env-%s-%s\\n' ok s1-n0nce";

function failureCode<A>(result: Result<A, { readonly code: string }>): string {
  return result.kind === 'failure' ? result.error.code : `not a failure: ${result.kind}`;
}

describe('herdr-core stub: unit tests generated from this BDD description: Given the herdr-core double that answers JSON-RPC lines on stdin, When the herdr-core adapter drives it, Then it answers as herdr-core would, keeps its state between calls and can echo the typed lines on the screen', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-core-stub-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const driven = (script?: StubScript): { readonly port: CorePort; readonly stateFile: string } => {
    const stateFile = path.join(folder, 'state.json');
    const scriptFile = script === undefined ? undefined : path.join(folder, 'script.json');
    if (scriptFile !== undefined) writeFileSync(scriptFile, JSON.stringify(script));
    const stub = hcStubCommand(stateFile, scriptFile);
    const exec = execOf({ ...process.env, ...stub.env });
    return {
      port: corePort({ command: stub.command, exec, harnessOf: KNOWN_PROGRAMS, timeout: LIMIT }),
      stateFile,
    };
  };

  const opened = async (port: CorePort, name = 's1'): Promise<void> => {
    valueOf(await runOp(port.open({ name, cwd: '/repo', shell: 'zsh', where: `${name} model` })));
  };

  it('[AD-HRC-40] the stub answers terminal.run, then name_taken for a second live run with the name (valid, invalid)', async () => {
    const { port } = driven();
    const place = valueOf(
      await runOp(port.open({ name: 's1', cwd: '/r', shell: 'zsh', where: 'w' })),
    );
    expect(place).toStrictEqual({ name: 's1', address: 't1' });
    expect(
      failureCode(await runOp(port.open({ name: 's1', cwd: '/r', shell: 'zsh', where: 'w' }))),
    ).toBe('name_taken');
    const rows = valueOf(await runOp(port.terminals()));
    expect(rows.map((row) => [row.name, row.ours])).toStrictEqual([['s1', true]]);
    expect(valueOf(await runOp(port.agent('s1')))).toBeUndefined();
    expect(valueOf(await runOp(port.foreground('s1')))).toStrictEqual(['zsh']);
  });

  it('[AD-HRC-41] a send of a claude line to the shell makes claude the foreground with status idle and the double model on the screen, and ctrl+c twice puts the shell back (valid)', async () => {
    const { port } = driven({ s1: { statuses: ['working', 'idle'], screen: 'busy' } });
    await opened(port);
    valueOf(await runOp(port.send('s1', ENV_LINE)));
    expect(valueOf(await runOp(port.read('s1')))).toBe('ad-env-ok-s1-n0nce\n');
    valueOf(await runOp(port.send('s1', "'claude' '--model' 'claude-sonnet-5-5'")));
    expect(valueOf(await runOp(port.agent('s1')))).toMatchObject({
      kind: 'claude',
      status: 'idle',
    });
    expect(valueOf(await runOp(port.read('s1')))).toBe('core-double model claude-sonnet-5-5\n');
    valueOf(await runOp(port.send('s1', 'do the work')));
    expect(valueOf(await runOp(port.agent('s1')))?.status).toBe('working');
    expect(valueOf(await runOp(port.agent('s1')))?.status).toBe('idle');
    expect(valueOf(await runOp(port.agent('s1')))?.turn).toBe(1);
    expect(valueOf(await runOp(port.read('s1')))).toBe('busy');
    valueOf(await runOp(port.keys('s1', ['ctrl+c', 'ctrl+c'])));
    expect(valueOf(await runOp(port.agent('s1')))).toBeUndefined();
    expect(valueOf(await runOp(port.foreground('s1')))).toStrictEqual(['zsh']);
  });

  it('[AD-HRC-42] an unknown method gives the JSON-RPC error -32601 and a missing terminal gives not_found (exceptional)', async () => {
    const stub = hcStubCommand(path.join(folder, 'state.json'));
    const exec = execOf({ ...process.env, ...stub.env });
    const [program = '', ...words] = stub.command;
    const output = valueOf(
      await runOp(
        exec({
          command: program,
          args: words,
          stdin: '{"jsonrpc":"2.0","id":7,"method":"bogus.thing"}\n',
          timeout: LIMIT,
        }),
      ),
    );
    expect(output.code).toBe(0);
    expect(JSON.parse(output.stdout)).toStrictEqual({
      id: 7,
      jsonrpc: '2.0',
      error: { code: -32601, message: 'no method bogus.thing', data: { kind: 'method_not_found' } },
    });
    const { port } = driven();
    expect(failureCode(await runOp(port.keys('nope', ['esc'])))).toBe('not_found');
    expect(valueOf(await runOp(port.agent('nope')))).toBeUndefined();
    expect(valueOf(await runOp(port.version()))).toBe('0.0.0-stub');
    expect(valueOf(await runOp(port.answers()))).toBe(true);
    expect(valueOf(await runOp(port.coreID()))).toBe('stub-core-1');
  });

  it('[AD-HRC-43] a scripted not-ready dialog leaves the harness blocked with the dialog on the screen until enter (valid)', async () => {
    const { port } = driven({
      s1: { statuses: [], notReady: { screen: 'Do you trust this folder? (enter)' } },
    });
    await opened(port);
    valueOf(await runOp(port.send('s1', "'claude' '--model' 'm'")));
    expect(valueOf(await runOp(port.agent('s1')))?.status).toBe('blocked');
    expect(failureCode(await runOp(port.send('s1', 'go')))).toBe('blocked');
    expect(valueOf(await runOp(port.read('s1')))).toBe('Do you trust this folder? (enter)');
    valueOf(await runOp(port.keys('s1', ['enter'])));
    expect(valueOf(await runOp(port.agent('s1')))?.status).toBe('idle');
  });

  it('[AD-HRC-44] the scripted result file is written when the last status is reached, and a clear command resets the screen (valid)', async () => {
    const resultFile = path.join(folder, 'result.json');
    const { port, stateFile } = driven({
      s1: { statuses: ['working', 'idle'], result: { path: resultFile, text: '{"ok":1}' } },
    });
    await opened(port);
    valueOf(await runOp(port.send('s1', "'codex' '--model' 'gpt'")));
    valueOf(await runOp(port.send('s1', 'work')));
    valueOf(await runOp(port.agent('s1')));
    expect(existsSync(resultFile)).toBe(false);
    valueOf(await runOp(port.agent('s1')));
    expect(readFileSync(resultFile, 'utf8')).toBe('{"ok":1}');
    valueOf(await runOp(port.send('s1', '/clear')));
    expect(valueOf(await runOp(port.read('s1')))).toBe('core-double model gpt\n');
    expect(readFileSync(stateFile, 'utf8')).toContain('"text":"/clear"');
    valueOf(await runOp(port.label('s1', { 'ad-summary': 'busy' })));
    expect(readFileSync(stateFile, 'utf8')).toContain('"ad-summary":"busy"');
  });

  it('[AD-HRC-45] a scripted model double reads the work order named in the line and writes the result and its body (valid)', async () => {
    const { port } = driven({ s1: { statuses: ['working', 'idle'], modelDouble: 'handoff' } });
    const runDir = path.join(folder, 'run-1');
    mkdirSync(runDir);
    writeFileSync(
      path.join(runDir, 'work-order.json'),
      JSON.stringify(sampleOrder({ runId: 'run-1', runDir })),
    );
    await opened(port);
    valueOf(await runOp(port.send('s1', "'claude' '--model' 'm'")));
    valueOf(await runOp(port.send('s1', `read the file ${runDir}/work-order.md`)));
    const result: unknown = JSON.parse(readFileSync(path.join(runDir, 'result.json'), 'utf8'));
    expect(result).toMatchObject({ runId: 'run-1', outcome: 'handed-off' });
    expect(readFileSync(path.join(runDir, 'bodies/0.md'), 'utf8')).toContain('PLAN READY');
    valueOf(await runOp(port.send('s1', `read the file ${folder}/nowhere/work-order.md`)));
    expect(existsSync(path.join(folder, 'nowhere', 'result.json'))).toBe(false);
  });

  it('[AD-HRC-46] a stub that echoes the typed line leaves the quoted harness line on the screen of the started harness, and a stub that does not echo draws the double model (valid)', async () => {
    const line = "'codex' '--no-daemon' '-m' 'gpt-6-luna'";
    const echoing = driven({ s1: { statuses: [], echoTyped: true } });
    await opened(echoing.port);
    valueOf(await runOp(echoing.port.send('s1', ENV_LINE)));
    valueOf(await runOp(echoing.port.send('s1', "echo 'plain'")));
    expect(valueOf(await runOp(echoing.port.read('s1')))).toBe(
      "ad-env-ok-s1-n0nce\necho 'plain'\n",
    );
    valueOf(await runOp(echoing.port.send('s1', line)));
    expect(valueOf(await runOp(echoing.port.agent('s1')))?.kind).toBe('codex');
    expect(valueOf(await runOp(echoing.port.read('s1')))).toBe(
      `ad-env-ok-s1-n0nce\necho 'plain'\n${line}\n`,
    );
    const silent = driven({ s2: { statuses: [] } });
    await opened(silent.port, 's2');
    valueOf(await runOp(silent.port.send('s2', line)));
    expect(valueOf(await runOp(silent.port.read('s2')))).toBe('core-double model gpt-6-luna\n');
  });
});
