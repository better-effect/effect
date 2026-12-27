import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { planRedFormGate } from '../src/gate-red-form.ts';
import { setup } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';

const SHA = 'e'.repeat(40);
const LOGIC = 'red-scope: src/a.ts:5 holds logic in a RED stub.';
const UNREAD =
  'RED scope (DL-423): the approved red-files list was not read: GITHUB_TOKEN is missing';

async function formOf(output: NonNullable<NonNullable<Setup['rules']>[number]['output']>) {
  const rules = [{ match: ['node', '--conditions=@better-effect/source', 'red-scope.ts'], output }];
  const made = setup({ rules, env: { GITHUB_TOKEN: 'secret' } });
  const out = await run(planRedFormGate(made.deps, made.input, SHA));
  return { step: out.kind === 'ok' ? out.value : undefined, made };
}

describe('the RED form of a plan at the red-scope tool: unit tests generated from this BDD description: Given a commit that holds the RED part of a plan, When the runner runs the red-scope tool on it, Then the tool gets no token and runs in the main clone (PRG-01), each stub that the tool refuses is one finding (PRG-02), a file outside the scope is no finding because no plan is approved yet (PRG-03), and a tool that does not run is a note (PRG-04)', () => {
  it('[PRG-01] a form that the tool takes passes, and the call has the commit last and no token (valid)', async () => {
    const { step, made } = await formOf({ code: 0, stdout: 'all files are in scope' });
    expect(step).toStrictEqual({ kind: 'ok' });
    const call = made.exec.calls.at(-1);
    expect(call?.args.at(-1)).toBe(SHA);
    expect(call?.cwd).toBe(made.input.mainClone);
    expect(call?.env?.['GITHUB_TOKEN']).toBe('');
  });

  it('[PRG-02] each line of a stub with logic is a finding of the plan gate (invalid)', async () => {
    const { step } = await formOf({ code: 1, stdout: `${LOGIC}\nFix: x\n${LOGIC}` });
    expect(step).toMatchObject({ kind: 'follow-up', gate: 'plan-base' });
    const findings = step?.kind === 'follow-up' ? step.findings : [];
    expect(findings).toHaveLength(2);
    expect(findings[0]?.what).toBe(
      'The planned RED form does not pass: src/a.ts:5 holds logic in a RED stub.',
    );
  });

  it('[PRG-03] a file outside the scope with a list that was not read is no finding (invalid)', async () => {
    const stdout = `${UNREAD}\nRED scope (Q42, Q43): files outside RED scope since abc:\na.json`;
    expect((await formOf({ code: 1, stdout })).step).toStrictEqual({ kind: 'ok' });
  });

  it('[PRG-04] a tool that does not start is a note and never stops the plan (exceptional)', async () => {
    const rules = [
      {
        match: ['node', '--conditions=@better-effect/source', 'red-scope.ts'],
        error: 'not-installed' as const,
      },
    ];
    const made = setup({ rules });
    const out = await run(planRedFormGate(made.deps, made.input, SHA));
    expect(out).toMatchObject({ kind: 'ok', value: { kind: 'ok' } });
    expect(JSON.stringify(out)).toContain('plan-red-form: not checked');
  });
});
