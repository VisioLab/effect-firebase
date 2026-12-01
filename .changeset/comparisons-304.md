---
"@visiolab/effect-firebase": minor
---

The new `DocumentReference` and `CollectionReference` modules hold what works on any typed reference. `DocumentReference.Equivalence` and `CollectionReference.Equivalence` check whether two references have the same path, whichever collection definitions built them, and `DocumentReference.Order` and `CollectionReference.Order` sort references by path in Firestore Order, as `DocumentPath.Order` sorts paths. `Equal.equals` on references stays strict: it compares the path and the definition, so a `HashSet` or `HashMap` still keeps references from different definitions apart. `Schema.toEquivalence` of a schema holding `FirestoreSchema.DocumentReference(…)` now compares references by path.

`Collection.isDocumentReference` and `Collection.isCollectionReference` are deprecated in favour of `DocumentReference.isDocumentReference` and `CollectionReference.isCollectionReference`, and will be removed in a later release.
