---
status: accepted
---

# Functions are declared, implemented, served and called one at a time

Every deployed Firebase function serves exactly one Function: a Callable needs its own `cloudfunctions.net/<name>` URL for native SDK clients (ADR 0021), and a Task Queue's queue is named after its function. Effect's collections, `RpcGroup` and `HttpApiGroup`, mean "served together", which a Function never is, so a group in the API suggested a deployment that cannot exist. Every kind of Function therefore follows the same four steps, each taking a single declaration:

| Step      | Shape                                | Callable                           | Task Queue                           |
| --------- | ------------------------------------ | ---------------------------------- | ------------------------------------ |
| Declare   | a value named by its deployed name   | `Callable.make("users-create", …)` | `TaskQueue.make("images-resize", …)` |
| Implement | `toLayer(declaration, handler)`      | `Callable.toLayer`                 | `TaskQueue.toLayer`                  |
| Serve     | `toHttpEffect(declaration)`          | `CallableServer.toHttpEffect`      | `TaskQueueServer.toHttpEffect`       |
| Call      | `make(declaration)` returns a handle | `CallableClient.make`              | `TaskQueueClient.make`               |

The modules split as Effect RPC's do (`Rpc` and `RpcGroup`, `RpcServer`, `RpcClient`): a kind's own module holds what needs no transport, its declaration and `toLayer`, so a client imports it from a shared contract without the server's protocol, and the `Server` and `Client` modules hold the two ends of the transport.

**Declare.** A declaration's name is its deployed function id, written out in full, so nothing maps between the two. Each kind has its own constructor in its own module, shaped by what it is, as `DocumentTrigger.created` is, so a contract says what each declaration is. `Callable.make` takes what `Rpc.make` takes and returns a plain `Rpc`, so a Callable is still Effect RPC (ADR 0021): `Rpc.middleware` and `RpcClient` work on it unchanged, and the module forwards nothing else of `Rpc`. Callables are not named through `RpcGroup.prefix`.

**Implement.** `toLayer` follows `RpcGroup.toLayer` and `Workflow.toLayer`: it takes the handler or an Effect that builds it, runs that Effect once when the Layer is built with `Scope` taken out of its requirements, and provides the handler under a key built from the declaration's name. What the delivery says beyond the Payload, such as a Callable's headers or a Task's retry count, is the handler's second argument, as Rpc handlers get theirs, not a service. Each kind has its own `toLayer`, because the handler's signature and the service it provides differ by kind, as `RpcGroup`, `Entity`, `Toolkit` and `Workflow` each have their own in Effect; one `FirebaseFunction.toLayer` would pick the handler's type from the kind with a conditional type (ADR 0015). The mechanism is one internal helper the kinds share.

**Serve.** `toHttpEffect` takes one declaration and needs its handler from context, so every deploy entry reads the same: the server's `toHttpEffect`, then `Effect.provide` of the handler's Layer. Its `HttpEffect` is the `fetch` of one Alchemy `GCP.CloudFunctions.Function` whose `functionId` is the declaration's name. No server takes a collection; deploying several Functions means iterating over the declarations a contract module exports.

ADR 0023 adds a second host: `FirebaseFunctions` in `@visiolab/effect-firebase-functions` serves each declaration as an export `firebase deploy` discovers, one step per declaration, and `FirebaseFunctions.callable` runs `toHttpEffect` under `onCall`.

**Call.** A client's `make` takes one declaration and returns a handle, a function from the Payload (and the kind's options, such as a Task's delay) to the result, failing with the declared errors plus the kind's transport error. `make` needs the connection, a Layer per kind for production and the emulator (`CallableClient.layer`, `TaskQueueClient.layer`), and for a Callable the client halves of its middleware and a `Scope`; the handle needs nothing more per call. This is the shape of Firebase's own `httpsCallable` and `taskQueue(name)`, Alchemy's bindings and `HttpApiClient.endpoint`. `RpcClient.make` over a group of Callables still works, since they are Rpcs, but is not the documented way. Kinds nothing in an app can invoke, such as Document Triggers, have no client.

**No groups.** `FunctionGroup`, the Callable Group, and the `(group, name, handler)` overload of `DocumentTrigger.toLayer` go, and `FirebaseFunction` goes once no kind implements it. A contract is a module of exported declarations. Middleware is attached to each Rpc with `Rpc.middleware`.

**Later kinds.** Pub/Sub topics and Eventarc custom events also reach functions from app code, but one publish reaches every function subscribed to it. Their declaration is the topic, which a client's `make` takes, and a Function is declared as a subscriber of it; the four steps hold, but a Function there is not the only thing its declaration names.

## Considered Options

- **Every kind an Rpc, grouped in `RpcGroup`s.** A Task Queue has no answer anyone reads, a Document Trigger is not a call, and an `RpcClient` over a group holding both kinds could call a Task Queue's URL as a Callable.
- **Our own container over Rpc leaves**, as `cluster/Entity` builds an `RpcGroup` from `Rpc`s. It would hold every kind and derive a Callables-only group for clients, but it is the forwarding surface of prefix, middleware, annotations and `toLayer` ADR 0021 removed, to group what is never deployed together.
- **Calling with the declaration as an argument**, as `Workflow.execute` and `DurableQueue.process` do. A Callable's client is an `RpcClient`, which needs a `Scope` and starts a fiber, and its middleware's client halves would join every call's requirements; a handle settles both once. A direct call can be added later over a cached handle.
