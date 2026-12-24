import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_ROOM_PREPARE_STAGES, WORK_STATE_NAMES } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function withoutKey(): string {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(sampleConfig()).filter(([key]) => key !== 'roomPrepareStages'),
    ),
  );
}

function messageOf(patch: Readonly<Record<string, unknown>>): string {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'failure' ? found.error.message : 'ok';
}

function stagesOf(patch: Readonly<Record<string, unknown>>): readonly string[] | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.roomPrepareStages : undefined;
}

describe('config key roomPrepareStages: unit tests generated from this BDD description: Given the text of the config file with or without the key roomPrepareStages, When the start decodes the config, Then a list of known stage names is kept as written (an empty list means no room is prepared), an absent key keeps every stage prepared as before, the file of the repository prepares the room of a plan and of a plan review and of no other stage, and an unknown stage, a duplicate, a number or a text that is not a list is refused and named', () => {
  it('[AD-CLI-104] a list of known stages is kept as written (valid)', () => {
    expect(stagesOf({ roomPrepareStages: ['red-review', 'code-review'] })).toStrictEqual([
      'red-review',
      'code-review',
    ]);
  });

  it('[AD-CLI-105] an empty list is valid and prepares no stage (valid)', () => {
    expect(stagesOf({ roomPrepareStages: [] })).toStrictEqual([]);
  });

  it('[AD-CLI-106] the repository config prepares the room of a plan and of a plan review, the two stages with measurements (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.roomPrepareStages : undefined).toStrictEqual([
      'plan',
      'plan-review',
    ]);
  });

  it('[AD-CLI-107] an unknown stage name, a duplicate, an empty name, a number or a non-list is refused and named (invalid)', () => {
    for (const bad of [['planning'], ['plan', 'plan'], [''], [1], 'plan', null, ['plan', null]]) {
      expect(messageOf({ roomPrepareStages: bad })).toBe(
        'the config file has no valid roomPrepareStages',
      );
    }
  });

  it('[AD-CLI-108] a config with no roomPrepareStages prepares every stage as before (exceptional)', () => {
    const found = decodeConfig(withoutKey());
    expect(found.kind === 'ok' ? found.value.roomPrepareStages : undefined).toStrictEqual([
      ...WORK_STATE_NAMES,
    ]);
    expect(DEFAULT_ROOM_PREPARE_STAGES).toStrictEqual([...WORK_STATE_NAMES]);
  });
});
