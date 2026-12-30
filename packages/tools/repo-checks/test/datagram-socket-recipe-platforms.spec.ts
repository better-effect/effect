import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const EXPORT_PAGES = 'docs/migration/exports';
const SEARCHED_FOLDERS: readonly string[] = ['docs/conversion', EXPORT_PAGES];
const RECIPE_PAGE = `${EXPORT_PAGES}/effect/socket/DatagramSocket.md`;
const BUN_PAGE = `${EXPORT_PAGES}/platform/bun/BunDatagramSocket.md`;
const DENO_PAGE = `${EXPORT_PAGES}/platform/deno/DenoDatagramSocket.md`;
const NODE_PAGE = `${EXPORT_PAGES}/platform/node/NodeDatagramSocket.md`;
const NODE_SHARED_PAGE = `${EXPORT_PAGES}/platform/node-shared/NodeDatagramSocket.md`;

const HEADING_START = /^#{1,3} /mu;
const TS_FENCE = /^```ts(?: reference)?\n([\s\S]*?)^```$/mu;
const DECLARED_CLASS = /\bclass (\w+) extends NamedError\(/gu;
const DECLARED_CLASSIFIER = /\bconst (to\w+) =/gu;
const FAILURE_NAME = /\b(DatagramSocket\w*Error|Udp\w*(?:Failed|Closed|Error))\b/gu;
const CLASSIFIER_NAME = /\b(to(?:Udp|DatagramSocket)\w*Error)\b/gu;
const OLD_NAME = /\b(UdpBindFailed|UdpSendFailed|UdpReceiveFailed|UdpClosed)\b/gu;

const FAILURE_PAGES: readonly (readonly [string, string, string])[] = [
  ['DPR-01', 'Bun', BUN_PAGE],
  ['DPR-02', 'Node', NODE_PAGE],
  ['DPR-03', 'node-shared', NODE_SHARED_PAGE],
];

function read(file: string): string {
  return readFileSync(path.join(REPO_ROOT, file), 'utf8');
}

function namesIn(text: string, pattern: Readonly<RegExp>): readonly string[] {
  return [...new Set(Array.from(text.matchAll(pattern), (match) => match[1] ?? ''))];
}

function classificationExample(): string {
  const section = read(RECIPE_PAGE)
    .split(HEADING_START)
    .find((part) => part.startsWith('Error classification\n'));
  return TS_FENCE.exec(section ?? '')?.[1] ?? '';
}

function missingFrom(declared: readonly string[], names: readonly string[]): readonly string[] {
  return names.filter((name) => !declared.includes(name));
}

function undeclaredFailures(page: string): readonly string[] {
  const declared = namesIn(classificationExample(), DECLARED_CLASS);
  return missingFrom(declared, namesIn(read(page), FAILURE_NAME));
}

function undeclaredClassifiers(page: string): readonly string[] {
  const declared = namesIn(classificationExample(), DECLARED_CLASSIFIER);
  return missingFrom(declared, namesIn(read(page), CLASSIFIER_NAME));
}

function filesUnder(folder: string): readonly string[] {
  return readdirSync(path.join(REPO_ROOT, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(REPO_ROOT, path.join(entry.parentPath, entry.name)));
}

describe('the error names of the platform datagram recipes', () => {
  for (const [id, platform, page] of FAILURE_PAGES) {
    it(`[${id}] the ${platform} page names datagram failures, and the DatagramSocket page declares each one`, () => {
      expect(namesIn(read(page), FAILURE_NAME)).not.toStrictEqual([]);
      expect(undeclaredFailures(page)).toStrictEqual([]);
    });
  }

  it('[DPR-04] no conversion bundle and no export page holds a replaced datagram error name', () => {
    const found = SEARCHED_FOLDERS.flatMap(filesUnder).flatMap((file) =>
      namesIn(read(file), OLD_NAME).map((name) => `${file}: ${name}`),
    );
    expect(found).toStrictEqual([]);
  });

  it('[DPR-05] the Deno page names the write error, and the DatagramSocket page declares each classifier it calls', () => {
    expect(undeclaredClassifiers(DENO_PAGE)).toStrictEqual([]);
    expect(namesIn(read(DENO_PAGE), FAILURE_NAME)).toContain('DatagramSocketWriteError');
  });

  it('[DPR-06] the Bun page calls the open classifier, and the DatagramSocket page declares each classifier it calls', () => {
    expect(namesIn(read(BUN_PAGE), CLASSIFIER_NAME)).toContain('toDatagramSocketOpenError');
    expect(undeclaredClassifiers(BUN_PAGE)).toStrictEqual([]);
  });

  it('[DPR-07] [regression] the Node and node-shared pages call no undeclared classifier', () => {
    expect(undeclaredClassifiers(NODE_PAGE)).toStrictEqual([]);
    expect(undeclaredClassifiers(NODE_SHARED_PAGE)).toStrictEqual([]);
  });

  it('[DPR-08] [regression] the DatagramSocket page declares the four error classes and the three classifiers', () => {
    const example = classificationExample();
    expect(
      missingFrom(namesIn(example, DECLARED_CLASS), [
        'DatagramSocketOpenError',
        'DatagramSocketReadError',
        'DatagramSocketWriteError',
        'DatagramSocketClosedError',
      ]),
    ).toStrictEqual([]);
    expect(
      missingFrom(namesIn(example, DECLARED_CLASSIFIER), [
        'toDatagramSocketOpenError',
        'toDatagramSocketReadError',
        'toDatagramSocketWriteError',
      ]),
    ).toStrictEqual([]);
  });
});
