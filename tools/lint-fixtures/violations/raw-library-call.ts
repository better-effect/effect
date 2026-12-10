import { op } from '@better-effect/core';
import { client } from '@aws-sdk/client-dynamodb';

export const read = op('read')(async () => {
  await client.send({});
});
