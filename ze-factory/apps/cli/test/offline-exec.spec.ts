import { describe, it, expect } from '@rstest/core';
import { execPath } from 'node:process';
import { offlineExec } from '../src/offline-exec.ts';

describe('offline replay command environment', () => {
  it('passes only the fixed environment through the real command host', async () => {
    const result = await offlineExec()({
      command: execPath,
      args: ['-e', 'console.log(Object.keys(process.env).sort().join(" "))'],
      timeout: 10000,
    })({});
    expect(result).toMatchObject({ kind: 'ok', value: { code: 0 } });
    if (result.kind === 'ok') {
      const names = result.value.stdout.trim().split(' ');
      expect(names).toContain('GIT_NO_LAZY_FETCH');
      expect(names).toContain('DOCKER_CONFIG');
      expect(names).not.toContain('HOME');
      expect(names).not.toContain('GH_TOKEN');
      expect(names).not.toContain('SSH_AUTH_SOCK');
      expect(names).not.toContain('HTTPS_PROXY');
    }
  });
});
