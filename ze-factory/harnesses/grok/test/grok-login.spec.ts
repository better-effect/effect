import { describe, expect, it } from '@rstest/core';
import { fakeClock, op, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ExecError, LoginKind } from '@better-effect/zf-model';
import type { Exec, ExecOutput } from '@better-effect/zf-ports';
import { grokLoginKind, grokLoginOf } from '../src/grok.ts';

const LOGIN = 'You are logged in with grok.com.';
const NOTICE = 'Hooks loaded with 1 error. See /hooks or grok inspect.';

function execOf(texts: readonly string[]): { exec: Exec; calls: () => number } {
  let calls = 0;
  const exec: Exec = (): Op<ExecOutput, ExecError> =>
    op<{ errors: ExecError }>('fake-grok')(async () => {
      const stdout = texts[Math.min(calls, texts.length - 1)] ?? '';
      calls += 1;
      return Promise.resolve({ code: 0, stdout, stderr: '' });
    });
  return { exec, calls: () => calls };
}

async function ask(exec: Exec): Promise<LoginKind> {
  const clock = fakeClock({ now: 0, sleep: 'virtual' });
  const pending = run(grokLoginOf(exec), {}, { clock });
  for (let index = 0; index < 20; index += 1) await clock.advance(1000);
  const result = await pending;
  return result.kind === 'ok' ? result.value : panic(new Error(`no value: ${result.kind}`));
}

describe('grok login read: unit tests generated from this BDD description: Given the output of grok models, When the director reads the kind of the login, Then the login line counts also after a notice line, an API key line gives api-key, an output with neither is unknown, and an unknown answer is asked again up to three times before the harness is left out', () => {
  it('[GKL-01] the login line gives subscription, also after a notice line and blank lines (valid)', () => {
    expect(grokLoginKind(`${LOGIN}\n\nAvailable models:\n`)).toBe('subscription');
    expect(grokLoginKind(`${NOTICE}\n\n${LOGIN}\n`)).toBe('subscription');
  });

  it('[GKL-02] an API key line gives api-key, and an output with no login line or no text is unknown (invalid, exceptional)', () => {
    expect(grokLoginKind('Using the API key of XAI_API_KEY.\n')).toBe('api-key');
    expect(grokLoginKind(`${NOTICE}\nAvailable models:\n`)).toBe('unknown');
    expect(grokLoginKind('')).toBe('unknown');
  });

  it('[GKL-03] an unknown answer is asked again, and the second answer with the login line is taken (valid)', async () => {
    const fake = execOf(['network error', `${LOGIN}\n`]);
    expect(await ask(fake.exec)).toBe('subscription');
    expect(fake.calls()).toBe(2);
  });

  it('[GKL-04] three unknown answers give unknown after exactly three tries (exceptional)', async () => {
    const fake = execOf(['network error']);
    expect(await ask(fake.exec)).toBe('unknown');
    expect(fake.calls()).toBe(3);
  });
});
