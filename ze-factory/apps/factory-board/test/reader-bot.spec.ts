import { describe, expect, it } from '@rstest/core';
import { trustFromFile } from '@better-effect/tools-pick';
import { BOARD_CONFIG } from '../src/config.ts';
import { EMPTY_MEMORY, readOnce } from '../src/index.ts';
import { C1, C2, depsOf, fakeFetch, gql, gqlPull, json, restOf, routed } from './reader-rig.ts';

describe('factory board reader and the bot of the runner: unit tests generated from this BDD description: Given comments and pulls by the bot of the runner, by another bot and by a user with the name of the bot, When the reader reads once, Then only the bot of the runner reads as the login that it acts for', () => {
  it('[FBR-24] a comment and a pull of the bot of the runner have the login that it acts for as author, another bot and a user with the name of the bot keep their names, and the map is the one of the runner config (valid, invalid and exceptional)', async () => {
    const [bot = '', login] = Object.entries(BOARD_CONFIG.actsFor)[0] ?? [];
    const name = bot.replace('[bot]', '');
    const { fetch } = fakeFetch(
      routed({
        repo: () =>
          json([
            { ...restOf(C1), user: { login: bot } },
            { ...restOf(C2), user: { login: 'other[bot]' } },
          ]),
        graphql: () =>
          json(
            gql({
              pulls: [
                { ...gqlPull(1), author: { __typename: 'Bot', login: name } },
                { ...gqlPull(2), author: { __typename: 'Bot', login: 'other' } },
                { ...gqlPull(3), author: { __typename: 'User', login: name } },
              ],
            }),
          ),
      }),
    );
    const memory = await readOnce(depsOf(fetch), EMPTY_MEMORY);
    const authors = new Map(memory.comments.map((comment) => [comment.id, comment.author]));
    expect([authors.get(1), authors.get(2)]).toStrictEqual([login, 'other[bot]']);
    expect(memory.pulls.map((pull) => pull.author)).toStrictEqual([login, 'other[bot]', name]);
    expect(trustFromFile().actsFor).toStrictEqual(BOARD_CONFIG.actsFor);
  });
});
