import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { messageOf } from '../src/model/types.ts';
import { tokenSource } from '../src/token-source.ts';

const REAL_FETCH = globalThis.fetch;

interface Endpoint {
  readonly asked: string[];
  status: number;
}

function stored(access: string, refresh: string): string {
  return JSON.stringify({
    accessToken: access,
    refreshToken: refresh,
    tokenEndpoint: 'https://auth.example/token',
    clientId: 'client-1',
    resource: 'https://chat.example/mcp',
  });
}

function tokenFile(access = 'a1', refresh = 'r1'): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'chat-token-')), 'chat-token.json');
  writeFileSync(file, stored(access, refresh));
  return file;
}

function rotating(): Endpoint {
  const endpoint: Endpoint = { asked: [], status: 200 };
  let valid = 1;
  globalThis.fetch = async (_url, init) => {
    const { body } = init ?? {};
    const refresh = new URLSearchParams(typeof body === 'string' ? body : '').get('refresh_token');
    endpoint.asked.push(refresh ?? '');
    if (endpoint.status !== 200) {
      return Promise.resolve(new Response('{}', { status: endpoint.status }));
    }
    if (refresh !== `r${String(valid)}`) {
      return Promise.resolve(new Response('{}', { status: 400 }));
    }
    valid += 1;
    const fresh = { access_token: `a${String(valid)}`, refresh_token: `r${String(valid)}` };
    return Promise.resolve(Response.json(fresh));
  };
  return endpoint;
}

describe('token of the chat: unit tests generated from this BDD description: Given a token file and an endpoint that takes each refresh token one time, When the calls of the bridge get a 401, Then one renewal serves them all, a new sign-in on disk is taken with no restart, a refused token is not sent again, and an endpoint that is down is asked again', () => {
  let endpoint: Endpoint = { asked: [], status: 200 };
  beforeEach(() => {
    endpoint = rotating();
  });
  afterEach(() => {
    globalThis.fetch = REAL_FETCH;
  });

  it('[TS-01] a second source of the same file takes the token that the first one renewed (valid)', async () => {
    const file = tokenFile();
    const desk = tokenSource(file);
    const status = tokenSource(file);
    await desk.current();
    await status.current();
    expect(await desk.renewed('a1')).toEqual({ kind: 'ok', value: 'a2' });
    expect(await status.renewed('a1')).toEqual({ kind: 'ok', value: 'a2' });
    expect(endpoint.asked).toEqual(['r1']);
  });

  it('[TS-02] two calls at the same time share one renewal, and a late 401 of the old token renews nothing (valid)', async () => {
    const source = tokenSource(tokenFile());
    const both = await Promise.all([source.renewed('a1'), source.renewed('a1')]);
    expect(both).toEqual([
      { kind: 'ok', value: 'a2' },
      { kind: 'ok', value: 'a2' },
    ]);
    expect(await source.renewed('a1')).toEqual({ kind: 'ok', value: 'a2' });
    expect(endpoint.asked).toEqual(['r1']);
    expect(await source.current()).toEqual({ kind: 'ok', value: 'a2' });
  });

  it('[TS-03] a refused refresh token is sent one time only, and a new sign-in in the file ends the fault (invalid)', async () => {
    const file = tokenFile('a1', 'used');
    const source = tokenSource(file);
    await source.current();
    const first = await source.renewed('a1');
    const second = await source.renewed('a1');
    expect(first.kind === 'ok' ? '' : messageOf(first)).toContain('chat-bridge sign-in');
    expect(second).toEqual(first);
    expect(endpoint.asked).toEqual(['used']);
    writeFileSync(file, stored('b1', 'q1'));
    expect(await source.renewed('a1')).toEqual({ kind: 'ok', value: 'b1' });
    expect(await source.current()).toEqual({ kind: 'ok', value: 'b1' });
  });

  it('[TS-04] an endpoint that is down is asked again with the same token and keeps the file (exceptional)', async () => {
    const file = tokenFile();
    const source = tokenSource(file);
    endpoint.status = 503;
    const down = await source.renewed('a1');
    expect(down.kind === 'ok' ? '' : messageOf(down)).toBe(
      'the token endpoint answered with status 503',
    );
    expect(readFileSync(file, 'utf8')).toBe(stored('a1', 'r1'));
    endpoint.status = 200;
    expect(await source.renewed('a1')).toEqual({ kind: 'ok', value: 'a2' });
    expect(endpoint.asked).toEqual(['r1', 'r1']);
  });
});
