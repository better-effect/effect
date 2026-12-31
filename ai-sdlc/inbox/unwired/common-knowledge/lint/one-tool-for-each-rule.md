# One tool for each rule

- rslint runs every third-party rule that it supports.
- oxlint runs our syntax rules and its own rules.
- ESLint runs our typed rules.
- A disable comment names the tool and gives a reason.
- ESLint leaves the repository lint only if a probe shows that our typed rules work under rslint.
- A rule gates all code from the day its sweep closes.
- Naming checks run in rslint and in `lint:api`.
- The formatter is oxfmt only.
