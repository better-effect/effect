import { readFileSync } from 'node:fs';
import { readProcessDocs, placesOf } from '@better-effect/tools-process-docs';
import { isRecord, errorMessage } from '@better-effect/kernel/guards';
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
  if (
    !isRecord(config) ||
    typeof config['processFolder'] !== 'string' ||
    typeof config['processEntry'] !== 'string'
  )
    return err(new BoardError({ message: 'Missing process layout' }));
  const places = placesOf({ folder: config['processFolder'], entry: config['processEntry'] });
  const read = readProcessDocs(root, places);
  if (read.kind !== 'ok') return err(new BoardError({ message: 'Cannot read workflow documents' }));
  return ok(entriesOf(read.value, places));
}
