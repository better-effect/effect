# Schema: a responsibility

- A responsibility only does work. It is a file in `ai-sdlc/responsibilities/<folder>/`.
- The folder is the state in which the responsibility starts, or the area when no state fits.
- The name starts with a verb and names one outcome.
- Each section is inside a pair of tags. A section has no Markdown heading.
- `<when>`: the conditions that must be true. When one is false, you are in the wrong file.
- `<do>`: the steps, in order, in plain terms.
- `<do-not>`: what is forbidden. Optional.
- `<then>`: the next file for each outcome, or "go back to your task".
- `<knowledge>`: exact knowledge files. Never a folder.
- The order is: when, do, do-not, then, knowledge.
- It holds no command, no label name, no marker format, no tool name and no number.
- It names no role. Any agent can hold it.
- Some repetition between files is allowed.
