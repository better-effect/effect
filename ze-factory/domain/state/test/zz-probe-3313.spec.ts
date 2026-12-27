import { describe, expect, it } from '@rstest/core';
import { boundedEvidence } from '@better-effect/zf-model';
import { maskedText } from '../src/log-mask.ts';
import { eventLine } from '../src/log.ts';

const word = 'w'.repeat(24);
const github = `ghp_${'a'.repeat(36)}`;
const model = `sk-ant-${'b'.repeat(40)}`;
const jwtHead = `eyJ${'c'.repeat(20)}.${'d'.repeat(20)}.${'e'.repeat(12)}`;

describe('temporary probe of review round 5', () => {
  it('[PRB-01] a control between a word and a credential keeps it masked in evidence (invalid)', () => {
    const shapes = [
      github,
      model,
      `${jwtHead}`,
      `AKIA${'A'.repeat(16)}`,
      `GH_TOKEN=${word}`,
      `x-api-key: ${word}`,
    ];
    for (const control of ['\u0000', '\f', '\u007f', '\u000b', '\n', '\t']) {
      for (const shape of shapes) {
        const kept = boundedEvidence(`error${control}${shape}`);
        expect(kept).toContain('[token]');
        expect(kept).not.toContain(shape.slice(-12));
      }
    }
    expect(boundedEvidence(`error\u0000${model}`)).toBe('error[token]');
    expect(boundedEvidence(`GH_TOKEN=${word}\f${word}`)).toBe('GH_TOKEN=[token]');
  });

  it('[PRB-02] a value that is no string under a secret name is masked in JSON text (invalid)', () => {
    for (const name of ['password', 'GH_TOKEN', 'apiKey']) {
      for (const value of [72390541, [word, ']'], { text: `${word}"}` }]) {
        const text = JSON.stringify({ [name]: value, issue: 7 });
        expect(maskedText(text)).toBe(`{"${name}":"***","issue":7}`);
        expect(boundedEvidence(text)).toBe(`{"${name}":"[token]","issue":7}`);
        expect(maskedText(JSON.stringify(text))).toBe(
          JSON.stringify(`{"${name}":"***","issue":7}`),
        );
      }
    }
    expect(maskedText('{"tokens":1200,"key":"f1","password":null}')).toBe(
      '{"tokens":1200,"key":"f1","password":null}',
    );
  });

  it('[PRB-03] a standalone bearer value is masked and the punctuation stays (invalid)', () => {
    expect(maskedText(`denied BEARER ${word} today`)).toBe('denied BEARER *** today');
    expect(maskedText(`denied Bearer\t${word} today`)).toBe('denied Bearer\t*** today');
    expect(maskedText('denied Bearer sample123')).toBe('denied Bearer ***');
    expect(maskedText(`denied Bearer ${word}, try later`)).toBe('denied Bearer ***, try later');
    expect(maskedText('the bearer of the claim is worker-1')).toBe(
      'the bearer of the claim is worker-1',
    );
  });

  it('[PRB-04] a split signature before the end of a sentence is masked whole (invalid)', () => {
    const text = `${jwtHead}\neyJ${word}. Retry`;
    expect(maskedText(text)).toBe('***. Retry');
    expect(boundedEvidence(text)).toBe('[token]. Retry');
    expect(maskedText(`${jwtHead}\n${jwtHead}`)).toBe('***\n***');
  });

  it('[PRB-05] a token as a property name is masked (invalid)', () => {
    const line = eventLine('2026-12-27T00:00:00.000Z', {
      event: 'env',
      detail: { nested: [{ [github]: 1, issue: 7 }], '***': 2, [model]: 3 },
    });
    expect(line).toContain('"detail":{"nested":[{"***":1,"issue":7}],"***":2,"*** (2)":3}');
  });

  it('[PRB-06] a link with no credential stays as it is (valid)', () => {
    const links = [
      'https://host.test:8443?email=octo@example.org',
      'https://host.test:8443#octo@example.org',
      'https://authorization:443/path',
    ];
    for (const link of links) {
      expect(maskedText(link)).toBe(link);
      expect(boundedEvidence(link)).toBe(link);
    }
    expect(maskedText(`https://x:ab@${word}@h.example/r`)).toBe('https://x:***@h.example/r');
    expect(maskedText(`Authorization: ${word}`)).toBe('Authorization: ***');
  });

  it('[PRB-07] hostile long texts are masked fast (exceptional)', () => {
    const texts = [
      '"password":['.repeat(5000),
      `${jwtHead}${'\neyJaaaaaaaa.'.repeat(4000)}`,
      'authorization'.repeat(5000),
      `://${'a.'.repeat(30_000)}`,
      'Bearer '.repeat(9000),
    ];
    const started = Date.now();
    for (const text of texts) maskedText(text);
    expect(Date.now() - started).toBeLessThan(4000);
  });
});
