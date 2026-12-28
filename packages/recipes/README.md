# @better-effect/recipes

The tests of the recipes. The package is private and is never published.

`docs-ci` runs these tests and checks that each library has one exact version.

## Add a recipe

1. Make one folder for the recipe under `test/`.
2. Put the tests into files that end with `.spec.ts`. Use Rstest only.
3. Add the library of the recipe to `devDependencies` in `package.json`.
4. Write an exact version, such as `1.2.3`. Do not use `^`, `~`, a range, a tag or `latest`.
5. Run `pnpm install` to refresh the lockfile.
6. Run `pnpm nx run recipes:test`.

## Run the gate

```sh
pnpm nx run tools:docs-ci
```
