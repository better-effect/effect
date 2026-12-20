import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { run as runOp } from '@better-effect/kernel';
import { isArray, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import { CORE_FIELDS, CORE_METHODS } from '../agent-director/src/core-decode.ts';
import { checkCore, coreGaps, MAX_NODES } from '../agent-director/src/contract-gaps.ts';
import { corePort } from '../agent-director/src/core.ts';
import { result, scriptedExec } from './support/agent-director/core-exec.ts';
import { KNOWN_PROGRAMS } from './support/agent-director/fixtures.ts';
import { valueOf } from './support/results.ts';

const FIXTURE = path.join(import.meta.dirname, 'support/agent-director/hc-openrpc.json');

function docOf(): unknown {
  const parsed: unknown = JSON.parse(readFileSync(FIXTURE, 'utf8'));
  return parsed;
}

function namesOf(doc: unknown): readonly string[] {
  const methods = propertyOf(doc, 'methods', isArray) ?? [];
  return methods.flatMap((method) => propertyOf(method, 'name', isString) ?? []);
}

describe('herdr-core contract: unit tests generated from this BDD description: Given the OpenRPC document of herdr-core 0.1.23 and the hello answer, When the contract check compares them with the methods and fields that the director uses, Then it reports each missing method and field, an unsupported generation, and stops a walk that is too deep', () => {
  it('[AD-HRC-30] the 0.1.23 fixture holds every method and field and speaks generation 1: no gap (valid)', () => {
    const doc = docOf();
    expect(coreGaps({ methods: namesOf(doc), generation: 1, doc })).toStrictEqual({
      methods: [],
      fields: [],
      generation: undefined,
    });
  });

  it('[AD-HRC-31] a doc without terminal.label reports that method, and a doc without the key turn reports that field (invalid)', () => {
    const doc = docOf();
    const methods = propertyOf(doc, 'methods', isArray) ?? [];
    const cut = {
      ...(isRecord(doc) ? doc : {}),
      methods: methods.filter(
        (method) => propertyOf(method, 'name', isString) !== 'terminal.label',
      ),
    };
    const gaps = coreGaps({ methods: namesOf(doc), generation: 1, doc: cut });
    expect(gaps.methods).toStrictEqual(['terminal.label']);
    expect(
      coreGaps({ methods: namesOf(doc), generation: 1, doc: { methods: [] } }).methods,
    ).toStrictEqual([...CORE_METHODS]);
    const without = { terminal: { turn: 1 } };
    expect(coreGaps({ methods: namesOf(doc), generation: 1, doc: without }).fields).not.toContain(
      'turn',
    );
    expect(coreGaps({ methods: namesOf(doc), generation: 1, doc: { name: 1 } }).fields).toContain(
      'turn',
    );
    expect(
      coreGaps({
        methods: namesOf(doc).filter((name) => name !== 'terminal.send'),
        generation: 1,
        doc,
      }).methods,
    ).toStrictEqual(['terminal.send']);
  });

  it('[AD-HRC-32] a hello generation of 2, or none, reports the generation (invalid)', () => {
    const doc = docOf();
    expect(coreGaps({ methods: namesOf(doc), generation: 2, doc }).generation).toBe(2);
    expect(coreGaps({ methods: namesOf(doc), generation: undefined, doc }).generation).toBe(0);
  });

  it('[AD-HRC-33] a doc that is not an object reports every method and field, and a doc larger than MAX_NODES stops the walk (exceptional)', () => {
    const gaps = coreGaps({ methods: [...CORE_METHODS], generation: 1, doc: 'nope' });
    expect(gaps.methods).toStrictEqual([...CORE_METHODS]);
    expect(gaps.fields).toStrictEqual([...CORE_FIELDS]);
    const wide = { late: { turn: 1 }, list: Array.from({ length: MAX_NODES + 10 }, () => 0) };
    expect(coreGaps({ methods: [...CORE_METHODS], generation: 1, doc: wide }).fields).toContain(
      'turn',
    );
  });

  it('[AD-HRC-34] checkCore reads hello and rpc.discover through the port and reports the gaps (valid)', async () => {
    const doc = docOf();
    const scripted = scriptedExec((sent) =>
      sent.method === 'hello'
        ? result({ methods: namesOf(doc), generation: 1, version: '0.1.23' })
        : result(doc),
    );
    const gaps = valueOf(
      await runOp(
        checkCore(corePort({ command: ['hc'], exec: scripted.exec, harnessOf: KNOWN_PROGRAMS })),
      ),
    );
    expect(gaps).toStrictEqual({ methods: [], fields: [], generation: undefined });
    expect(scripted.methods()).toStrictEqual(['hello', 'rpc.discover']);
  });
});
