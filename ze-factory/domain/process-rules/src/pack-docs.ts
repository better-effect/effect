import { all, recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import { spanOf } from './doc-codes.ts';
import type { CodeLookup } from './doc-codes.ts';
import {
  codeFileOf,
  entryOfKey,
  factFilesOf,
  knowledgeOfDoc,
  LINK_TAGS,
  parseDoc,
  pathsIn,
} from './pack-parse.ts';
import { ORDER_DOC } from './state-pack.ts';

export const DOC_CONCURRENCY = 16;

export interface DocReads {
  readonly folder: string;
  readonly mainClone: string;
  readonly readText: (path: string) => Op<string | undefined, StateError>;
}

const VALUE_FILES: readonly string[] = Object.freeze(['tracker.markers', 'tracker.labels']);

export function docLookup(docs: ReadonlyMap<string, string>, folder: string): CodeLookup {
  return (code) =>
    code.tag === 'fact'
      ? spanOf(entryOfKey(docs.get(codeFileOf(folder, code.file)) ?? '', code.key) ?? '')
      : undefined;
}

function linkedOf(text: string, folder: string): readonly string[] {
  const doc = parseDoc(text);
  const links = doc.blocks
    .filter((block) => LINK_TAGS.includes(block.tag))
    .flatMap((block) => pathsIn(block.lines, folder));
  return [...links, ...knowledgeOfDoc(doc, folder), ...factFilesOf(text, folder)];
}

function readOne(reads: DocReads, path: string): Op<string | undefined> {
  return recover(reads.readText(`${reads.mainClone}/${path}`), { StateError: () => undefined });
}

export function readPackDocs(reads: DocReads, entry: string): Op<ReadonlyMap<string, string>> {
  return op('read-pack-docs')(async (ctx) => {
    const { folder } = reads;
    const docs = new Map<string, string>();
    const asked = new Set<string>();
    let next: readonly string[] = [
      entry,
      `${folder}/${ORDER_DOC}`,
      ...VALUE_FILES.map((file) => codeFileOf(folder, file)),
    ];
    while (next.length > 0) {
      const names = next;
      for (const name of names) asked.add(name);
      const texts = await ctx.use(
        all(
          names.map((name) => readOne(reads, name)),
          { concurrency: DOC_CONCURRENCY },
        ),
      );
      for (const [at, name] of names.entries()) {
        const text = texts[at];
        if (text !== undefined) docs.set(name, text);
      }
      const linked = texts.flatMap((text) => (text === undefined ? [] : linkedOf(text, folder)));
      next = [...new Set(linked)].filter((name) => !asked.has(name));
    }
    return docs;
  });
}
