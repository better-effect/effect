import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { fakeHarness } from '@better-effect/zf-harness-contract/testkit';
import type { HarnessFactory } from '@better-effect/zf-harness-contract';
import {
  CheckFailed,
  Declined,
  DirectorRunning,
  instanceIDOf,
  StateError,
  UsageError,
} from '@better-effect/zf-model';
import type { DeniedVariables } from '@better-effect/zf-model';
import type { Exec, ExecInput } from '@better-effect/zf-ports';
import { HARNESSES, probeHost } from '@better-effect/zf-registry';
import { fakeClock, ok, run } from '@better-effect/kernel';
import { makeLog } from '@better-effect/zf-state';
import type { TrackerInput } from '@better-effect/zf-tracker-github';
import { pluginsOf, selectFactories } from '../src/cli-harnesses.ts';
import { ContributeExit, reportOf } from '../src/exit-report.ts';
import { gitInputOf, mainCloneIn } from '../src/git-wiring.ts';
import { NO_SCRATCH } from '../src/main-runtime.ts';
import {
  appPartOf,
  boardInputOf,
  hostInputOf,
  lineOf,
  phaseOne,
  toExit,
  withLogin,
  trackerInputOf,
} from '../src/main-wiring.ts';

const PI_DENIED: DeniedVariables = { names: ['PI_SESSION'], prefixes: ['PI_'] };
const OWL_DENIED: DeniedVariables = { names: ['OWL_HOME'], prefixes: ['OWL_'] };
const REAL_EXEC: Exec = probeHost().exec;

interface Trace {
  readonly events: string[];
  readonly factory: (id: string, denied: DeniedVariables) => HarnessFactory;
}

function traceOf(real: () => Exec | undefined): Trace {
  const events: string[] = [];
  return {
    events,
    factory: (id, denied) => (host) => {
      events.push(`${id}:${host.exec === real() ? 'real' : 'probe'}`);
      return fakeHarness(id, { denied });
    },
  };
}

function summaryOf(denied: DeniedVariables): string {
  return `exec:${denied.names.join(',')}|${denied.prefixes.join(',')}`;
}

describe('main wiring: unit tests generated from this BDD description: Given the registered harness factories and a recording exec builder, When the entry runs its first phase and a later phase builds the plugins with the real host, Then every factory is built with the probe host before the exec is built once with the union of the denied variables, the plugins are built with the real host after that (ZFC-05), a config subset keeps the order of the config and a name that is not registered is a usage error that builds nothing (ZFC-06), a factory that runs a command or reads a file while it is built stops the entry with its id before any exec is built (ZFC-07), and each error of the flow maps to its exit code and its line (ZFC-08)', () => {
  it('[ZFC-05] the exec is built with the union of the denied lists after the probe builds and before the real builds (valid)', () => {
    const trace = traceOf(() => REAL_EXEC);
    const pi = trace.factory('pi', PI_DENIED);
    const owl = trace.factory('owl', OWL_DENIED);
    const phase = phaseOne({
      factories: [pi, owl],
      base: {},
      buildExec: (_base, input) => {
        trace.events.push(summaryOf(input.denied));
        return REAL_EXEC;
      },
    });
    expect(trace.events).toStrictEqual([
      'pi:probe',
      'owl:probe',
      'exec:PI_SESSION,OWL_HOME|PI_,OWL_',
    ]);
    expect(phase.kind === 'ok' ? phase.value.ids : []).toStrictEqual(['pi', 'owl']);
    expect(phase.kind === 'ok' ? phase.value.exec : undefined).toBe(REAL_EXEC);
    const real = probeHost();
    const plugins = pluginsOf(
      { exec: REAL_EXEC, env: {}, userHome: '/home/octo', readText: real.readText },
      [],
      [pi, owl],
    );
    expect(plugins.map((plugin) => plugin.id)).toStrictEqual(['pi', 'owl']);
    expect(trace.events.slice(3)).toStrictEqual(['pi:real', 'owl:real']);
  });

  it('[ZFC-05] the base environment reaches the exec builder unchanged and no factory means no denied variable (valid)', () => {
    const seen: { readonly base: unknown; readonly denied: DeniedVariables }[] = [];
    const phase = phaseOne({
      factories: [],
      base: { PATH: '/bin' },
      buildExec: (base, input) => {
        seen.push({ base, denied: input.denied });
        return REAL_EXEC;
      },
    });
    expect(seen).toStrictEqual([{ base: { PATH: '/bin' }, denied: { names: [], prefixes: [] } }]);
    expect(phase.kind === 'ok' ? phase.value.ids : ['none']).toStrictEqual([]);
  });

  it('[ZFC-06] a subset keeps the order of the config, no subset keeps the registry, and a name that is not registered builds nothing (valid, invalid)', () => {
    const trace = traceOf(() => undefined);
    const pi = trace.factory('pi', PI_DENIED);
    const owl = trace.factory('owl', OWL_DENIED);
    const all = [pi, owl];
    const kept = selectFactories(all, undefined);
    expect(kept.kind === 'ok' ? kept.value : []).toBe(all);
    const reordered = selectFactories(all, ['owl', 'pi']);
    expect(reordered.kind === 'ok' ? reordered.value : []).toStrictEqual([owl, pi]);
    const single = selectFactories(all, ['owl']);
    expect(single.kind === 'ok' ? single.value : []).toStrictEqual([owl]);
    trace.events.length = 0;
    const unknown = selectFactories(HARNESSES, ['pi']);
    expect(unknown.kind).toBe('failure');
    const error = unknown.kind === 'failure' ? unknown.error : undefined;
    expect(error).toBeInstanceOf(UsageError);
    expect(error?.message).toBe('harnesses names pi, which is not registered');
    expect(error === undefined ? 0 : toExit(error).code).toBe(2);
    expect(trace.events).toStrictEqual([]);
  });

  it('[ZFC-06] the first unregistered name of a list is the one that is reported (invalid)', () => {
    const found = selectFactories(HARNESSES, ['claude', 'ghost', 'phantom']);
    expect(found.kind === 'failure' ? found.error.message : 'ok').toBe(
      'harnesses names ghost, which is not registered',
    );
    expect(selectFactories([], ['claude']).kind).toBe('failure');
    expect(selectFactories([], []).kind).toBe('ok');
  });

  it('[ZFC-07] a factory that runs a command while it is built stops the entry with its id and no exec is built (exceptional)', () => {
    const builds: string[] = [];
    const running: HarnessFactory = (host) => {
      host.exec({ command: 'pi', args: ['--version'], timeout: 1 });
      return fakeHarness('pi');
    };
    const phase = phaseOne({
      factories: [running, () => fakeHarness('owl')],
      base: {},
      buildExec: () => {
        builds.push('exec');
        return REAL_EXEC;
      },
    });
    expect(builds).toStrictEqual([]);
    expect(phase.kind).toBe('failure');
    const error = phase.kind === 'failure' ? phase.error : undefined;
    expect(error).toBeInstanceOf(ContributeExit);
    expect(error?.code).toBe(1);
    expect(error?.line).toBe('contribute: harness pi runs a command while it is built');
  });

  it('[ZFC-07] a factory that reads a file while it is built is reported too, and two offenders are both named (exceptional)', () => {
    const reading: HarnessFactory = (host) => {
      host.readText('/home/octo/.pi/config');
      return fakeHarness('pi');
    };
    const running: HarnessFactory = (host) => {
      host.exec({ command: 'owl', args: [], timeout: 1 });
      return fakeHarness('owl');
    };
    const phase = phaseOne({ factories: [reading, running], base: {}, buildExec: () => REAL_EXEC });
    expect(phase.kind === 'failure' ? phase.error.line : 'ok').toBe(
      'contribute: harness pi, owl runs a command while it is built',
    );
  });

  it('[ZFC-08] each error of the flow has its exit code and its line, and the scratch folder name is fixed (valid, invalid, exceptional)', () => {
    expect(toExit(new UsageError({ message: 'bad flag' }))).toMatchObject({
      code: 2,
      line: 'contribute: bad flag',
    });
    expect(
      toExit(new CheckFailed({ message: 'git: dirty', check: 'git', fix: 'commit the files' })),
    ).toMatchObject({ code: 1, line: 'contribute: git: dirty. Fix: commit the files' });
    expect(toExit(new Declined({ message: 'no' }))).toMatchObject({ code: 3, line: '' });
    expect(
      toExit(new StateError({ message: 'unreadable', file: 'state.json', problems: [] })),
    ).toMatchObject({ code: 4, line: 'contribute: unreadable' });
    expect(
      toExit(new DirectorRunning({ message: 'an agent-director already runs', pid: 7 })),
    ).toMatchObject({ code: 5, line: 'contribute: an agent-director already runs' });
    expect(lineOf(new Declined({ message: 'x' }))).toBe('');
    expect(NO_SCRATCH).toBe('scratch');
  });
});

describe('main wiring of the trusted logins: unit tests generated from this BDD description: Given the home, the main clone, the exec and the trusted logins of the config, When the start builds the input of the tracker and of the pick board, Then both inputs carry the trusted logins unchanged, the tracker input names the ETag file in the home, and the rest of the input keeps its present values', () => {
  it('[ZFC-10] trackerInputOf puts the trusted logins of the config into the tracker input (valid)', () => {
    const remoteRefs: TrackerInput['remoteRefs'] = () => async () => Promise.resolve(ok([]));
    const input = trackerInputOf(
      { home: '/home/octo/.better-effect', remoteRefs, exec: REAL_EXEC },
      'octo/repo',
      ['octo-bot', 'dev2'],
    );
    expect(input).toStrictEqual({
      repository: 'octo/repo',
      trustedLogins: ['octo-bot', 'dev2'],
      command: ['gh'],
      remoteRefs,
      bodyFolder: '/home/octo/.better-effect/bodies',
      etagFile: '/home/octo/.better-effect/gh-etags.json',
      exec: REAL_EXEC,
    });
    expect(
      trackerInputOf({ home: '/h', remoteRefs, exec: REAL_EXEC }, 'a/b', []).trustedLogins,
    ).toStrictEqual([]);
  });

  it('[ZFC-11] boardInputOf puts the trusted logins into the board input (valid)', () => {
    expect(boardInputOf({ GH_TOKEN: 'abc' }, 'octo/repo', ['octo-bot'])).toStrictEqual({
      repository: 'octo/repo',
      env: { GH_TOKEN: 'abc' },
      trustedLogins: ['octo-bot'],
    });
    expect(boardInputOf({}, 'octo/repo', []).trustedLogins).toStrictEqual([]);
    const token = () => async () => Promise.resolve(ok('own'));
    const named = { named: () => true, token };
    expect(boardInputOf({}, 'octo/repo', [], named).token).toBe(token);
    expect('token' in boardInputOf({}, 'octo/repo', [], { ...named, named: () => false })).toBe(
      false,
    );
    const read = (rereadLeftBlockers?: boolean): unknown =>
      boardInputOf({}, 'octo/repo', [], undefined, {
        callSeconds: 60,
        ...(rereadLeftBlockers === undefined ? {} : { rereadLeftBlockers }),
      }).details;
    expect([read(true), read(false), read()]).toStrictEqual([
      { rereadLeftBlockers: true },
      undefined,
      undefined,
    ]);
  });

  it('[ZFC-12] the git input of a start names the repository network and the base environment (valid)', () => {
    const base = { PATH: '/bin', GH_TOKEN: undefined };
    expect(
      gitInputOf({ mainClone: '/work/effect', exec: REAL_EXEC, env: base }, 'octo/repo'),
    ).toStrictEqual({
      mainClone: '/work/effect',
      exec: REAL_EXEC,
      env: base,
      network: { kind: 'repository', repository: 'octo/repo' },
    });
  });

  it('[ZFC-17] the default branch that the start read is passed into the git input (valid)', () => {
    const base = { PATH: '/bin', GH_TOKEN: undefined };
    const input = gitInputOf(
      { mainClone: '/work/effect', exec: REAL_EXEC, env: base },
      'octo/repo',
      undefined,
      'trunk',
    );
    expect(input.defaultBranch).toBe('trunk');
    expect(input.network).toStrictEqual({ kind: 'repository', repository: 'octo/repo' });
  });

  it('[ZFC-18] a default branch that was not read, or an empty one, leaves the git input without it (invalid, exceptional)', () => {
    const parts = { mainClone: '/work/effect', exec: REAL_EXEC, env: { PATH: '/bin' } };
    expect('defaultBranch' in gitInputOf(parts, 'octo/repo')).toBe(false);
    expect('defaultBranch' in gitInputOf(parts, 'octo/repo', undefined, undefined)).toBe(false);
    expect('defaultBranch' in gitInputOf(parts, 'octo/repo', undefined, '')).toBe(false);
  });

  it('[ZFC-12b] the main clone is found with the hardened base environment: the path and the home stay, a token and a repository variable go (valid, invalid)', async () => {
    const seen: ExecInput[] = [];
    const recording: Exec = (input) => async () => {
      seen.push(input);
      return Promise.resolve(ok({ code: 0, stdout: '/work/effect/.git\n', stderr: '' }));
    };
    const base = { PATH: '/bin', HOME: '/home/octo', GH_TOKEN: 'secret', GIT_DIR: '/evil' };
    const found = await run(mainCloneIn({ exec: recording, env: base })('/work/effect/sub'));
    expect(found).toStrictEqual(ok('/work/effect'));
    const env = seen[0]?.env ?? {};
    expect(env['PATH']).toBe('/bin');
    expect(env['HOME']).toBe('/home/octo');
    expect(env['GH_TOKEN']).toBeUndefined();
    expect(env['GIT_DIR']).toBeUndefined();
    expect(env['LC_ALL']).toBe('C');
  });

  it('[ZFC-13] the host input carries the instance of the home, the same for a relative and an absolute spelling (valid, exceptional)', () => {
    const parts = { command: ['hc'], exec: REAL_EXEC, harnessOf: () => undefined };
    const absolute = hostInputOf(parts, '/home/octo/.agent-director');
    expect(absolute).toStrictEqual({
      ...parts,
      instance: instanceIDOf('/home/octo/.agent-director'),
    });
    expect(hostInputOf(parts, 'state/home').instance).toBe(
      instanceIDOf(path.resolve('state/home')),
    );
    expect(hostInputOf(parts, '/data/other').instance).not.toBe(absolute.instance);
  });

  const reportRig = (quiet: boolean) => {
    const written: string[] = [];
    const printed: string[] = [];
    const log = makeLog({
      append: (line) => async () => {
        written.push(line);
        return Promise.resolve(ok(undefined));
      },
      clock: fakeClock({ now: Date.parse('2026-12-22T10:00:00Z') }),
      out: (line) => printed.push(`out ${line}`),
      err: (line) => printed.push(`err ${line}`),
      quiet: () => quiet,
    });
    return { written, printed, log, report: reportOf(log.warn) };
  };

  it('[ZFC-14] the last error line of a failed run is printed, and after SIGHUP it goes to the event log as a console event and nowhere else (valid, exceptional)', async () => {
    const loud = reportRig(false);
    loud.report({
      kind: 'failure',
      error: new ContributeExit({ code: 4, line: 'contribute: FAIL x' }),
    });
    await run(loud.log.flush());
    expect(loud.printed).toStrictEqual(['err contribute: FAIL x']);
    expect(loud.written).toStrictEqual([]);
    const quiet = reportRig(true);
    quiet.report({ kind: 'defect', defect: new Error('boom') });
    await run(quiet.log.flush());
    expect(quiet.printed).toStrictEqual([]);
    expect(quiet.written).toHaveLength(1);
    expect(JSON.parse(quiet.written[0] ?? '')).toMatchObject({
      event: 'console',
      detail: { stream: 'err', text: 'contribute: fault: Error: boom' },
    });
  });

  it('[ZFC-15] a failure with no line and a value say nothing (invalid)', async () => {
    const rig = reportRig(true);
    rig.report({ kind: 'failure', error: new ContributeExit({ code: 3, line: '' }) });
    rig.report({ kind: 'ok', value: 0 });
    await run(rig.log.flush());
    expect(rig.written).toStrictEqual([]);
    expect(rig.printed).toStrictEqual([]);
  });

  it('[ZFC-16] a factory of the run gets the logins of the config and the login of the runner, in that order, and an empty login adds nothing (valid, invalid)', () => {
    const seen: (readonly [string, readonly string[]])[] = [];
    const make = (repository: string, logins: readonly string[]): string => {
      seen.push([repository, logins]);
      return repository;
    };
    expect(withLogin(make, 'Runner')('o/r', ['bot'])).toBe('o/r');
    withLogin(make, '')('o/r', ['bot']);
    withLogin(make, 'Runner')('o/r', []);
    expect(seen).toStrictEqual([
      ['o/r', ['bot', 'Runner']],
      ['o/r', ['bot']],
      ['o/r', ['Runner']],
    ]);
  });

  it('[ZFC-17] the tracker gets the user side only with an App, the map of the bots also without one, and nothing with no map (valid, invalid)', () => {
    const actsFor = { 'runner-app[bot]': 'octo' };
    const actor = (): string => 'octo';
    const part = (map: typeof actsFor | Record<string, never>, rotates: boolean): unknown =>
      appPartOf({ actor, actsFor: () => map, rotates: () => rotates }, REAL_EXEC);
    expect(part(actsFor, true)).toStrictEqual({ actsFor, app: { userExec: REAL_EXEC, actor } });
    expect(part(actsFor, false)).toStrictEqual({ actsFor });
    expect(part({}, false)).toStrictEqual({});
    const login = {
      named: () => false,
      token: () => async () => Promise.resolve(ok('t')),
      actsFor: () => actsFor,
    };
    expect(boardInputOf({}, 'o/r', [], login)).toStrictEqual({
      repository: 'o/r',
      env: {},
      trustedLogins: [],
      actsFor,
    });
  });
});
