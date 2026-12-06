import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { MAX_SYNC_DEPTH, invoke } from '../src/internal/invoke.ts';
import { err, ok } from '../src/result.ts';
import type { Result } from '../src/result.ts';
import type { RunContext } from '../src/types.ts';

interface Deps {
  readonly tag: string;
}

interface Rejecting {
  readonly name: string;
  readonly reason: Error;
  readonly body: (deps: Deps) => Promise<Result<never, never>>;
}

const DEFECT = new Error('defect');
const ABORT_REASON = new Error('aborted');
const THROWN = new Error('thrown');

const REJECTING: readonly Rejecting[] = [
  {
    name: 'a defect result',
    reason: DEFECT,
    body: () => Promise.resolve({ kind: 'defect', defect: DEFECT }),
  },
  {
    name: 'an aborted result',
    reason: ABORT_REASON,
    body: () => Promise.resolve({ kind: 'aborted', reason: ABORT_REASON }),
  },
  {
    name: 'a synchronous throw',
    reason: THROWN,
    body: () => {
      throw THROWN;
    },
  },
];

function invokeDeclaration(): ts.FunctionDeclaration {
  const text = readFileSync(new URL('../src/internal/invoke.ts', import.meta.url), 'utf8');
  const source = ts.createSourceFile('invoke.ts', text, ts.ScriptTarget.Latest, true);
  const found = source.statements.find(
    (statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) &&
      statement.name?.text === 'invoke' &&
      (ts.getCombinedModifierFlags(statement) & ts.ModifierFlags.Export) !== 0,
  );
  if (found === undefined) {
    throw new Error('the exported function invoke is missing from the source');
  }
  return found;
}

function recording<A, E>(result: Result<A, E>) {
  const seen: { deps: Deps; ctx: RunContext | undefined }[] = [];
  const body = (deps: Deps, ctx?: RunContext): Promise<Result<A, E>> => {
    seen.push({ deps, ctx });
    return Promise.resolve(result);
  };
  return { body, seen };
}

describe('kernel/invoke', () => {
  it('[new] invoke carries the @internal tag', () => {
    const tagNames = ts.getJSDocTags(invokeDeclaration()).map((tag) => tag.tagName.text);
    expect(tagNames).toContain('internal');
  });

  it('[new] invoke takes op, deps and ctx', () => {
    const names = invokeDeclaration().parameters.map((parameter) =>
      ts.isIdentifier(parameter.name) ? parameter.name.text : '',
    );
    expect(names).toStrictEqual(['op', 'deps', 'ctx']);
  });

  it('[new] invoke and MAX_SYNC_DEPTH are exported by the internal entry and not by the root', async () => {
    const internal = Object.keys(await import('../src/internal/index.ts'));
    const root = Object.keys(await import('../src/index.ts'));
    expect(internal).toStrictEqual(expect.arrayContaining(['MAX_SYNC_DEPTH', 'invoke']));
    expect(internal).not.toContain('pass');
    expect(
      root.filter((name) => ['MAX_SYNC_DEPTH', 'invoke', 'pass'].includes(name)),
    ).toStrictEqual([]);
  });

  it('[regression] the op receives the very same deps and ctx objects', async () => {
    const deps: Deps = { tag: 'deps' };
    const ctx: RunContext = { attempt: 2, detachGraceMs: 5, random: () => 0.5 };
    const { body, seen } = recording(ok(1));
    await invoke(body, deps, ctx);
    expect(seen).toHaveLength(1);
    expect(Object.is(seen[0]?.deps, deps)).toBe(true);
    expect(Object.is(seen[0]?.ctx, ctx)).toBe(true);
  });

  it('[regression] an ok or failure result comes back as the same data', async () => {
    const deps: Deps = { tag: 'deps' };
    const success = ok('value');
    const failure = err(new Error('typed'));
    expect(await invoke(recording(success).body, deps, undefined)).toBe(success);
    expect(await invoke(recording(failure).body, deps, undefined)).toBe(failure);
  });

  it.each(REJECTING)('[regression] $name rejects with the very same value', async (row) => {
    await expect(invoke(row.body, { tag: 'deps' }, undefined)).rejects.toBe(row.reason);
  });

  it('[regression] more than MAX_SYNC_DEPTH nested calls end with the innermost value', async () => {
    let nested: (deps: Deps) => Promise<Result<string, never>> = () =>
      Promise.resolve(ok('innermost'));
    for (let level = 0; level < MAX_SYNC_DEPTH * 20; level += 1) {
      const inner = nested;
      nested = (deps) => invoke(inner, deps, undefined);
    }
    const result = await invoke(nested, { tag: 'deps' }, undefined);
    expect(result).toStrictEqual(ok('innermost'));
  });
});
