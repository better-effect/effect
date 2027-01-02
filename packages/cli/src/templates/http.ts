import type { Template } from '../generate.ts';
import { importLines } from './imports.ts';

function valueImport(response: string): string {
  return [
    'import {',
    '  HTTPNoResponse,',
    '  HTTPStatus,',
    '  HTTPUnavailable,',
    '  PROBLEM_BYTES_MAX,',
    '  TRANSIENT_STATUSES,',
    '  isStatusFailure,',
    '  readProblem,',
    '  statusFailure,',
    `} from '${response}';`,
  ].join('\n');
}

function valueExport(): string {
  return [
    'export {',
    '  HTTPNoResponse,',
    '  HTTPStatus,',
    '  HTTPUnavailable,',
    '  PROBLEM_BYTES_MAX,',
    '  TRANSIENT_STATUSES,',
    '};',
  ].join('\n');
}

function moduleBody(): string {
  return String.raw`const http = airlock<HTTPFailure>({
  classify: (thrown) => (isStatusFailure(thrown) ? thrown : new HTTPNoResponse({ cause: thrown })),
  retryOnError: false,
  times: network.times,
  policy: network.policy,
});

export function send(
  input: string | URL | Request,
  init?: Omit<RequestInit, 'signal'>,
): Op<Response, HTTPFailure, { readonly fetch: HTTPDeps['fetch'] }> {
  return op<{ errors: HTTPFailure; deps: { readonly fetch: HTTPDeps['fetch'] } }>('http.send')(
    async ({ deps, use, now }) => {
      return await use(
        http(async (signal) => {
          const request = input instanceof Request && init?.body == null ? input.clone() : input;
          const response = await deps.fetch(request, { ...init, signal });
          if (response.ok) return response;
          const receivedAt = now();
          const problem = await readProblem(response, signal);
          return Promise.reject(statusFailure(response, receivedAt, problem));
        }),
      );
    },
  );
}
`;
}

export const httpTemplate: Template = Object.freeze<Template>({
  path: 'airlocks/http.ts',
  text: (options) => {
    const { importStyle, extension, policiesImport = '../src/policies' } = options;
    const stem = policiesImport === './policies' ? './http-response' : '../src/http-response';
    const response = `${stem}${extension}`;
    return [
      ...importLines(importStyle, [{ from: 'core', values: ['airlock', 'op'], types: ['Op'] }]),
      `import { network } from '${policiesImport}${extension}';`,
      valueImport(response),
      `import type { HTTPDeps, HTTPFailure, HTTPProblem } from '${response}';`,
      '',
      valueExport(),
      'export type { HTTPDeps, HTTPFailure, HTTPProblem };',
      '',
      moduleBody(),
    ].join('\n');
  },
});
