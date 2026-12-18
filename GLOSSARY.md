# effect-firebase

Effect services over the Firebase Admin and client SDKs, with a portable core that code can be written against once and run on either.

## Language

### Services

**Firestore**:
The portable Firestore service: only what both SDKs can do, with the same meaning on each. Unqualified, it always means this one.
_Avoid_: core Firestore, generic Firestore, base Firestore

**Admin Firestore**:
A **Firestore** that also offers what only the Admin SDK can do.
_Avoid_: SDK Firestore, server Firestore

**Client Firestore**:
A **Firestore** that also offers what only the client SDK can do.
_Avoid_: SDK Firestore, web Firestore

**In-memory Firestore**:
A **Firestore** that keeps its documents in the running process instead of a database, standing in for either SDK when testing **Portable code**.
_Avoid_: fake Firestore, mock Firestore, test Firestore, emulator

**Portable code**:
Code that asks only for **Firestore** and so runs against either SDK.
_Avoid_: generic code, shared code

**Transaction**:
The portable reads and writes a single Firestore transaction is made of, as handed to its body.

**Admin Transaction**:
A **Transaction** that can also read every document in a collection or a **Collection Group**.

### Collections

**Collection Group**:
The collections the model defines under one collection id, wherever each sits, read together as one. Each document read through it still belongs to the one collection it lives in.
_Avoid_: group query, all collections named X

**Collection Key**:
A name for one collection the model defines that a model's own fields can use before that collection exists, such as a user's reference to another user. A **Document Reference** typed through it is the same as one typed by the collection.
_Avoid_: collection type, collection handle, collection ref

### Reads

**Document Snapshot**:
What reading one document hands back: either an existing document or a missing one.

**Query Snapshot**:
What reading many documents at once hands back, holding the documents as one result.
_Avoid_: document list, docs array

**Snapshot Metadata**:
What the client SDK reports about where a snapshot came from: whether it was served from the local cache, and whether it reflects writes not yet acknowledged by the server.

### Values

**Firestore Value**:
A value as Firestore stores it, independent of either SDK: a scalar, a timestamp, a geopoint, a **Document Path**, bytes, a sentinel, or an array or map of Firestore Values.
_Avoid_: encoded value, SDK value, raw value

**Document Reference**:
A reference to a document in a collection the model defines, and so typed by what that document holds. It is not a **Firestore Value**: Firestore stores it as its **Document Path**.

**Document Path**:
A reference to a document as Firestore stores it: the document's path and nothing else, saying nothing of what the document holds.
_Avoid_: untyped reference, reference value, raw reference

**Firestore Order**:
The order Firestore sorts **Firestore Values** in: by type first, then within each type, such as a **Document Path** segment by segment.
_Avoid_: natural order, sort order

### Writes

**Shared Field**:
A field every member of a union holds, and so one a document holding the union can be patched at without knowing which member it holds, with a value every member accepts and stores the same way.
_Avoid_: common field

### Functions

**Function**:
A server function declared once by its name and what runs it: a call from the client for a **Callable**, a **Task** enqueued to it for a **Task Queue**, a change to a document for a **Document Trigger**. Its name is the name it is deployed under, and each Function is deployed on its own.
_Avoid_: cloud function, endpoint

### Callables

**Callable**:
A **Function** the client calls by name, declared once as its name, its **Payload**, what it succeeds with and the errors it can fail with.
_Avoid_: endpoint, callable function (for the declaration)

**Payload**:
What a **Callable** is called with, or what a **Task** carries to its **Task Queue**.
_Avoid_: request, input, data

**Callable Handler**:
What runs on the server to answer calls to one **Callable**.
_Avoid_: implementation, resolver

**Callable Function**:
The deployed Firebase function that serves exactly one **Callable**.
_Avoid_: cloud function, onCall export

**Callable Client**:
The connection an app calls its **Callables** through, to the Callable Functions of one project in one region, or to the emulator.
_Avoid_: stub, proxy

**Callable Middleware**:
What runs around every call to the **Callables** it is attached to, once the **Payload** has been read. It can reject the call, or tell the **Callable Handler** more about it, and the errors it can fail with are part of each Callable it is attached to. It may also have a half on the client that adds to every call, such as the token that names the **Caller**.
_Avoid_: guard, interceptor

**Caller**:
The signed-in user making a call to a **Callable**.
_Avoid_: user, current user, auth

### Task Queues

**Task Queue**:
A **Function** that runs once for each **Task** enqueued to it, and runs a Task again until it succeeds or the queue gives up on it. The queue it is fed from is named after it.
_Avoid_: job queue, worker, background function

**Task**:
One **Payload** enqueued to a **Task Queue**, delivered at least once, no earlier than the time it was scheduled for.
_Avoid_: job, message

### Document Triggers

**Document Trigger**:
A **Function** that runs when a document in one defined collection is created, updated, deleted, or written in any of those ways.
_Avoid_: firestore trigger, listener, onDocument function
