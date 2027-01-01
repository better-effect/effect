import { describe, it, expect } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import { offlineEngine, isolatedArgs } from '../src/offline-engine.ts';
import { changeQuestions } from '../src/archived-input.ts';
import type { Exec, ExecInput } from '@better-effect/zf-ports';
const image = `sha256:${'1'.repeat(64)}`;
const evaluator = `sha256:${'2'.repeat(64)}`;
const config = { author: image, evaluator, socket: '/var/run/docker.sock' };
describe('offline engine', () => {
  it('runs only pinned, separate local images with a private temporary filesystem and no credentials', () => {
    const args = isolatedArgs(config, 'worker', 'example', '/tmp/source.tar');
    expect(args).toContain('--network=none');
    expect(args).toContain('--pull=never');
    expect(args).toContain('--read-only');
    expect(args).toContain('--cap-drop=ALL');
    expect(args).toContain('--security-opt=no-new-privileges');
    expect(args).toContain('type=bind,src=/tmp/source.tar,dst=/snapshot.tar,readonly');
    expect(args).toContain(image);
    expect(args).not.toContain('--env-file');
    const judge = isolatedArgs(config, 'judge', 'other');
    expect(judge).toContain(evaluator);
    expect(judge).not.toContain('--mount');
  });
  it('rejects network hosts, movable image tags and identical judges', () => {
    for (const entry of [
      { ...config, author: 'model:latest' },
      { ...config, socket: 'tcp://remote' },
      { ...config, evaluator: image },
    ]) {
      expect(offlineEngine(entry)).toBeUndefined();
    }
  });
  it('does not pass the label, original run or host environment to the judge and always releases the container', async () => {
    const seen: ExecInput[] = [];
    const exec: Exec = (input) => async () => {
      seen.push(input);
      return Promise.resolve(
        ok({
          code: 0,
          stdout:
            'Winner: second\nFirst: loses update\nSecond: preserves update\nReason: fixture kept',
          stderr: '',
        }),
      );
    };
    const engine = offlineEngine(config);
    const request = { first: 'answer 1', second: 'answer 2', expected: 'preserves data' };
    const result = await engine?.judge(exec, request)({});
    expect(result).toMatchObject({ kind: 'ok', value: { kind: 'judged', winner: 'second' } });
    expect(seen[0]?.stdin).toBe(JSON.stringify(request));
    expect(seen[0]?.ownEnv).toEqual({});
    expect(seen.at(-1)?.args).toContain('rm');
  });
  it('changes only one unambiguous original self-review question', () => {
    const old = 'Avoid stale edits?';
    const files = [
      { name: 'inputs/issue.md', text: old },
      { name: 'inputs/self-review.md', text: `## Questions\n- ${old}\n` },
    ];
    const edit = { before: old, after: 'Does a retry keep intervening edits?' };
    expect(changeQuestions(files, edit)?.[0]).toEqual(files[0]);
    expect(changeQuestions(files, edit)?.[1]?.text).toBe(`## Questions\n- ${edit.after}\n`);
    expect(changeQuestions(files, { before: 'stale', after: edit.after })).toBeUndefined();
    expect(
      changeQuestions([{ name: 'inputs/self-review.md', text: `${old}\n${old}` }], edit),
    ).toBeUndefined();
    expect(changeQuestions([], edit)).toBeUndefined();
    expect(changeQuestions([], { ...edit, before: '' })).toEqual([
      { name: 'inputs/self-review.md', text: `- ${edit.after}\n` },
    ]);
  });
});
describe('offline failures', () => {
  it('keeps failed execution and cleanup retryable', async () => {
    for (const fail of ['run', 'rm']) {
      const invoked: string[] = [];
      const exec: Exec = (i) => async () => {
        invoked.push(i.args[1] ?? '');
        return Promise.resolve(
          ok({ code: i.args[1] === fail ? 1 : 0, stdout: 'answer', stderr: 'daemon unavailable' }),
        );
      };
      const result = await offlineEngine(config)?.author(exec, '/tmp/source.tar', 'order')({});
      expect(result).toMatchObject({ kind: 'failure', error: { name: 'StateError' } });
      expect(invoked).toEqual(['run', 'rm']);
    }
  });
});
