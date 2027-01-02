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

## Follow the conventions

`pnpm nx run tools-repo-checks:test` checks these rules.

1. Run the op with `fakeClock` of `@better-effect/test`, and leave out its option `sleep`. Use no timer, no `Date.now` and no `DEFAULT_CLOCK`.
2. Put the id of the S-rule in the title of its test, such as `[S-http-01]`. The `it` with the id stands in a file that ends with `.spec.ts`.
3. Write a test for each S-rule of an area. The first test of an area starts it.
4. Import retry numbers from the policies module. Write none in a recipe.

## Run the gate

```sh
pnpm nx run tools:docs-ci
```
