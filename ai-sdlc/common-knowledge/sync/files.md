# Sync files

- The start: the Drive doc "G0 Index" and the newest handoff.
- The mirror: `docs/architecture/**`, one Markdown file for each doc.
- The first line and the state paragraph of `docs/architecture/README.md` hold the handoff, the date and the highest decision id.
- Code is not on Drive. Sync never writes `docs/conversion/` or `docs/specs/`.
- The priority of new spec work: P0 for a break of `main` or CI. P1 for dogfood work and for lint work. Otherwise intake decides.
