---
"@visiolab/effect-firebase": minor
---

Remove Function Groups (ADR 0022). `FunctionGroup` and `FirebaseFunction` are gone, and `DocumentTrigger.toLayer`, `serve` and `deployment` take the trigger alone: declare a trigger under its full deployed name, such as `DocumentTrigger.created("posts-onCreated", Posts)`, instead of adding it to a group. `DocumentTrigger.Handler` takes the trigger's name alone, and a trigger no longer has a `kind`.
