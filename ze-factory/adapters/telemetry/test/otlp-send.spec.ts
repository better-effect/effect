import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { unreachable } from '@better-effect/core';
import { err, ok, run } from '@better-effect/kernel';
import { afterEach, describe, expect, it } from '@rstest/core';
import { OtelReportError } from '../src/errors.ts';
import { tracesURLOf } from '@better-effect/zf-model';
import { sendOtlp } from '../src/otlp-send.ts';
import type { OtlpPost, OtlpTarget } from '../src/otlp-send.ts';

const TRACES = 'http://127.0.0.1:4318/v1/traces';
const open: Server[] = [];

async function closed(server: Server | undefined): Promise<void> {
  await new Promise<void>((resolve) => {
    server?.closeAllConnections();
    server?.close(() => {
      resolve();
    });
  });
}

afterEach(async () => {
  await Promise.all(open.splice(0).map(closed));
});

interface Seen {
  readonly url: string | undefined;
  readonly type: string | undefined;
  readonly body: string;
}

async function collector(status: number, text: string, seen: Seen[] = []): Promise<string> {
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => {
      body += chunk.toString();
    });
    request.on('end', () => {
      seen.push({ url: request.url, type: request.headers['content-type'], body });
      if (status === 0) return;
      response.writeHead(status, { location: 'http://127.0.0.1:1/elsewhere' });
      response.end(text);
    });
  });
  open.push(server);
  const port = await new Promise<number>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve(typeof address === 'object' && address !== null ? address.port : 0);
    });
  });
  return `http://127.0.0.1:${String(port)}`;
}

async function failureOfSend(bodies: readonly string[], target: OtlpTarget): Promise<string> {
  const result = await run(sendOtlp(bodies, target));
  return result.kind === 'failure'
    ? result.error.message
    : unreachable(`the send ended as ${result.kind}`);
}

describe('spans to the local collector: unit tests generated from this BDD description: Given OTLP requests and the address of a collector, When they are sent, Then each request is one POST to the traces path in order, an address that is not loopback is refused before any call, and a refusal, a closed port, a redirect or no answer ends the send with one clear line', () => {
  it('[OTX-01] each request is one JSON POST, in order, to the collector of this machine by default (valid)', async () => {
    const seen: Seen[] = [];
    const endpoint = await collector(200, '{"partialSuccess":{}}', seen);
    const result = await run(sendOtlp(['{"a":1}', '{"b":"ä"}'], { endpoint }));
    expect(result).toStrictEqual({ kind: 'ok', value: `${endpoint}/v1/traces` });
    expect(seen).toStrictEqual([
      { url: '/v1/traces', type: 'application/json', body: '{"a":1}' },
      { url: '/v1/traces', type: 'application/json', body: '{"b":"ä"}' },
    ]);
    const urls: string[] = [];
    const post: OtlpPost = (url) => async () => {
      urls.push(url);
      return Promise.resolve(ok({ status: 200, text: '' }));
    };
    await run(sendOtlp(['{}'], { post }));
    expect(urls).toStrictEqual([TRACES]);
  });

  it('[OTX-02] an address that is not loopback is refused, and nothing is sent (invalid)', async () => {
    const wrong = [
      'http://collector.example:4318',
      'http://127.0.0.1.example:4318',
      'http://10.0.0.1:4318',
      'http://localhost:4318',
      'https://127.0.0.1:4318',
      'http://user:word@127.0.0.1:4318',
      'http://127.0.0.1@collector.example',
      'no address',
    ];
    expect(wrong.map((endpoint) => tracesURLOf(endpoint))).toStrictEqual(
      wrong.map(() => undefined),
    );
    expect(tracesURLOf('http://[::1]:4318/other')).toBe('http://[::1]:4318/v1/traces');
    const urls: string[] = [];
    const post: OtlpPost = (url) => async () => {
      urls.push(url);
      return Promise.resolve(ok({ status: 200, text: '' }));
    };
    expect(await failureOfSend(['{}'], { endpoint: wrong[0] ?? '', post })).toBe(
      'the collector address is not a loopback address, so nothing was sent',
    );
    expect(urls).toStrictEqual([]);
  });

  it('[OTX-03] a refused request, a redirect and refused spans stop the send and tell how many batches went (invalid)', async () => {
    const refused = await collector(400, 'no');
    expect(await failureOfSend(['{}', '{}'], { endpoint: refused })).toBe(
      `the collector at ${refused}/v1/traces failed: HTTP 400; 0 of 2 batches were sent`,
    );
    const moved = await collector(307, '');
    expect(await failureOfSend(['{}'], { endpoint: moved })).toContain('HTTP 307');
    const partial = await collector(200, '{"partialSuccess":{"rejectedSpans":"4"}}');
    expect(await failureOfSend(['{}'], { endpoint: partial })).toContain('it refused 4 spans');
  });

  it('[OTX-04] a closed port and a collector with no answer give one line each (exceptional)', async () => {
    const endpoint = await collector(200, '');
    const [server] = open.splice(0);
    await closed(server);
    expect(await failureOfSend(['{}'], { endpoint })).toBe(
      `the collector at ${endpoint}/v1/traces failed: no answer (ECONNREFUSED); 0 of 1 batches were sent`,
    );
    const silent = await collector(0, '');
    expect(await failureOfSend(['{}'], { endpoint: silent, limitMs: 50 })).toContain(
      '0 of 1 batches were sent',
    );
  });

  it('[OTX-05] a post that fails keeps its own words, and no request at all sends nothing (exceptional)', async () => {
    const post: OtlpPost = () => async () =>
      Promise.resolve(err(new OtelReportError({ message: 'broken pipe' })));
    expect(await failureOfSend(['{}'], { post })).toContain('failed: broken pipe; 0 of 1');
    expect(await run(sendOtlp([], { post }))).toStrictEqual({ kind: 'ok', value: TRACES });
  });
});
