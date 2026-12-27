import { describe, expect, it } from '@rstest/core';
import { err, fakeClock, run } from '@better-effect/kernel';
import { StateError, boundedEvidence } from '@better-effect/zf-model';
import { eventLine, makeLog } from '../src/log.ts';
import { maskedText } from '../src/log-mask.ts';

const value = 'w'.repeat(24);
const github = `ghp_${'a'.repeat(36)}`;
const model = `sk-ant-${'b'.repeat(24)}`;
const jwt = `eyJ${'c'.repeat(20)}.${'d'.repeat(20)}.${'e'.repeat(12)}`;

function json(blank: string): string {
  return `{"GH_TOKEN"${blank}:${blank}"${value}","issue":7}`;
}

describe('probe', () => {
  it('JSON blanks', () => {
    for (const blank of ['\t', '\n  ', '\r\n  ']) {
      expect(maskedText(json(blank))).toBe(json(blank).replace(value, '***'));
      const twice = JSON.stringify(json(blank));
      expect(maskedText(twice)).toBe(twice.replace(value, '***'));
      expect(boundedEvidence(twice)).toBe(twice.replace(value, '[token]'));
      expect(boundedEvidence(json(blank))).not.toContain(value);
    }
  });

  it('headers', () => {
    const texts = [
      `x-api-key:\t${value}`,
      `Authorization:\tBasic ${value}`,
      `Authorization: Basic\t${value}`,
      `x-api-key: "${value}"`,
      `x-api-key: '${value}'`,
      `Authorization: Foo ${value}`,
      `${github}\naUtHoRiZaTiOn: ${value}`,
      `${model}\r\naUtHoRiZaTiOn: ${value}`,
      `${jwt}\taUtHoRiZaTiOn: ${value}`,
    ];
    for (const text of texts) {
      for (const out of [maskedText(text), boundedEvidence(text), JSON.stringify(text)]) {
        if (out !== JSON.stringify(text)) expect(out).not.toContain(value);
      }
      expect(maskedText(JSON.stringify(text))).not.toContain(value);
    }
    expect(maskedText(`Authorization: ${value} rejected`)).toBe('Authorization: *** rejected');
    expect(boundedEvidence(`Authorization: ${value} rejected`)).toBe(
      'Authorization: [token] rejected',
    );
  });

  it('split signature and two tokens', () => {
    const split = `${jwt}\neyJ${value}`;
    expect(maskedText(split)).toBe('***');
    expect(boundedEvidence(split)).toBe('[token]');
    expect(maskedText(`${jwt}\n${jwt}`)).toBe('***\n***');
    expect(boundedEvidence(`${jwt}\n${jwt}`)).not.toContain('ddd');
  });

  it('hostile text stays fast', () => {
    const texts = [
      `${jwt}${'\neyJaaaaaaaa'.repeat(10_000)}`,
      `Authorization:${'\\t'.repeat(50_000)}`,
      `"GH_TOKEN"${'\\n'.repeat(50_000)}`,
    ];
    const before = Date.now();
    for (const text of texts) maskedText(text);
    expect(Date.now() - before).toBeLessThan(2000);
  });

  it('event fields and the failed write', async () => {
    const said = `error ${github}`;
    for (const field of ['event', 'slot', 'runId', 'state']) {
      const line = eventLine('t', { event: 'e', issue: 7, [field]: said });
      expect(line).toContain('error ***');
      expect(line).not.toContain(github);
    }
    for (const quiet of [true, false]) {
      const errors: string[] = [];
      const log = makeLog({
        append: () => async () =>
          err(new StateError({ message: `write failed ${github}`, file: 'f', problems: [] })),
        clock: fakeClock({ now: 0 }),
        out: () => {},
        err: (line) => errors.push(line),
        quiet: () => quiet,
      });
      log.event({ event: 'one' });
      expect((await run(log.flush())).kind).toBe('ok');
      expect(errors).toStrictEqual(['contribute: the event log was not written: write failed ***']);
    }
  });
});
