# Schema: a task

- A task only orders. It is a file in `ai-sdlc/tasks/`, or the file `task.md` in the docs folder of a job.
- The title is "Task:", then a verb phrase.
- The steps are one numbered list inside the tags `<steps>` and `</steps>`.
- Each step is one path: a responsibility, a route or another task.
- A step that names another task runs the whole list of that task. Then the next step follows.
- "Go back to your task" means: go to the step after the one that sent you.
- A step can be one plain sentence about the order, such as "Start again at 2."
- A task holds no condition about the item, no work and no knowledge.
