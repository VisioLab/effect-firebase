---
"@visiolab/effect-firebase-admin": minor
"@visiolab/effect-firebase-client": minor
---

`AdminFirestoreValue.toConverter(db, collection)` and `ClientFirestoreValue.toConverter(db, collection)` build the SDK's own `FirestoreDataConverter` from a `Collection`, so SDK code such as queries, batches and `onSnapshot` reads and writes the collection's model through `withConverter`. Reads check that the document is in the collection and decode it through the model, throwing an `UndefinedCollectionError`, `FirestoreError` or `SchemaError`. Writes encode through the model's `read` codec. Merge sets and the SDK's own `FieldValue` sentinels throw; write those through `Firestore.setDoc` or `Firestore.updateDoc`. Only a collection whose model needs no services is accepted.
