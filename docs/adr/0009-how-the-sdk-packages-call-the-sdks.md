# How the SDK packages call the SDKs

The Admin and client packages are thin: each SDK call goes through one helper that turns what it throws or rejects with into the service's error, and each SDK value through one mapping to and from Firestore Values (ADR 0002). This records the rules those helpers follow and the SDK behaviour they rest on.

**Calls.** An SDK call is wrapped as `Effect.tryPromise(() => Promise.resolve(f()))` (`call` in each package's `firestore/internal/firestore.ts`, `call` in `Auth.make`). `Promise.resolve` covers the calls that hand back a plain value, and keeps a synchronous throw on the failure path rather than the defect one. Writes into a transaction are queued rather than sent, so they answer straight away, or throw where the transaction refuses them, and go through the same helper.

**Errors.** Only a call that failed is a `FirestoreError` or `AuthError`. Reaching for Firestore or Auth on an app already deleted is a wiring mistake, so it is a defect and stays out of those error channels (`Auth.test.ts`, `AdminFirestore.test.ts`). The `code` an error carries comes from the SDK:

- The client SDK names every failure, such as `permission-denied`, whether it raised it or the database did, so the client reads the code of any `FirebaseError`.
- The Admin SDK talks to Firestore over gRPC, whose statuses are numbered rather than named, so a code only comes back for failures the Admin SDK raises itself.
- `codeOf` in `packages/admin/src/internal/firebaseError.ts` does not use `instanceof FirebaseError`: firebase-admin 13 declares `FirebaseError` only as an interface, so `instanceof` throws there. Every Firebase error on 13 and 14 carries a string code prefixed with its service, which also tells it apart from Node's own codes such as `ECONNREFUSED`.
- A `CallableClient` call fails with what the SDK threw read back into the Callable's declared errors. The SDK appends the HTTP status to the message of an error built from an answer, as ` [<status>]`, and status 0 to a network failure; the errors it makes itself, such as its timeout or a cancellation, carry none. That suffix is the only way to tell a network failure from a server's `internal`, which is why the `firebase` peer range starts at 12.18 (ADR 0005).

**Opening a database.** Settings can only be handed to the SDK through `initializeFirestore`, which refuses a database already opened (the Admin SDK: opened with different settings). So `open` passes settings only when there are some: asking for the default database twice keeps working, and asking for it twice with settings that disagree is the mistake the SDK reports. The client connects the emulator after opening, which the SDK accepts as often as it is asked for the same one, but only before the database is first used. Neither `openDatabase` nor `Auth.make` adds a finalizer: the SDKs memoize a database or an Auth on the app itself, so there is nothing to release. On the client, deleting the app, which `App` does when it initialized it, also terminates the database.

**Values.**

- The Admin SDK reads bytes as a Node `Buffer`, which the Admin mapping rewraps as a plain `Uint8Array` over the same memory.
- The client SDK refuses a raw `Uint8Array`, as a custom object, so the client mapping writes bytes through its `Bytes`.
- The client mapping does not read sentinels back: a read never hands one back, and the names the SDK keeps them by are internal to it.

**Snapshots.** A client snapshot's Snapshot Metadata is copied out of the SDK's own object, so the snapshot holds, and prints, only its two fields (`snapshotMetadata.ts`). The core keeps such an extra on a key of its own that is not enumerable (`snapshotExtra.ts`), so it shows up once when the snapshot prints, alongside the snapshot's own fields rather than mixed into them. A transaction reads from the server alone and never holds pending writes of its own, so its metadata says nothing; a client transaction's `getDoc` leaves it out and hands back the portable snapshot.

**Listeners.** `streamFromListener` maps each snapshot inside the SDK's listener, so a snapshot that does not map fails the stream rather than throwing back into the SDK. Each read is decoded as it is pulled, so a reader that falls behind only decodes the latest one the listener kept.

**One object under both tags.** The Admin transaction core builds already has a `getDocs`, since the operations read many documents. It is branded in place, rather than copied, so one object sits under both the portable and the Admin key (ADR 0001).
