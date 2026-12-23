import { PassThrough } from 'node:stream';
import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run as runOp } from '@better-effect/kernel';
import { terminalPrompter } from '../src/airlocks/terminal.ts';
import { PromptError } from '@better-effect/zf-model';
import { MENU_HINT, MENU_START, keysOf, menuLines, menuStep } from '../src/menu-keys.ts';
import type { MenuState } from '../src/menu-keys.ts';

const UP = '\u001B[A';
const DOWN = '\u001B[B';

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

  it('[ADTM-05] the keys of a menu move the pointer with a wrap, mark and unmark an option, and end the menu (valid)', () => {
    const press = (keys: string): MenuState => {
      let state = MENU_START;
      for (const key of keysOf(keys)) state = menuStep(state, key, 3);
      return state;
    };
    expect(keysOf(`${DOWN}a ${UP}`)).toStrictEqual([DOWN, 'a', ' ', UP]);
    expect(press(`${DOWN}${DOWN}${DOWN}`).at).toBe(0);
    expect(press(UP).at).toBe(2);
    expect(press('jjk').at).toBe(1);
    expect(press(`${UP} ${DOWN} `).picked).toStrictEqual([0, 2]);
    expect(press('  ').picked).toStrictEqual([]);
    expect(press(' \r').end).toBe('done');
    expect(press('\u0003').end).toBe('stopped');
    expect(press('\r ').picked).toStrictEqual([]);
    expect(menuLines('Which?', ['a', 'b'], press(`${DOWN} `))).toStrictEqual([
      'Which?',
      MENU_HINT,
      '  [ ] a',
      '> [x] b',
    ]);
  });

  it('[ADTM-08] [regression] no line of a menu is as wide as the terminal, so a draw never takes more rows than it has lines (valid)', () => {
    const long = 'Which stages may these workers take? No mark gives every stage.';
    const narrow = menuLines(
      long,
      ['review: plan-review, red-review, code-review'],
      MENU_START,
      20,
    );
    expect(narrow).toStrictEqual([
      'Which stages may th',
      '(up/down: move, spa',
      '> [ ] review: plan-',
    ]);
    expect(narrow.every((line) => line.length < 20)).toBe(true);
    expect(menuLines(long, ['a'], MENU_START, 200)[0]).toBe(long);
    expect(menuLines(long, ['a'], MENU_START)[0]).toBe(long);
    expect(menuLines(long, ['a'], MENU_START, 0)[0]).toBe(long);
    expect(MENU_HINT.length).toBeLessThan(60);
  });

  it('[ADTM-06] a terminal input gets the menu and gives the marked places, the raw mode ends after it, and the next question still reads a line (valid)', async () => {
    const io = streams();
    const modes: boolean[] = [];
    const input = Object.assign(io.input, {
      isTTY: true,
      setRawMode: (mode: boolean) => modes.push(mode),
    });
    const prompter = terminalPrompter({ input, output: io.output });
    input.write(`${DOWN} ${DOWN}${DOWN} \r`);
    const chosen = await runOp(prompter.choose('Which?', ['a', 'b', 'c', 'd']));
    expect(chosen).toStrictEqual({ kind: 'ok', value: [1, 3] });
    expect(modes).toStrictEqual([true, false]);
    expect(io.text()).toContain('  [x] d\n');
    input.write('go\n');
    expect(await runOp(prompter.ask('Go?'))).toStrictEqual({ kind: 'ok', value: 'go' });
    prompter.close();
  });

  it('[ADTM-07] an input that is no terminal gets no menu, and Ctrl+C in a menu fails with a PromptError (invalid, exceptional)', async () => {
    const piped = streams();
    const none = await runOp(terminalPrompter(piped).choose('Which?', ['a']));
    expect(none).toStrictEqual({ kind: 'ok', value: undefined });
    expect(piped.text()).toBe('');
    const io = streams();
    const input = Object.assign(io.input, { isTTY: true, setRawMode: () => undefined });
    input.write(' \u0003');
    const stopped = await runOp(terminalPrompter({ input, output: io.output }).choose('W?', ['a']));
    if (stopped.kind !== 'failure') return unreachable(`expected a failure, got ${stopped.kind}`);
    expect(stopped.error).toBeInstanceOf(PromptError);
    expect(stopped.error.message).toBe('input ended');
    return undefined;
  });
});
