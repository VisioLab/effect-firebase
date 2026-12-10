# Classifying a comment

Read each comment against its code, and against `docs/adr/` (a comment that restates an ADR is a Tautology). Check a claim with grep or `git log -S` before calling it Stale.

## What the `comments/no-comments` rule leaves alone

These are not comments for this purpose; leave them as they are:

- JSDoc on exported declarations of public modules (`packages/*/src/**` outside `internal/`), on members of exported interfaces and classes, on `export * as` re-exports, inside `declare module` augmentations, and the file header. The website's API reference is generated from it.
- Tool directives: `// @ts-expect-error <fragment>`, `// @effect-diagnostics…`, `// oxlint-disable…`, `/// <reference …>`, `/* @__PURE__ */`, and exactly `/** @internal */`. The `@internal` tag is load-bearing for `effecttsgo/api-stability-leak`: when a block holds `@internal` plus prose, cut it to `/** @internal */`.

## Categories

| Category        | The comment…                                                                                                                                       | Action                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Tautology       | repeats what the code, its names, its types or a test's name already say. Section dividers count.                                                  | Delete.                               |
| Stale           | refers to code, behaviour, versions or files that no longer exist or no longer hold.                                                               | Delete.                               |
| Excuse          | justifies a cast, workaround, `TODO` or known bug that ought to be fixed ("the compiler cannot check this, so…", "Known issue: …").                | Delete and file an issue.             |
| Decision Record | records an important, non-obvious decision: without it, a competent maintainer would plausibly "fix" the code into a bug or redo an investigation. | Delete and move the text into an ADR. |

A workaround for an external limitation that is the right fix (an SDK quirk, an emulator gap) is a Decision Record, not an Excuse.

Two further outcomes, used sparingly:

- **Encode**: a small, local, behaviour-preserving change makes the code say it: rename a test, variable or helper. Still record the category.
- **Keep**: you cannot classify it with confidence. Leave it; the baseline holds it. Say why in the report.

## Recording

- **Excuse**: an issue per [`docs/agents/issue-tracker.md`](../../../docs/agents/issue-tracker.md), labelled `needs-triage` (plus `bug` or `enhancement`). Title in the imperative. Body: the problem, a suggested fix, the original comment quoted, and a permalink to it on `main` (`https://github.com/VisioLab/effect-firebase/blob/<sha>/<path>#L<line>`, the sha from before the deletion). Search open issues first; when one already tracks it, comment there instead.
- **Decision Record**: fold it into the ADR of its theme in `docs/adr/`, or start a new one per [`domain-modeling/ADR-FORMAT.md`](../domain-modeling/ADR-FORMAT.md). Name the module, function or test it applies to (not a line number), so a reader of that code can find the why.
