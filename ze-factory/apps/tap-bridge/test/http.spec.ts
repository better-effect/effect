import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { describe, expect, it } from '@rstest/core';
import { httpExchange, loopbackListener } from '../src/airlocks/http.ts';
import { messageOf } from '../src/model/types.ts';
import { signIn } from '../src/sign-in.ts';

async function served(status: number, body: string): Promise<{ server: Server; base: string }> {
  const server = createServer((_request, response) => {
    response.writeHead(status, { 'content-type': 'application/json', 'mcp-session-id': 's-1' });
    response.end(body);
  });
  const port = await new Promise<number>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve(typeof address === 'object' && address !== null ? address.port : 0);
    });
  });
  return { server, base: `http://127.0.0.1:${String(port)}` };
}

describe('network border: unit tests generated from this BDD description: Given a server on the loopback address, When the bridge exchanges a request, waits for the callback of a sign-in or starts a sign-in, Then an answer is a value, an accepted callback is given once, and a refused connection, a refused callback or wrong metadata is a failure and never an exception', () => {
  it('[HT-01] an exchange gives the status, the session and the text (valid)', async () => {
    const { server, base } = await served(200, '{"a":1}');
    const reply = await httpExchange({ url: `${base}/x`, method: 'POST', headers: {}, body: '{}' })(
      {},
    );
    server.close();
    expect(reply).toEqual({ kind: 'ok', value: { status: 200, session: 's-1', text: '{"a":1}' } });
  });

  it('[HT-02] an exchange with a closed port is a failure with a message (exceptional)', async () => {
    const { server, base } = await served(200, '');
    server.close();
    const reply = await httpExchange({ url: `${base}/x`, method: 'GET', headers: {} })({});
    expect(reply.kind).toBe('failure');
    expect(reply.kind === 'ok' ? '' : messageOf(reply)).not.toBe('');
  });

  it('[HT-03] the listener gives an accepted callback and answers 400 to a refused one (valid, invalid)', async () => {
    const listener = await loopbackListener((target) => target.startsWith('/callback'))({});
    expect(listener.kind).toBe('ok');
    if (listener.kind !== 'ok') return;
    const base = `http://127.0.0.1:${String(listener.value.port)}`;
    const refused = await httpExchange({ url: `${base}/other`, method: 'GET', headers: {} })({});
    expect(refused.kind === 'ok' ? refused.value.status : 0).toBe(400);
    const waiting = listener.value.next()({});
    const accepted = await httpExchange({
      url: `${base}/callback?code=c`,
      method: 'GET',
      headers: {},
    })({});
    expect(accepted.kind === 'ok' ? accepted.value.status : 0).toBe(200);
    expect(await waiting).toEqual({ kind: 'ok', value: '/callback?code=c' });
    await httpExchange({ url: `${base}/callback?code=d`, method: 'GET', headers: {} })({});
    expect(await listener.value.next()({})).toEqual({ kind: 'ok', value: '/callback?code=d' });
    listener.value.close();
  });

  it('[HT-04] a sign-in at an endpoint with no metadata fails and shows no address (exceptional)', async () => {
    const { server, base } = await served(404, 'nothing');
    const shown: string[] = [];
    const token = await signIn(`${base}/mcp`, (line) => shown.push(line))({});
    server.close();
    expect(token.kind === 'failure' ? token.error.message : '').toContain('no metadata at');
    expect(shown).toEqual([]);
  });

  it('[HT-05] a sign-in whose metadata names another resource fails (invalid)', async () => {
    const { server, base } = await served(
      200,
      JSON.stringify({
        resource: 'https://evil.example/mcp',
        authorization_servers: ['https://a.example'],
      }),
    );
    const token = await signIn(`${base}/mcp`, () => undefined)({});
    server.close();
    expect(token.kind === 'failure' ? token.error.message : '').toBe(
      'the metadata names another resource',
    );
  });
});
