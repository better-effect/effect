# better-effect.website

This app is the documentation site of [better-effect](https://github.com/better-effect/effect). It uses Astro and Starlight. The site is not deployed yet.

## Run it

You need Node 24 or newer and pnpm. Run the commands from the root of the repository.

```sh
pnpm install
pnpm nx dev website
pnpm nx run-many -t lint,typecheck,test,build -p website
```

The second command starts the local server. The third runs the lint hosts, the type check, the tests and the build.

## Contribute

The rules of the repository are in [AGENTS.md](../../AGENTS.md). Issues and plans live in [better-effect/effect](https://github.com/better-effect/effect/issues).

## License

MIT.
