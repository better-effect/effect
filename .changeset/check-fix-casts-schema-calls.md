'@better-effect/cli': patch
---

Step 1 of `better-effect check --fix` now rewrites provably safe `as never` test arguments and extracts repeated schema calls from test files into `airlocks/` modules. It reports sites that need an agent to make the change by hand.
