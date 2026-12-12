# Check every route

## When

- You validate the process documents.

## Do

- Open each file in `ai-sdlc/routes/`.
- Check that the title starts with "Route:".
- Check that each line starts with "When" or "Otherwise".
- Check that each line ends with one path to read, or with "go back to your task".
- Check that the last line starts with "Otherwise".
- Check that only the last line starts with "Otherwise".

## Do not

- Do not fix a file. Only report.

## Then

- Write each failure as one line: the file, then the rule that it breaks.
- Go back to your task.

## Knowledge

- `ai-sdlc/common-knowledge/schemas/route.md`
