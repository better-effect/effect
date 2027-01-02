import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { REPOSITORY_ROOT } from '../src/index.ts';

const BUNDLES = path.join(REPOSITORY_ROOT, 'docs/conversion');
const HTTP = 'C22-effect-http-01.md';
const SOCKET = 'C30-misc-effect-process-01+effect-protobuf-01+effect-socket-01+e.md';
const BROWSER = 'C32-platform-01.md';

const REPLACED_NAME = /\b(?:BadUpload|SocketClosed)\b/u;
const EMPTY_BODY = /return fail\(new EmptyBodyError\(\{ url \}\)\)/u;
const CATEGORY_AS_CAUSE = /cause: 'empty'/u;
const BODY_UNION = /\| BadBody \|/u;
const MULTIPART_CLASS =
  /class MultipartError extends NamedError\('MultipartError'\)<\{ kind: 'too-large' \| 'too-many-parts' \| 'malformed'; cause\?: unknown \}>/u;
const CATEGORY_AS_REASON = /new MultipartError\(\{ reason/u;
const SOCKET_CLASS =
  /class SocketCloseError extends NamedError\('SocketCloseError'\)<\{ code: number; reason: string \}>/u;
const NOT_JSON = /new BadBody\(\{ url, cause \}\)/u;

interface Line {
  readonly file: string;
  readonly text: string;
}

function plain(line: string): string {
  return line.replaceAll(String.raw`\|`, '|').replaceAll('"', "'");
}

function linesOf(file: string): readonly Line[] {
  const lines = readFileSync(path.join(BUNDLES, file), 'utf8').split('\n');
  return lines.map((line) => ({ file, text: plain(line) }));
}

function linesWith(pattern: Readonly<RegExp>): readonly Line[] {
  const bundles = readdirSync(BUNDLES).filter((file) => file.endsWith('.md'));
  return bundles
    .toSorted()
    .flatMap(linesOf)
    .filter(({ text }) => pattern.test(text));
}

function filesWith(pattern: Readonly<RegExp>): readonly string[] {
  return linesWith(pattern).map(({ file }) => file);
}

describe('the error vocabulary in the conversion bundles', () => {
  it('[EVN-01] no bundle names the replaced classes BadUpload and SocketClosed', () => {
    expect(filesWith(REPLACED_NAME)).toStrictEqual([]);
  });

  it('[EVN-02] an empty body fails with EmptyBodyError, and no cause holds a category', () => {
    expect(filesWith(EMPTY_BODY)).toStrictEqual([HTTP, HTTP]);
    expect(filesWith(CATEGORY_AS_CAUSE)).toStrictEqual([]);
  });

  it('[EVN-03] each failure union that lists BadBody lists EmptyBodyError too', () => {
    const unions = linesWith(BODY_UNION);
    expect(unions).not.toStrictEqual([]);
    expect(unions.filter(({ text }) => !text.includes('| EmptyBodyError |'))).toStrictEqual([]);
  });

  it('[EVN-04] MultipartError holds its category in kind, and no snippet builds it with a reason', () => {
    expect(filesWith(MULTIPART_CLASS)).toStrictEqual([HTTP, HTTP]);
    expect(filesWith(CATEGORY_AS_REASON)).toStrictEqual([]);
  });

  it('[EVN-05] SocketCloseError keeps the close code and the close reason', () => {
    expect(filesWith(SOCKET_CLASS)).toStrictEqual([SOCKET, SOCKET, BROWSER]);
  });

  it('[EVN-06] [regression] a body that is not JSON keeps BadBody with the parse error as cause', () => {
    expect(filesWith(NOT_JSON)).toStrictEqual([HTTP, HTTP]);
  });
});
