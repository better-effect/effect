import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/core';
import { z } from 'zod/mini';
import { ConfigError, config } from '../src/index.ts';
import { throwNow } from '../../kernel/test/support/ops.ts';
import { assertFailure } from '../../kernel/test/support/outcomes.ts';

const Login = z.object({ password: z.string().check(z.minLength(8, 'too short')) });

describe('config/config-error', () => {
  it('[B-Config-coreother01-17] [regression] the message comes from the issues, is not enumerable and stays the same when the cause is replaced', () => {
    const first = new Error('first');
    const second = new Error('second');
    const issues = [
      { message: 'must be text', path: ['database', 'host'] },
      { message: 'must be a number', path: ['PORT'] },
    ];
    const failure = new ConfigError({ issues, cause: first });
    const message = 'database.host: must be text\nPORT: must be a number';
    expect(failure.message).toBe(message);
    expect(Object.keys(failure)).toStrictEqual(['issues']);
    expect(failure.cause).toBe(first);
    expect(Reflect.set(failure, 'cause', second)).toBe(true);
    expect(failure.cause).toBe(second);
    expect(failure.message).toBe(message);
    const asError: Error = failure;
    expect(asError.toString()).toBe(`ConfigError: ${message}`);
  });

  it('[B-Config-coreother01-18] [regression] an error of another copy of the package is recognised by its name and keeps its cause', async () => {
    const thrown = { code: 'EACCES' };
    const foreign = Object.assign(new Error('from another copy'), {
      name: 'ConfigError',
      issues: [{ message: 'no file', path: ['file'] }],
      cause: thrown,
    });
    const failure = assertFailure(await run(config(Login, () => throwNow(foreign))));
    expect(foreign).not.toBeInstanceOf(ConfigError);
    expect(failure).toBe(foreign);
    expect(failure.cause).toBe(thrown);
  });

  it('[CNFG-02] [regression] toJSON gives exactly the name and the issues, also when a cause is there', () => {
    const issues = [{ message: 'must be text', path: ['HOST'] }];
    const plain = new ConfigError({ issues });
    const caused = new ConfigError({ issues, cause: new Error('disk is gone') });
    const wire = { name: 'ConfigError', issues: [{ message: 'must be text', path: ['HOST'] }] };
    expect(caused.toJSON()).toStrictEqual(wire);
    expect(plain.toJSON()).toStrictEqual(wire);
    expect([Object.hasOwn(plain, 'cause'), Object.hasOwn(caused, 'cause')]).toStrictEqual([
      false,
      true,
    ]);
  });

  it('[CNFG-03] [regression] the message and the JSON of a source failure do not hold the text of the thrown error', async () => {
    const thrown = new Error('token-4711 was refused');
    const failure = assertFailure(await run(config(Login, () => throwNow(thrown))));
    expect(failure.cause).toBe(thrown);
    expect(failure.message).toBe('the config source failed');
    expect(JSON.stringify(failure)).toBe(
      '{"name":"ConfigError","issues":[{"message":"the config source failed","path":[]}]}',
    );
  });

  it('[CNFG-13] [regression] a rejected input value is in neither the message nor the JSON when the validator does not repeat it', async () => {
    const failure = assertFailure(await run(config(Login, { password: 'hunter2' })));
    expect(failure.message).toBe('password: too short');
    expect(JSON.stringify(failure)).toBe(
      '{"name":"ConfigError","issues":[{"message":"too short","path":["password"]}]}',
    );
  });

  it('[CNFG-14] [regression] a later change of the list or of a path that the caller passed does not change the issues', () => {
    const path = ['database'];
    const issues = [{ message: 'must be a group', path }];
    const failure = new ConfigError({ issues });
    path.push('host');
    issues.push({ message: 'added later', path: ['PORT'] });
    expect(failure.issues).toStrictEqual([{ message: 'must be a group', path: ['database'] }]);
  });

  it('[CNFG-24] [regression] a message that the caller gives wins over the text of the issues and stays out of the JSON', () => {
    const issues = [{ message: 'must be text', path: ['HOST'] }];
    const failure = new ConfigError({ issues, message: 'the settings are wrong' });
    expect(failure.message).toBe('the settings are wrong');
    expect(failure.toJSON()).toStrictEqual({ name: 'ConfigError', issues });
  });
});
