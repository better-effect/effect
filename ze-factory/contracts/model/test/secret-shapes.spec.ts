import { describe, expect, it } from '@rstest/core';
import { plainText, secretShapeIn } from '../src/index.ts';

const RANDOM = 'q7Zk2Lw9Xv4Tb8Rn3Mc6Yd1P';
const ESCAPE = '\u001B';

describe('the shapes of secrets: unit tests generated from this BDD description: Given a text that goes to a public place, When it holds a token, a key, a header or a random value of a secret name, Then the name of the shape comes back and never the value (SCS-01, SCS-02), a colour code inside a token hides nothing (SCS-03), and ordinary code, paths and short values are no secret (SCS-04, SCS-05)', () => {
  it.each([
    [`x ghp_${'a1'.repeat(18)}`, 'a GitHub token'],
    [`name_ghs_${'a1'.repeat(18)}`, 'a GitHub token'],
    [`github_pat_${'B_'.repeat(15)}`, 'a GitHub token'],
    [`sk-ant-${'a'.repeat(12)}`, 'an Anthropic key'],
    [`"sk-${'a'.repeat(24)}"`, 'an API key with sk-'],
    [`AKIA${'A'.repeat(16)}`, 'an AWS key id'],
    ['-----BEGIN RSA PRIVATE KEY-----', 'a private key'],
    ['-----BEGIN PRIVATE KEY-----', 'a private key'],
    [`bearer ${'a'.repeat(20)}`, 'a bearer token'],
    ['+  Authorization: x', 'an authorization header'],
    [`eyJ${'a'.repeat(10)}.${'b'.repeat(10)}.${'c'.repeat(10)}`, 'a JSON web token'],
    ['https://user:pass@host/x', 'a password in a URL'],
    [`npm_${'a'.repeat(36)}`, 'a service token'],
  ])('[SCS-01] a known shape is named: %s (valid)', (text, shape) => {
    expect(secretShapeIn(`before\n${text}\nafter`)).toBe(shape);
  });

  it.each([
    `+API_TOKEN=${RANDOM}`,
    `"clientSecret": "${RANDOM}"`,
    `password: '${RANDOM}'`,
    `const apiKey = "${RANDOM}";`,
  ])('[SCS-02] a random value of a secret name is found: %s (valid)', (text) => {
    expect(secretShapeIn(text)).toBe('a random value of a secret name');
  });

  it('[SCS-03] a colour code inside a token does not hide it (exceptional)', () => {
    const token = `ghp_${ESCAPE}[31m${'a1'.repeat(18)}${ESCAPE}[0m`;
    expect(plainText(token)).toBe(`ghp_${'a1'.repeat(18)}`);
    expect(secretShapeIn(token)).toBe('a GitHub token');
  });

  it.each([
    'const token = readToken();',
    "key: 'packages/a/src/version-2/deep/file.ts'",
    'cacheKey = `task-of-the-long-name-12`',
    `key: ${'a1'.repeat(15)}`,
    'key = makeSha256DigestOfTheContent(text)',
    'the task-is-a-long-name-of-a-risk-that-we-take',
    `sha: ${RANDOM}`,
    'https://example.com:8080/a@b',
  ])('[SCS-04] ordinary code is no secret: %s (invalid)', (text) => {
    expect(secretShapeIn(text)).toBeUndefined();
  });

  it('[SCS-05] an empty text and a value under the length are no secret (exceptional)', () => {
    expect(secretShapeIn('')).toBeUndefined();
    expect(secretShapeIn('token=a1b2c3')).toBeUndefined();
  });
});
