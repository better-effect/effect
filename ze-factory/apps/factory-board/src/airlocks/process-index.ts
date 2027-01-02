import { readFileSync } from 'node:fs';
import { placesOf, processLayoutOf, readProcessDocs } from '@better-effect/tools-process-docs';
import { errorMessage, isRecord, isString } from '@better-effect/kernel/guards';
import { airlockSync, ok, err } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { ProcessEntry } from '../model/lifecycle.ts';
import { entriesOf } from '../model/process-index.ts';
import { BoardError } from './board-error.ts';
export function processIndex(root: string): SyncResult<readonly ProcessEntry[], BoardError> {
  const parsed = airlockSync(
    (): unknown =>
      JSON.parse(
        readFileSync(new URL('../../../../config/ze-factory.json', import.meta.url), 'utf8'),
      ),
    (cause) => new BoardError({ message: errorMessage(cause) }),
  );
  if (parsed.kind !== 'ok') return parsed;
  const config = parsed.value;
  if (!isRecord(config)) return err(new BoardError({ message: 'Missing process layout' }));
  const { processFolder, processEntry, jobsFolder } = config;
  if (!isString(processFolder) || !isString(processEntry))
    return err(new BoardError({ message: 'Missing process layout' }));
  const jobs = isString(jobsFolder) ? { jobsFolder } : {};
  const places = placesOf(processLayoutOf({ processFolder, processEntry, ...jobs }));
  const read = readProcessDocs(root, places);
  if (read.kind !== 'ok') return err(new BoardError({ message: 'Cannot read workflow documents' }));
  return ok(entriesOf(read.value, places));
}
