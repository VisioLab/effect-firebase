# What the Firestore codec accepts, and when snapshots decode

ADR 0002 makes Firestore a canonical format derived from plain Effect schemas. A few choices inside that derivation (`internal/firestoreValue.ts`) differ from `toCodecJson` on purpose:

- **`Schema.Any` is no escape hatch.** Under `toCodecJson` it takes anything; here it takes Firestore Values only, since the SDK mappings take nothing else. A field that must hold anything still holds only what Firestore can store.
- **Timestamps keep their nanoseconds as JSON.** The JSON form of a `Timestamp` is a struct of `seconds` and `nanoseconds`, not an ISO string, which would lose the digits finer than a millisecond.
- **Path patterns carry the `u` flag**, which `Schema.isPattern` needs to export them to JSON Schema, and escape segments with Effect's `RegExp.escape`, since the native one only exists from Node 24.

**Snapshots decode on demand.** `DocumentSnapshot.data` is a suspended getter rather than a field: nothing is decoded until it is asked for, and each run decodes again rather than replaying the first result of a schema that decodes synchronously. It decodes through the codec derived from the model, which is memoized, so only the first read pays for derivation.
