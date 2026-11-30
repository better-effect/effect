declare const main: unknown;
declare const impl: unknown;

const plain = { store: () => impl };
// oxfmt-ignore
export const exit = await run(main, plain);
