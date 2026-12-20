import { describe, expect, it } from '@rstest/core';
import { memorySessions } from '@better-effect/zf-harness-contract/testkit';
import { opencodeTelemetry } from '../src/otel/index.ts';

const HOME = '/home/kit';
const DATABASE = `${HOME}/.local/share/opencode/opencode.db`;
const SQL = "select directory from session_v2 where id = 'ses_1'";

describe('opencode sessions: unit tests generated from this BDD description: Given the database in which OpenCode keeps its sessions and the process name of the program, When the entry looks up the folder of a session, Then the folder is the answer of one query with the session name (OCS-01), a missing database, a session name with a quote or a path and an empty answer give no folder and send no such name to the query (OCS-02), and the entry names the opencode process and a shared process (OCS-03)', () => {
  it('[OCS-01] the folder of a session is the answer of the query on the database (valid)', () => {
    const { files, queries } = memorySessions({ [DATABASE]: '' }, { [SQL]: '/home/kit/work' });
    expect(opencodeTelemetry.sessionDirectory(files, HOME, 'ses_1', 0)).toBe('/home/kit/work');
    expect(queries).toStrictEqual([SQL]);
  });

  it('[OCS-02] a missing database, a hostile session name and an empty answer give no folder, and the hostile name reaches no query (invalid, exceptional)', () => {
    const present = memorySessions({ [DATABASE]: '' });
    expect(opencodeTelemetry.sessionDirectory(present.files, HOME, 'ses_1', 0)).toBeUndefined();
    expect(opencodeTelemetry.sessionDirectory(present.files, HOME, "x' or 1=1", 0)).toBeUndefined();
    expect(opencodeTelemetry.sessionDirectory(present.files, HOME, '../x', 0)).toBeUndefined();
    expect(present.queries).toStrictEqual([SQL]);
    const absent = memorySessions({});
    expect(opencodeTelemetry.sessionDirectory(absent.files, HOME, 'ses_1', 0)).toBeUndefined();
    expect(absent.queries).toStrictEqual([]);
  });

  it('[OCS-03] the entry names the opencode process and a shared process (valid)', () => {
    expect(opencodeTelemetry.processNames).toStrictEqual(['opencode']);
    expect(opencodeTelemetry.quirks.sharedProcess).toBe(true);
  });
});
