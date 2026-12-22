import { PassThrough } from 'node:stream';
import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run as runOp } from '@better-effect/kernel';
import { terminalPrompter } from '../src/airlocks/terminal.ts';
import { PromptError } from '@better-effect/zf-model';

function streams(): {
  readonly input: PassThrough;
  readonly output: PassThrough;
  text: () => string;
} {
  const input = new PassThrough();
  const output = new PassThrough();
  const written: string[] = [];
  output.on('data', (chunk: Buffer) => {
    written.push(chunk.toString('utf8'));
  });
  return { input, output, text: () => written.join('') };
}

describe('terminal: unit tests generated from this BDD description: Given input and output streams, When a question is asked, Then the typed line or a PromptError comes back', () => {
  it('[ADTM-01] a typed line comes back as the answer and the question is written', async () => {
    const io = streams();
    io.input.write('yes\nsecond\n');
    const prompter = terminalPrompter(io);
    const first = await runOp(prompter.ask('Go?'));
    const second = await runOp(prompter.ask('Again?'));
    expect(first).toStrictEqual({ kind: 'ok', value: 'yes' });
    expect(second).toStrictEqual({ kind: 'ok', value: 'second' });
    expect(io.text()).toBe('Go? Again? ');
  });

  it('[ADTM-02] say writes the line and a newline to the output', () => {
    const io = streams();
    terminalPrompter(io).say('contribute: ready');
    expect(io.text()).toBe('contribute: ready\n');
  });

  it('[ADTM-03] an ended input fails the question with a PromptError', async () => {
    const io = streams();
    io.input.end();
    const result = await runOp(terminalPrompter(io).ask('Go?'));
    if (result.kind !== 'failure') return unreachable(`expected a failure, got ${result.kind}`);
    expect(result.error).toBeInstanceOf(PromptError);
    expect(result.error.message).toBe('input ended');
    return undefined;
  });

  it('[ADTM-04] piped lines answer the questions in order, and the question after the last line fails with a PromptError (valid, exceptional)', async () => {
    const io = streams();
    io.input.write('one\ntwo\n');
    io.input.end();
    const prompter = terminalPrompter(io);
    const first = await runOp(prompter.ask('A?'));
    const second = await runOp(prompter.ask('B?'));
    const third = await runOp(prompter.ask('C?'));
    expect(first).toStrictEqual({ kind: 'ok', value: 'one' });
    expect(second).toStrictEqual({ kind: 'ok', value: 'two' });
    if (third.kind !== 'failure') return unreachable(`expected a failure, got ${third.kind}`);
    expect(third.error.message).toBe('input ended');
    expect(io.text()).toBe('A? B? C? ');
    return undefined;
  });
});
