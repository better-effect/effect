import { airlockSync, err, ok } from '@better-effect/core';
import type { SyncResult } from '@better-effect/core';
import { parseError } from '../internal.ts';
import { INVALID_JSON_MESSAGE, NO_JSON_FORM_MESSAGE, UNSERIALIZABLE_MESSAGE } from '../messages.ts';
import type { ParseError } from '../parse-error.ts';

export function parseJSONText(text: unknown): SyncResult<unknown, ParseError> {
  if (typeof text !== 'string') {
    return err(parseError([{ message: INVALID_JSON_MESSAGE, path: [] }]));
  }
  return airlockSync(
    (): unknown => JSON.parse(text),
    (thrown) =>
      thrown instanceof SyntaxError
        ? parseError([{ message: INVALID_JSON_MESSAGE, path: [] }])
        : undefined,
  );
}

export function stringifyJSON(value: unknown): SyncResult<string, ParseError> {
  const written = airlockSync(
    (): string | undefined => JSON.stringify(value),
    (thrown) =>
      thrown instanceof TypeError
        ? parseError([{ message: UNSERIALIZABLE_MESSAGE, path: [] }])
        : undefined,
  );
  if (written.kind !== 'ok') {
    return written;
  }
  return written.value === undefined
    ? err(parseError([{ message: NO_JSON_FORM_MESSAGE, path: [] }]))
    : ok(written.value);
}
