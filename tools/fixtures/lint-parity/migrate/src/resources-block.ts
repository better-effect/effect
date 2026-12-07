// oxfmt-ignore
export const seeded = Effect.acquireUseRelease(makeTemp, (dir) => { const file = join(dir, 'secret.txt'); return write(file); }, (dir) => Effect.sync(() => rm(dir)));
