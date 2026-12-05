import { describe, expect, it } from '@rstest/core';
import { asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import type { HandleMatcher } from '../../src/kit/handles.ts';
import { nodeOf, parse } from '../support/parse.ts';

interface Binding {
  readonly declarator: NodeRecord;
  readonly id: NodeRecord;
}

type AcquiredBindings = (declaration: NodeRecord, matcher: HandleMatcher) => readonly Binding[];

const isAcquiredBindings = (value: unknown): value is AcquiredBindings =>
  typeof value === 'function';

async function loadAcquiredBindings(): Promise<AcquiredBindings> {
  const specifier = new URL('../../src/kit/handles.ts', import.meta.url).pathname;
  const loaded = (await import(specifier)) as Readonly<Record<string, unknown>>;
  const found: unknown = Reflect.get(loaded, 'acquiredBindings');
  if (!isAcquiredBindings(found)) throw new Error('src/kit/handles.ts exports no acquiredBindings');
  return found;
}

function callsOpen(init: unknown): boolean {
  if (typeof init !== 'object' || init === null) return false;
  const callee: unknown = Reflect.get(init, 'callee');
  return typeof callee === 'object' && callee !== null && Reflect.get(callee, 'name') === 'open';
}

const opens: HandleMatcher = {
  acquisitionKind: (init) => (callsOpen(init) ? 'resource' : undefined),
  isAcquisition: callsOpen,
};

function declarationOf(source: string): NodeRecord {
  return asRecord(nodeOf(parse(source), 'VariableDeclaration'));
}

describe('acquiredBindings', () => {
  it('[AB-01] only the declarator that the matcher accepts comes back', async () => {
    const acquiredBindings = await loadAcquiredBindings();
    const parsed = parse('const first = open(), second = other();');
    const declaration = asRecord(nodeOf(parsed, 'VariableDeclaration'));
    const found = acquiredBindings(declaration, opens);
    expect(found).toHaveLength(1);
    const declarator = asRecord(nodeOf(parsed, 'VariableDeclarator', 'first = open()'));
    expect(found[0]?.declarator).toBe(declarator);
    expect(found[0]?.id).toBe(declarator['id']);
  });

  it('[AB-02] a pattern and a record without declarators give nothing', async () => {
    const acquiredBindings = await loadAcquiredBindings();
    expect(acquiredBindings(declarationOf('const { a } = open();'), opens)).toStrictEqual([]);
    expect(acquiredBindings({ type: 'VariableDeclaration', kind: 'const' }, opens)).toStrictEqual(
      [],
    );
  });

  it('[AB-03] an error of the matcher reaches the caller', async () => {
    const acquiredBindings = await loadAcquiredBindings();
    const failure = new Error('matcher failed');
    const refuse = (): never => {
      throw failure;
    };
    const broken: HandleMatcher = { acquisitionKind: refuse, isAcquisition: refuse };
    expect(() => acquiredBindings(declarationOf('const first = open();'), broken)).toThrow(failure);
  });
});
