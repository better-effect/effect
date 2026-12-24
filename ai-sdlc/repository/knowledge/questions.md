# Question rules of this repository

## Comparisons in a question

- "Effect": how Effect does it, in our own words, with the docs URL or the source path. Or "none applies".
- "JS / platform" and "Rust": a short sample each. Or "none applies".

## Samples in a question

- TypeScript only. Never Python. Never Effect or anything built on it.
- Never the word "adapter" for our things.
- Named imports only.
- No `as`, except `as const` and `satisfies`.
- No `throw` and no `try`/`catch` outside the kernel. No bare `new Error`.
- No comments. Erasable syntax only. `switch` with `satisfies never`.
