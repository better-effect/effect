import { PassThrough } from 'node:stream';
import { describe, expect, it } from '@rstest/core';
import { guardedConsole } from '../src/airlocks/console.ts';

function textOf(stream: PassThrough): string {
  return String(stream.read() ?? '');
}

describe('console guard: unit tests generated from this BDD description: Given the two console streams of the runner, When a stream fails with a write error or the guard is told to be quiet, Then no error is thrown, the guard is quiet and writes nothing more, and a healthy console prints each line once', () => {
  it('[ADCG-01] a write error of stdout makes the console quiet and is not thrown, and later lines write nothing (exceptional)', () => {
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const guard = guardedConsole({ stdout, stderr });
    expect(guard.isQuiet()).toBe(false);
    stdout.emit('error', new Error('EIO'));
    expect(guard.isQuiet()).toBe(true);
    guard.out('after');
    guard.err('after');
    expect(textOf(stdout)).toBe('');
    expect(textOf(stderr)).toBe('');
  });

  it('[ADCG-01B] quiet with a reason makes both streams silent, and a write error of stderr does too (invalid)', () => {
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const first = guardedConsole({ stdout, stderr });
    first.quiet('SIGHUP');
    first.out('after');
    expect(textOf(stdout)).toBe('');
    const second = guardedConsole({ stdout, stderr });
    stderr.emit('error', new Error('EPIPE'));
    expect(second.isQuiet()).toBe(true);
  });

  it('[ADCG-02] a healthy console prints each line once, with a line end (valid)', () => {
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const guard = guardedConsole({ stdout, stderr });
    guard.out('one');
    guard.err('two');
    expect(textOf(stdout)).toBe('one\n');
    expect(textOf(stderr)).toBe('two\n');
    expect(guard.isQuiet()).toBe(false);
  });
});
