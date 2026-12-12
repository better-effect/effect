# Tracker queries

- Issues that wait on a person: `gh issue list -R $R --state open --label wait:owner --limit 500`.
- Close as not needed: `gh issue close <n> -R $R --reason "not planned" --comment "Not needed: <verdict link> (DL-468)"`.
- `R=better-effect/effect`.
