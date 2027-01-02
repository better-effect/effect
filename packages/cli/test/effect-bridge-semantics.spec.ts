import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { causeOf, panic, run } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { DEFAULT_BRIDGE_FILE, generateBridge } from '../src/bridge.ts';
import { STAND_IN_NAMES, writeOldEffectStandIn } from './support/old-effect-stand-in.ts';
import {
  cleanupProjects,
  FIXTURE_TSCONFIG,
  linkWorkspace,
  makeProject,
  projectInfo,
  realPorts,
} from './support/project.ts';

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

afterAll(cleanupProjects);

async function bridgeFixture(major: 3 | 4, importStyle: 'packages' | 'kit' = 'packages') {
  const dir = await makeProject({ 'package.json': '{"type":"module"}' });
  await writeOldEffectStandIn(dir, major);
  await linkWorkspace(dir, ['core', 'kernel', ...(importStyle === 'kit' ? ['kit'] : [])]);
  const generated = await run(
    generateBridge(
      await projectInfo(dir, { importStyle }),
      { major },
      {
        exec: {
          run: async () => {
            await Promise.resolve();
            return { code: 0, stdout: '', stderr: '' };
          },
        },
        git: {
          isClean: async () => {
            await Promise.resolve();
            return true;
          },
          headSha: async () => {
            await Promise.resolve();
            return 'head';
          },
        },
        fs: realPorts.fs,
      },
    ),
  );
  if (generated.kind !== 'ok') panic(causeOf(generated));
  return dir;
}

function runProbe(dir: string, source: string): string {
  const path = join(dir, 'probe.mjs');
  const write = spawnSync(
    process.execPath,
    ['-e', `require('node:fs').writeFileSync(${JSON.stringify(path)}, ${JSON.stringify(source)})`],
    { encoding: 'utf8' },
  );
  expect(write.status).toBe(0);
  const child = spawnSync(process.execPath, ['--conditions=@better-effect/source', path], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 120_000,
  });
  expect(child.status).toBe(0);
  return child.stdout;
}

const VALUE_PROBE = `
import assert from 'node:assert/strict';
import { op } from '@better-effect/core';
import { Effect } from 'effect';
import { effectFromOp } from './${DEFAULT_BRIDGE_FILE}';
const value = { value: 42 };
const effect = effectFromOp(op('effect')(async () => value));
const exit = await Effect.runPromiseExit(effect);
assert.equal(exit._tag, 'Success');
assert.equal(exit.value, value);
process.stdout.write('ok');
`;

describe('cli/effect-bridge-semantics', () => {
  it.each([3, 4] as const)(
    '[EBR-14] effectFromOp carries an ok value for major %s',
    async (major) => {
      const dir = await bridgeFixture(major);
      expect(runProbe(dir, VALUE_PROBE)).toBe('ok');
    },
  );

  it.each([3, 4] as const)(
    '[EBR-300-1] effectFromOp preserves typed failures and defects for major %s',
    async (major) => {
      const dir = await bridgeFixture(major);
      const typedReader =
        major === 3
          ? 'Cause.failures(failureExit.cause)[0]'
          : 'failureExit.cause.reasons.find((reason) => Cause.isFailReason(reason))?.error';
      const diedReader =
        major === 3
          ? 'Cause.defects(defectExit.cause)[0]'
          : 'defectExit.cause.reasons.find((reason) => Cause.isDieReason(reason))?.defect';
      expect(
        runProbe(
          dir,
          [
            `import assert from 'node:assert/strict';`,
            `import { op } from '@better-effect/core';`,
            `import { Cause, Effect } from 'effect';`,
            `import { effectFromOp } from './${DEFAULT_BRIDGE_FILE}';`,
            `const failure = new Error('typed');`,
            `const failing = op('failure')(async (ctx) => ctx.fail(failure));`,
            `const failureExit = await Effect.runPromiseExit(effectFromOp(failing, {}));`,
            `assert.equal(failureExit._tag, 'Failure');`,
            `assert.equal(${typedReader}, failure);`,
            `const defect = new Error('defect');`,
            `const dying = op('defect')(async () => { throw defect; });`,
            `const defectExit = await Effect.runPromiseExit(effectFromOp(dying, {}));`,
            `assert.equal(defectExit._tag, 'Failure');`,
            `assert.equal(${diedReader}, defect);`,
            `process.stdout.write('ok');`,
          ].join('\n'),
        ),
      ).toBe('ok');
    },
  );

  it.each([3, 4] as const)(
    '[EBR-15] a typed failure keeps its error object for major %s',
    async (major) => {
      const dir = await bridgeFixture(major);
      const output = runProbe(
        dir,
        `import assert from 'node:assert/strict';\nimport { Effect } from 'effect';\nimport { opFromEffect } from './${DEFAULT_BRIDGE_FILE}';\nconst error = new Error('typed');\nconst result = await opFromEffect(Effect.fail(error), { errors: [Error] })({}, undefined);\nassert.equal(result.kind, 'failure');\nassert.equal(result.error, error);\nprocess.stdout.write('ok');`,
      );
      expect(output).toBe('ok');
    },
  );

  it.each([3, 4] as const)(
    '[EBR-16] a defect keeps its original error for major %s',
    async (major) => {
      const dir = await bridgeFixture(major);
      expect(
        runProbe(
          dir,
          `import assert from 'node:assert/strict';\nimport { Effect } from 'effect';\nimport { opFromEffect } from './${DEFAULT_BRIDGE_FILE}';\nconst defect = new Error('defect');\nconst result = await opFromEffect(Effect.die(defect), { errors: [] })({}, undefined);\nassert.equal(result.kind, 'defect');\nassert.equal(result.defect, defect);\nprocess.stdout.write('ok');`,
        ),
      ).toBe('ok');
    },
  );

  it.each([3, 4] as const)(
    '[EBR-17] an aborted operation becomes an interruption for major %s',
    async (major) => {
      const dir = await bridgeFixture(major);
      const interrupted =
        major === 3
          ? 'Cause.isInterrupted(exit.cause)'
          : 'exit.cause.reasons.some((reason) => Cause.isInterruptReason(reason))';
      expect(
        runProbe(
          dir,
          [
            `import assert from 'node:assert/strict';`,
            `import { op } from '@better-effect/core';`,
            `import { Cause, Effect } from 'effect';`,
            `import { effectFromOp } from './${DEFAULT_BRIDGE_FILE}';`,
            `const controller = new AbortController();`,
            `let started;`,
            `const running = new Promise((resolve) => { started = resolve; });`,
            `let reason;`,
            `const waiting = op('abort')(async ({ signal }) => {`,
            `  started();`,
            `  await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));`,
            `  reason = signal.reason;`,
            `  throw signal.reason;`,
            `});`,
            `const pending = Effect.runPromiseExit(effectFromOp(waiting, {}), { signal: controller.signal });`,
            `await running;`,
            `controller.abort('stop');`,
            `const exit = await pending;`,
            `assert.equal(exit._tag, 'Failure');`,
            `assert.equal(reason, 'stop');`,
            `assert.equal(${interrupted}, true);`,
            `process.stdout.write('ok');`,
          ].join('\n'),
        ),
      ).toBe('ok');
    },
  );

  it.each([3, 4] as const)(
    '[EBR-18] caller interruption aborts the op and waits for its finalizer for major %s',
    async (major) => {
      const dir = await bridgeFixture(major);
      expect(
        runProbe(
          dir,
          [
            `import assert from 'node:assert/strict';`,
            `import { op } from '@better-effect/core';`,
            `import { Effect } from 'effect';`,
            `import { effectFromOp } from './${DEFAULT_BRIDGE_FILE}';`,
            `let done = false;`,
            `let started;`,
            `const running = new Promise((resolve) => { started = resolve; });`,
            `const waiting = op('wait')(async ({ signal }) => {`,
            `  started();`,
            `  await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));`,
            `  await new Promise((resolve) => setTimeout(resolve, 5));`,
            `  done = true;`,
            `  throw signal.reason;`,
            `});`,
            `const controller = new AbortController();`,
            `const pending = Effect.runPromiseExit(effectFromOp(waiting, {}), { signal: controller.signal });`,
            `await running;`,
            `controller.abort('stop');`,
            `await pending;`,
            `assert.equal(done, true);`,
            `process.stdout.write('ok');`,
          ].join('\n'),
        ),
      ).toBe('ok');
    },
  );

  it.each([3, 4] as const)(
    '[EBR-19] opFromEffect carries a successful value for major %s',
    async (major) => {
      const dir = await bridgeFixture(major);
      expect(
        runProbe(
          dir,
          `import assert from 'node:assert/strict';\nimport { Effect } from 'effect';\nimport { opFromEffect } from './${DEFAULT_BRIDGE_FILE}';\nconst result = await opFromEffect(Effect.succeed(42), { errors: [] })({}, undefined);\nassert.deepStrictEqual(result, { kind: 'ok', value: 42 });\nprocess.stdout.write('ok');`,
        ),
      ).toBe('ok');
    },
  );

  it.each([3, 4] as const)(
    '[EBR-20] a listed failure is returned as a typed failure for major %s',
    async (major) => {
      const dir = await bridgeFixture(major);
      expect(
        runProbe(
          dir,
          `import assert from 'node:assert/strict';\nimport { Effect } from 'effect';\nimport { opFromEffect } from './${DEFAULT_BRIDGE_FILE}';\nconst error = new TypeError('listed');\nconst result = await opFromEffect(Effect.fail(error), { errors: [TypeError] })({}, undefined);\nassert.equal(result.kind, 'failure');\nassert.equal(result.error, error);\nprocess.stdout.write('ok');`,
        ),
      ).toBe('ok');
    },
  );

  it.each([3, 4] as const)(
    '[EBR-21] an unlisted failure becomes a defect for major %s',
    async (major) => {
      const dir = await bridgeFixture(major);
      expect(
        runProbe(
          dir,
          `import assert from 'node:assert/strict';\nimport { Effect } from 'effect';\nimport { opFromEffect } from './${DEFAULT_BRIDGE_FILE}';\nconst error = new Error('unlisted');\nconst result = await opFromEffect(Effect.fail(error), { errors: [] })({}, undefined);\nassert.equal(result.kind, 'defect');\nassert.equal(result.defect, error);\nprocess.stdout.write('ok');`,
        ),
      ).toBe('ok');
    },
  );

  it.each([3, 4] as const)(
    '[EBR-22] [regression] a defect remains a defect for major %s',
    async (major) => {
      const dir = await bridgeFixture(major);
      expect(
        runProbe(
          dir,
          [
            `import assert from 'node:assert/strict';`,
            `import { Effect } from 'effect';`,
            `import { opFromEffect } from './${DEFAULT_BRIDGE_FILE}';`,
            `const result = await opFromEffect(Effect.die('broken'), { errors: [] })(`,
            `  {},`,
            `  undefined,`,
            `);`,
            `assert.deepStrictEqual(result, { kind: 'defect', defect: 'broken' });`,
            `process.stdout.write('ok');`,
          ].join('\n'),
        ),
      ).toBe('ok');
    },
  );

  it.each([3, 4] as const)(
    '[EBR-23] [regression] aborting an op interrupts the effect and waits for it for major %s',
    async (major) => {
      const dir = await bridgeFixture(major);
      const callback = STAND_IN_NAMES[major].callback;
      expect(
        runProbe(
          dir,
          [
            `import assert from 'node:assert/strict';`,
            `import { Effect } from 'effect';`,
            `import { opFromEffect } from './${DEFAULT_BRIDGE_FILE}';`,
            `const controller = new AbortController();`,
            `let interrupted = false;`,
            `let finalized = false;`,
            `let markReady;`,
            `const ready = new Promise((resolve) => {`,
            `  markReady = resolve;`,
            `});`,
            `const effect = Effect[${JSON.stringify(callback)}]((resume, signal) => {`,
            `  signal.addEventListener(`,
            `    'abort',`,
            `    () => {`,
            `      interrupted = true;`,
            `      resume(Effect.interrupt);`,
            `    },`,
            `    { once: true },`,
            `  );`,
            `  markReady();`,
            `  return Effect[${JSON.stringify(callback)}]((finish) => {`,
            `    setTimeout(() => {`,
            `      finalized = true;`,
            `      finish(Effect.succeed(undefined));`,
            `    }, 5);`,
            `  });`,
            `});`,
            `const pending = opFromEffect(effect, { errors: [] })(`,
            `  {},`,
            `  { signal: controller.signal },`,
            `);`,
            `await ready;`,
            `controller.abort('stop');`,
            `assert.equal(interrupted, true);`,
            `const result = await pending;`,
            `assert.equal(result.kind, 'aborted');`,
            `assert.equal(finalized, true);`,
            `process.stdout.write('ok');`,
          ].join('\n'),
        ),
      ).toBe('ok');
    },
  );

  it.each([3, 4] as const)(
    '[EBR-24] the generated bridge uses the documented names for major %s',
    async (major) => {
      const dir = await bridgeFixture(major);
      const names = STAND_IN_NAMES[major];
      const fromOp = [names.callback, names.succeed, names.fail, names.die, names.interrupt].map(
        (name) => `Effect.${name}`,
      );
      const fromEffect = [
        `Effect.${names.runPromiseExit}`,
        `Exit.${names.exitReader}`,
        `Cause.${names.failReader}`,
        `Cause.${names.dieReader}`,
        `Cause.${names.interruptReader}`,
      ];
      const output = runProbe(
        dir,
        [
          `import assert from 'node:assert/strict';`,
          `import { op } from '@better-effect/core';`,
          `import { calls, compound, reads } from 'effect';`,
          `import { effectFromOp, opFromEffect } from './${DEFAULT_BRIDGE_FILE}';`,
          `const fromOp = new Set();`,
          `const fromEffect = new Set();`,
          `const take = (into, source = calls) => { for (const name of source) into.add(name); source.length = 0; };`,
          `calls.length = 0;`,
          `const outcomes = [`,
          `  op('ok')(async () => 1),`,
          `  op('failure')(async (ctx) => ctx.fail(new Error('failure'))),`,
          `  op('defect')(async () => { throw new Error('defect'); }),`,
          `];`,
          `for (const target of outcomes) { await effectFromOp(target, {}).run({}); }`,
          `const aborter = new AbortController();`,
          `let started;`,
          `const running = new Promise((resolve) => { started = resolve; });`,
          `const waiting = op('aborted')(async ({ signal }) => {`,
          `  started();`,
          `  await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));`,
          `  throw signal.reason;`,
          `});`,
          `const abortedRun = effectFromOp(waiting, {}).run({ signal: aborter.signal });`,
          `await running;`,
          `aborter.abort('stop');`,
          `await abortedRun;`,
          `take(fromOp);`,
          `take(fromOp, reads);`,
          `const error = new Error('listed');`,
          `const success = { run: async () => ({ _tag: 'Success', value: 1 }) };`,
          `const causes = [[{ _tag: 'Fail', error }], [{ _tag: 'Die', defect: error }], [{ _tag: 'Fail', error }, { _tag: 'Die', defect: error }, { _tag: 'Interrupt' }]];`,
          `for (const effect of [success, ...causes.map((reasons) => compound(reasons))]) {`,
          `  const controller = new AbortController();`,
          `  const pending = opFromEffect(effect, { errors: [Error] })({}, { signal: controller.signal });`,
          `  setTimeout(() => controller.abort('stop'), 0);`,
          `  await pending;`,
          `}`,
          `take(fromEffect);`,
          `const expectedFromOp = ${JSON.stringify(fromOp)};`,
          `const expectedFromEffect = ${JSON.stringify(fromEffect)};`,
          `for (const name of expectedFromOp) assert.equal(fromOp.has(name), true, name);`,
          `for (const name of expectedFromEffect) assert.equal(fromEffect.has(name), true, name);`,
          `assert.deepStrictEqual([...new Set([...fromOp, ...fromEffect])].sort(), [...expectedFromOp, ...expectedFromEffect].sort());`,
          `process.stdout.write('ok');`,
        ].join('\n'),
      );
      expect(output).toBe('ok');
    },
  );

  it.each([
    { major: 3 as const, style: 'packages' as const },
    { major: 3 as const, style: 'kit' as const },
    { major: 4 as const, style: 'packages' as const },
    { major: 4 as const, style: 'kit' as const },
  ])(
    '[EBR-25] the generated bridge typechecks for major $major and $style imports',
    async ({ major, style }) => {
      const dir = await bridgeFixture(major, style);
      const result = spawnSync(
        process.execPath,
        [tscPath, '--noEmit', '-p', 'tsconfig.json', '--pretty', 'false'],
        {
          cwd: dir,
          encoding: 'utf8',
          input: undefined,
          env: { ...process.env },
          timeout: 120_000,
        },
      );
      expect(result.status).toBe(0);
      expect(FIXTURE_TSCONFIG).toContain('strict');
    },
  );

  it.each([3, 4] as const)(
    '[EBR-41] a defect precedes a listed failure and preserves it in errors for major %s',
    async (major) => {
      const dir = await bridgeFixture(major);
      expect(
        runProbe(
          dir,
          `import assert from 'node:assert/strict';\nimport { compound } from 'effect';\nimport { opFromEffect } from './${DEFAULT_BRIDGE_FILE}';\nconst defect = new Error('first defect');\nconst failure = new Error('listed failure');\nconst result = await opFromEffect(compound([{ _tag: 'Die', defect }, { _tag: 'Fail', error: failure }]), { errors: [Error] })({}, undefined);\nassert.deepStrictEqual(result, { kind: 'defect', defect, errors: [failure] });\nprocess.stdout.write('ok');`,
        ),
      ).toBe('ok');
    },
  );

  it.each([3, 4] as const)(
    '[EBR-42] a listed failure precedes interruption and preserves the abort reason for major %s',
    async (major) => {
      const dir = await bridgeFixture(major);
      expect(
        runProbe(
          dir,
          `import assert from 'node:assert/strict';\nimport { compound } from 'effect';\nimport { opFromEffect } from './${DEFAULT_BRIDGE_FILE}';\nconst failure = new Error('listed failure');\nconst stopReason = new Error('stop');\nconst controller = new AbortController();\nconst pending = opFromEffect(compound([{ _tag: 'Fail', error: failure }, { _tag: 'Interrupt' }]), { errors: [Error] })({}, { signal: controller.signal });\nsetTimeout(() => controller.abort(stopReason), 0);\nconst result = await pending;\nassert.deepStrictEqual(result, { kind: 'failure', error: failure, errors: [stopReason] });\nprocess.stdout.write('ok');`,
        ),
      ).toBe('ok');
    },
  );

  it.each([3, 4] as const)(
    '[EBR-43] a defect precedes interruption and preserves the abort reason for major %s',
    async (major) => {
      const dir = await bridgeFixture(major);
      expect(
        runProbe(
          dir,
          `import assert from 'node:assert/strict';\nimport { compound } from 'effect';\nimport { opFromEffect } from './${DEFAULT_BRIDGE_FILE}';\nconst defect = new Error('defect');\nconst stopReason = new Error('stop');\nconst controller = new AbortController();\nconst pending = opFromEffect(compound([{ _tag: 'Die', defect }, { _tag: 'Interrupt' }]), { errors: [] })({}, { signal: controller.signal });\nsetTimeout(() => controller.abort(stopReason), 0);\nconst result = await pending;\nassert.deepStrictEqual(result, { kind: 'defect', defect, errors: [stopReason] });\nprocess.stdout.write('ok');`,
        ),
      ).toBe('ok');
    },
  );

  it.each([3, 4] as const)(
    '[EBR-44] the first of two listed failures is primary and the second is preserved for major %s',
    async (major) => {
      const dir = await bridgeFixture(major);
      expect(
        runProbe(
          dir,
          `import assert from 'node:assert/strict';\nimport { compound } from 'effect';\nimport { opFromEffect } from './${DEFAULT_BRIDGE_FILE}';\nconst first = new Error('first');\nconst second = new Error('second');\nconst result = await opFromEffect(compound([{ _tag: 'Fail', error: first }, { _tag: 'Fail', error: second }]), { errors: [Error] })({}, undefined);\nassert.deepStrictEqual(result, { kind: 'failure', error: first, errors: [second] });\nprocess.stdout.write('ok');`,
        ),
      ).toBe('ok');
    },
  );

  it.each([3, 4] as const)(
    '[EBR-45] an unlisted failure is a defect and preserves a listed failure for major %s',
    async (major) => {
      const dir = await bridgeFixture(major);
      expect(
        runProbe(
          dir,
          `import assert from 'node:assert/strict';\nimport { compound } from 'effect';\nimport { opFromEffect } from './${DEFAULT_BRIDGE_FILE}';\nconst listed = new TypeError('listed');\nconst unlisted = new Error('unlisted');\nconst result = await opFromEffect(compound([{ _tag: 'Fail', error: listed }, { _tag: 'Fail', error: unlisted }]), { errors: [TypeError] })({}, undefined);\nassert.deepStrictEqual(result, { kind: 'defect', defect: unlisted, errors: [listed] });\nprocess.stdout.write('ok');`,
        ),
      ).toBe('ok');
    },
  );

  it.each([3, 4] as const)(
    '[EBR-46] defects, typed failures and interruption keep precedence and cause order for major %s',
    async (major) => {
      const dir = await bridgeFixture(major);
      expect(
        runProbe(
          dir,
          `import assert from 'node:assert/strict';\nimport { compound } from 'effect';\nimport { opFromEffect } from './${DEFAULT_BRIDGE_FILE}';\nconst firstDefect = new Error('first defect');\nconst secondDefect = new Error('second defect');\nconst failure = new TypeError('listed');\nconst stopReason = new Error('stop');\nconst controller = new AbortController();\nconst pending = opFromEffect(compound([{ _tag: 'Die', defect: firstDefect }, { _tag: 'Die', defect: secondDefect }, { _tag: 'Fail', error: failure }, { _tag: 'Interrupt' }]), { errors: [TypeError] })({}, { signal: controller.signal });\nsetTimeout(() => controller.abort(stopReason), 0);\nconst result = await pending;\nassert.deepStrictEqual(result, { kind: 'defect', defect: firstDefect, errors: [secondDefect, failure, stopReason] });\nprocess.stdout.write('ok');`,
        ),
      ).toBe('ok');
    },
  );

  it.each([3, 4] as const)(
    '[EBR-47] a single interruption or defect has no errors field for major %s',
    async (major) => {
      const dir = await bridgeFixture(major);
      expect(
        runProbe(
          dir,
          `import assert from 'node:assert/strict';\nimport { compound } from 'effect';\nimport { opFromEffect } from './${DEFAULT_BRIDGE_FILE}';\nconst stopReason = new Error('stop');\nconst controller = new AbortController();\nconst pending = opFromEffect(compound([{ _tag: 'Interrupt' }]), { errors: [] })({}, { signal: controller.signal });\nsetTimeout(() => controller.abort(stopReason), 0);\nconst interrupted = await pending;\nassert.equal(interrupted.kind, 'aborted');\nassert.equal('errors' in interrupted, false);\nconst defect = new Error('single defect');\nconst died = await opFromEffect(compound([{ _tag: 'Die', defect }]), { errors: [] })({}, undefined);\nassert.deepStrictEqual(died, { kind: 'defect', defect });\nprocess.stdout.write('ok');`,
        ),
      ).toBe('ok');
    },
  );
});
