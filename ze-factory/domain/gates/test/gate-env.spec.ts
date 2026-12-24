import { describe, expect, it } from '@rstest/core';
import { gateEnv } from '../src/gate-parse.ts';

const BASE = { PATH: '/bin', GH_TOKEN: 'secret' };

describe('the environment of the gate commands: unit tests generated from this BDD description: Given the environment of the director with or without a variable of an AI agent, When the gate environment is made, Then the variable AI_AGENT names the runner so that rstest prints its md report (GEN-01), and the cache folder and the Nx switches stay set (GEN-02)', () => {
  it('[GEN-01] AI_AGENT is set to agent-director whether or not the director had it (valid)', () => {
    expect(gateEnv(BASE, '/main')['AI_AGENT']).toBe('agent-director');
    expect(gateEnv({ ...BASE, AI_AGENT: 'other' }, '/main')['AI_AGENT']).toBe('agent-director');
  });

  it('[GEN-02] the Nx cache folder and the Nx switches are set (valid)', () => {
    const env = gateEnv(BASE, '/main', '.nx/cache');
    expect(env['NX_CACHE_DIRECTORY']).toBe('/main/.nx/cache');
    expect(env['NX_DAEMON']).toBe('false');
    expect(env['NX_NO_CLOUD']).toBe('true');
  });
});
