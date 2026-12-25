---
'@better-effect/lint': minor
---

`strict-type-checked` enables the 62 remaining rules of the typescript-eslint config `strict-type-checked`, and `promise-function-async`, `prefer-readonly` and `no-shadow`. Each rule has a note that says what is wrong and how to correct it. `no-confusing-void-expression` accepts an arrow function that returns a void call. The other presets do not change.

The rules `no-unused-vars`, `no-unused-expressions`, `no-useless-constructor`, `no-array-constructor`, `require-await` and `no-shadow` have a rule of the same name in ESLint. When your config also turns the ESLint rule on, turn it off, or both report the same code.
