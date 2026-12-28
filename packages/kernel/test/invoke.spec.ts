import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { MAX_SYNC_DEPTH, invoke } from '../src/internal/invoke.ts';
import { panic } from '../src/panic.ts';
import { err, ok } from '../src/result.ts';
import type { Result } from '../src/result.ts';
import type { Op, RunContext } from '../src/types.ts';
import { parsedSource } from './support/erased-op-spellings.ts';
import { asOp } from './support/call.ts';
import { throwNow } from './support/ops.ts';
import { abortController } from './support/abort-controller.ts';

interface Rejecting {
  readonly name: string;
  readonly reason: Error;
  readonly body: Op<never, never, { readonly tag: string }>;
}

const DEFECT = new Error('defect');
const ABORT_REASON = new Error('aborted');
const THROWN = new Error('thrown');

const REJECTING: readonly Rejecting[] = [
  {
    name: 'a defect result',
    reason: DEFECT,
    body: asOp(async () => Promise.resolve({ kind: 'defect', defect: DEFECT })),
  },
  {
    name: 'an aborted result',
    reason: ABORT_REASON,
    body: asOp(async () => Promise.resolve({ kind: 'aborted', reason: ABORT_REASON })),
  },
  {
    name: 'a synchronous throw',
    reason: THROWN,
    body: asOp(() => panic(THROWN)),
  },
];

function isFunctionStatement(statement: ts.Statement): statement is ts.FunctionDeclaration {
  return statement.kind === ts.SyntaxKind.FunctionDeclaration;
}

function invokeDeclaration(): ts.FunctionDeclaration {
  const text = readFileSync(new URL('../src/internal/invoke.ts', import.meta.url), 'utf8');
  const source = parsedSource('invoke.ts', text);
  const found = source.statements.find(
    (statement): statement is ts.FunctionDeclaration =>
      isFunctionStatement(statement) &&
      statement.name?.text === 'invoke' &&
      (ts.getCombinedModifierFlags(statement) & ts.ModifierFlags.Export) !== 0,
  );
  if (found === undefined) {
    return panic(new Error('the exported function invoke is missing from the source'));
  }
  return found;
}

function recording<A, E>(result: Result<A, E>) {
  const seen: unknown[] = [];
  const body = asOp<A, E, { readonly tag: string }>(async (options) => {
    seen.push(options);
    return Promise.resolve(result);
  });
  return { body, seen };
}

describe('kernel/invoke', () => {
  it('[new] invoke takes op, deps and ctx', () => {
    const names = invokeDeclaration().parameters.map((parameter) =>
      parameter.name.kind === ts.SyntaxKind.Identifier ? parameter.name.text : '',
    );
    expect(names).toEqual(['op', 'deps', 'ctx']);
  });

  it('[KI-01] invoke carries the internal tag in its doc block @DL-210', () => {
    const tags = ts.getJSDocTags(invokeDeclaration()).map((tag) => tag.tagName.text);
    expect(tags).toContain('internal');
  });

  it('[new] invoke and MAX_SYNC_DEPTH are exported by the internal entry and not by the root', async () => {
    const internal = Object.keys(await import('../src/internal/index.ts'));
    const root = Object.keys(await import('../src/index.ts'));
    expect(internal).toEqual(expect.arrayContaining(['MAX_SYNC_DEPTH', 'invoke']));
    expect(internal).not.toContain('pass');
    expect(root.filter((name) => ['MAX_SYNC_DEPTH', 'invoke', 'pass'].includes(name))).toEqual([]);
  });

  it("the op receives the caller's call object when it already holds those deps, and a fresh object with those deps otherwise", async () => {
    const deps = { tag: 'deps' };
    const controller = abortController();
    const ctx: RunContext = {
      attempt: 2,
      detachGraceMs: 5,
      random: () => 0.5,
      signal: controller.signal,
    };
    const { body, seen } = recording(ok(1));
    const options = { ...ctx, deps };
    await invoke(body, deps, options);
    await invoke(body, deps, ctx);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(options);
    expect(seen[1]).not.toBe(ctx);
    expect(seen[1]).toMatchObject({ deps, signal: ctx.signal, attempt: 2 });
  });

  it('[regression] an ok or failure result comes back as the same data', async () => {
    const deps = { tag: 'deps' };
    const success = ok('value');
    const failure = err(new Error('typed'));
    expect(await invoke(recording(success).body, deps, undefined)).toBe(success);
    expect(await invoke(recording(failure).body, deps, undefined)).toBe(failure);
  });

  for (const row of REJECTING) {
    it(`[regression] ${row.name} rejects with the very same value`, async () => {
      await expect(invoke(row.body, { tag: 'deps' }, undefined)).rejects.toBe(row.reason);
    });
  }

  it('[regression] more than MAX_SYNC_DEPTH nested calls end with the innermost value', async () => {
    let nested = asOp<string>(async () => Promise.resolve(ok('innermost')));
    for (let level = 0; level < MAX_SYNC_DEPTH * 20; level += 1) {
      const inner = nested;
      nested = asOp(async (options) => invoke(inner, options?.deps ?? { tag: 'deps' }, options));
    }
    const result = await invoke(nested, { tag: 'deps' }, undefined);
    expect(result).toEqual(ok('innermost'));
  });

  it('[PC-053:01] invoke reads deps once without a has trap', async () => {
    const deps = { tag: 'deps' };
    let reads = 0;
    const options = new Proxy(
      { deps, attempt: 1 },
      {
        has: () => {
          return throwNow(new Error('has trap'));
        },
        get(_target, key) {
          if (key === 'deps') reads += 1;
          if (key === 'deps') return deps;
          if (key === 'attempt') return 1;
          return undefined;
        },
      },
    );
    const body = asOp(async () => Promise.resolve(ok(1)));
    expect(await invoke(body, deps, options)).toEqual(ok(1));
    expect(reads).toBe(1);
  });
});
