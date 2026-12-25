import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import type { Exec } from '@better-effect/zf-ports';
import { messageOf } from '../src/model/types.ts';
import { repositoryReads } from '../src/repository-reads.ts';

const ROUTE = 'repos/owner/name/issues/events?per_page=100';

function gh(answers: { code: number; stdout: string }[]): {
  exec: Exec;
  calls: (readonly string[])[];
} {
  const calls: (readonly string[])[] = [];
  const exec: Exec = (input) =>
    op('fake-gh')(async () => {
      calls.push(input.args);
      return Promise.resolve({ stderr: '', ...(answers.shift() ?? { code: 1, stdout: '' }) });
    });
  return { exec, calls };
}

const FULL = { code: 0, stdout: 'HTTP/2.0 200 OK\r\nEtag: W/"e1"\r\n\r\n[{"id":1}]' };

describe('reads of the repository: unit tests generated from this BDD description: Given the gh command line, When the bridge reads a list again, Then it sends the tag of the last answer, an unchanged list comes from the memory and costs no call of the budget, and a refused read or a wrong body is a failure', () => {
  it('[RR-01] the second read sends the tag, and a 304 gives the kept list (valid)', async () => {
    const run = gh([FULL, { code: 1, stdout: 'HTTP/2.0 304 Not Modified\r\n\r\n' }]);
    const read = repositoryReads(run.exec, true);
    const first = await read(ROUTE);
    expect(first).toEqual({ kind: 'ok', value: [{ id: 1 }] });
    expect(await read(ROUTE)).toEqual(first);
    expect(run.calls).toEqual([
      ['api', '-i', ROUTE],
      ['api', '-i', '-H', 'If-None-Match: W/"e1"', ROUTE],
    ]);
  });

  it('[RR-02] with the option off each read is the plain call, as before (valid)', async () => {
    const run = gh([{ code: 0, stdout: '[]' }]);
    expect(await repositoryReads(run.exec, false)(ROUTE)).toEqual({ kind: 'ok', value: [] });
    expect(run.calls).toEqual([['api', ROUTE]]);
  });

  it('[RR-03] a refused read and a body that is no list are failures, and the next read has no old tag (invalid, exceptional)', async () => {
    const refused = { code: 1, stdout: 'HTTP/2.0 403 Forbidden\r\nRetry-After: 60\r\n\r\n{}' };
    const run = gh([FULL, refused, { code: 0, stdout: 'HTTP/2.0 200 OK\r\n\r\n{}' }]);
    const read = repositoryReads(run.exec, true);
    await read(ROUTE);
    const denied = await read(ROUTE);
    expect(denied.kind === 'ok' ? '' : messageOf(denied)).toBe(
      'gh could not read the changes of the repository',
    );
    const odd = await read(ROUTE);
    expect(odd.kind === 'ok' ? '' : messageOf(odd)).toBe('gh gave no list');
    expect(run.calls.at(-1)).toEqual(['api', '-i', ROUTE]);
  });
});
