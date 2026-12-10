---
"@visiolab/effect-firebase": minor
---

The typed reference types move out of `Collection` into the modules named after them, next to their guards, `Equivalence` and `Order`. This is a breaking change:

- `Collection.DocumentReference` → `DocumentReference.DocumentReference`
- `Collection.CollectionReference` → `CollectionReference.CollectionReference`
- `Collection.fromPath` → `DocumentReference.fromPath`

The types and `fromPath` behave as before.
