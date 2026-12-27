# Effect dependency gate

The gate fails when the lockfile of the current directory contains `effect` or an `@effect/*`
package, unless the allow-list of the repository holds a valid entry for that package.

It is a local command. No workflow or CI job runs it. Each repository that chooses to run it owns
its allow-list.

## Run it

The entry is `tools/gates/effect-deny.mjs`, a committed bundle that imports only `node:` modules.
Take it from a pinned commit of the better-effect repository. Run it with plain `node` from the
root of the repository that you check. It needs no install.

| What                         | Command                                                   |
| ---------------------------- | --------------------------------------------------------- |
| Check the current directory  | `node <path to>/tools/gates/effect-deny.mjs`              |
| Use a named allow-list       | the same command with `EFFECT_ALLOW_LIST` set to the path |
| Rebuild the bundle (at home) | `pnpm nx run cli:effect-deny-bundle` in this repository   |

## Allow-list

| `EFFECT_ALLOW_LIST` | File that the gate reads                          | When the file does not exist |
| ------------------- | ------------------------------------------------- | ---------------------------- |
| not set, or empty   | `effect-allow-list.json` in the current directory | the list is empty            |
| a relative path     | that path, resolved against the current directory | exit code 2                  |
| an absolute path    | that path                                         | exit code 2                  |

The file is a JSON array. Each entry has these fields. Other fields are ignored.

| Field    | Value                                                                         |
| -------- | ----------------------------------------------------------------------------- |
| `name`   | The real package name, matched exactly. No prefix, wildcard or alias matches. |
| `until`  | A calendar date `YYYY-MM-DD`.                                                 |
| `reason` | A non-empty text.                                                             |

A name can stand in one entry only. A list with any error has no entries, and the gate exits
with code 2.

The date is in UTC. An entry is valid through the end of the day in `until`. While it is valid, each
run prints a WARNING line for the package. After that day the same match is an ERROR. To extend an
entry, set a new date and give a new reason.

The better-effect repository allows no exceptions: its own test checks that no default list
exists. Other repositories own their exceptions.

## Lockfiles

The gate checks the first file that exists, in this order, and reads no later one.

| File                | Supported shape                   |
| ------------------- | --------------------------------- |
| `pnpm-lock.yaml`    | pnpm lockfile, each YAML document |
| `package-lock.json` | npm `lockfileVersion` 1, 2 or 3   |
| `yarn.lock`         | yarn classic, and berry 4 to 8    |

A lockfile that the gate cannot read or does not recognise is an error. It never passes.

## Output and exit codes

Each line starts with `effect-deny:`. A finding names the dependency chain that leads to the
package. Control characters and Unicode line separators are printed as visible `\uNNNN` escapes.

| Exit code | Meaning                                                                              |
| --------- | ------------------------------------------------------------------------------------ |
| 0         | No Effect package, or every Effect chain has a valid entry.                          |
| 1         | An Effect package has no entry, or its entry expired.                                |
| 2         | Nothing could be checked: a bad or missing allow-list, or a missing or bad lockfile. |
