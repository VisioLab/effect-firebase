/**
 * The Callable Client: calls Callables over Firebase's callable protocol with
 * Effect's `HttpClient`, through a handle for each Callable and no Firebase
 * SDK.
 *
 * @example Calling a Callable
 * ```ts
 * import { Effect, Layer, Schema } from "effect";
 * import { FetchHttpClient } from "effect/http";
 * import { Callable, CallableClient } from "@visiolab/effect-firebase/functions";
 *
 * const GetUser = Callable.make("users-get", {
 *   payload: { id: Schema.String },
 *   success: Schema.String,
 * });
 *
 * const program = Effect.gen(function* () {
 *   const getUser = yield* CallableClient.make(GetUser);
 *   return yield* getUser({ id: "ada" });
 * }).pipe(
 *   Effect.scoped,
 *   Effect.provide(
 *     CallableClient.layer({ projectId: "my-project", region: "europe-west1" }).pipe(
 *       Layer.provide(FetchHttpClient.layer),
 *     ),
 *   ),
 * );
 * ```
 *
 * @stability unstable
 * @since 0.4.0
 */
import type { Effect, Layer, Scope } from "effect";
import type { HttpClient } from "effect/http";
import type { Rpc, RpcClient, RpcClientError } from "effect/rpc";
// oxlint-disable-next-line no-unused-vars
import type * as Callable from "./Callable.ts";
// oxlint-disable-next-line no-unused-vars
import type * as CallableServer from "./CallableServer.ts";
import * as internal from "./internal/callableClient.ts";

/**
 * Calls deployed Callables at
 * `https://<region>-<projectId>.cloudfunctions.net/<name>`.
 *
 * **When to use**
 *
 * Use to call the Callables of a project's region from Effect. Use
 * {@link layerEmulator} instead to call the Functions emulator or a local
 * server.
 *
 * **Details**
 *
 * Each call is one `POST` of `{ data }`, the encoded Payload, through the
 * `HttpClient` it requires. Every header on the Effect RPC request is sent as
 * an HTTP header. A `{ result }` answer is decoded as the success value. An
 * `{ error }` answer fails the call with the declared error its `details`
 * decode to, by `_tag` and whatever its code. `details` that decode to no
 * declared error are a defect: the `Schema.SchemaError` of their decode. An
 * `{ error }` answer without `details` is a defect too: an `Error` named
 * `ResponseError` with the error's message and `{ code }` as its `cause`,
 * where `code` is Firebase's code for the error's `status`. An answer that is
 * neither, such as the HTML `404` page of a wrong URL, is the same
 * `ResponseError` defect, whose code is Firebase's code for the HTTP status
 * (`internal` for a `2xx`). A request that gets no answer, such as one that
 * fails on the network, is an `RpcClientError`.
 *
 * @example Calling a Callable in a region
 * ```ts
 * import { Layer } from "effect";
 * import { FetchHttpClient } from "effect/http";
 * import { CallableClient } from "@visiolab/effect-firebase/functions";
 *
 * const CallablesLive = CallableClient.layer({
 *   projectId: "my-project",
 *   region: "europe-west1",
 * }).pipe(Layer.provide(FetchHttpClient.layer));
 * ```
 *
 * @see {@link layerEmulator} for calling the emulator or a local server
 * @see {@link make} for the handle a Callable is called through
 * @see {@link CallableServer.toHttpEffect} for serving a Callable
 *
 * @stability unstable
 * @category layers
 * @since 0.4.0
 */
export const layer = (options: {
  readonly projectId: string;
  readonly region: string;
}): Layer.Layer<RpcClient.Protocol, never, HttpClient.HttpClient> =>
  internal.layer(`https://${options.region}-${options.projectId}.cloudfunctions.net`);

/**
 * Calls Callables served by the Functions emulator, or any local server, at
 * `http://<host>:<port>/<projectId>/<region>/<name>`.
 *
 * **When to use**
 *
 * Use in tests and local development. Use {@link layer} instead to call
 * deployed Callables.
 *
 * **Details**
 *
 * Behaves as {@link layer} in every other way.
 *
 * @example Calling a Callable in the emulator
 * ```ts
 * import { Layer } from "effect";
 * import { FetchHttpClient } from "effect/http";
 * import { CallableClient } from "@visiolab/effect-firebase/functions";
 *
 * const CallablesLive = CallableClient.layerEmulator({
 *   projectId: "demo-project",
 *   region: "europe-west1",
 *   host: "127.0.0.1",
 *   port: 5001,
 * }).pipe(Layer.provide(FetchHttpClient.layer));
 * ```
 *
 * @see {@link layer} for calling deployed Callables
 *
 * @stability unstable
 * @category layers
 * @since 0.4.0
 */
export const layerEmulator = (options: {
  readonly projectId: string;
  readonly region: string;
  readonly host: string;
  readonly port: number;
}): Layer.Layer<RpcClient.Protocol, never, HttpClient.HttpClient> =>
  internal.layer(`http://${options.host}:${options.port}/${options.projectId}/${options.region}`);

/**
 * A function that calls one Callable: it takes the Payload and succeeds with
 * what the Callable succeeds with.
 *
 * **Details**
 *
 * It fails with the Callable's declared errors, those of its middleware, and
 * an `RpcClientError` when the request gets no answer. Everything else it
 * needs was settled by {@link make}.
 *
 * @stability unstable
 * @category models
 * @since 0.4.0
 */
export type Handle<R extends Rpc.Any> = (
  payload: Rpc.PayloadConstructor<R>,
) => RpcClient.RpcClient.Result<R, RpcClientError.RpcClientError, false, false>;

/**
 * Makes the {@link Handle} an app calls one Callable through.
 *
 * **When to use**
 *
 * Use to call a Callable from Effect. Make each handle once, such as while
 * building the Layer of the service that calls it, and call it as often as
 * needed.
 *
 * **Details**
 *
 * It requires the connection, from {@link layer} or {@link layerEmulator},
 * the client half of each middleware the Callable carries, such as
 * `Authenticated.layerClient`, and a `Scope`, which the handle stops working
 * after it closes. A Callable is still an Effect `Rpc`, so
 * `RpcClient.make` over an `RpcGroup` of Callables calls them too.
 *
 * @example Calling a Callable through its handle
 * ```ts
 * import { Effect, Layer, Schema } from "effect";
 * import { FetchHttpClient } from "effect/http";
 * import { Callable, CallableClient } from "@visiolab/effect-firebase/functions";
 *
 * const GetUser = Callable.make("users-get", {
 *   payload: { id: Schema.String },
 *   success: Schema.String,
 * });
 *
 * const program = Effect.gen(function* () {
 *   const getUser = yield* CallableClient.make(GetUser);
 *   return yield* getUser({ id: "ada" });
 * }).pipe(
 *   Effect.scoped,
 *   Effect.provide(
 *     CallableClient.layer({ projectId: "my-project", region: "europe-west1" }).pipe(
 *       Layer.provide(FetchHttpClient.layer),
 *     ),
 *   ),
 * );
 * ```
 *
 * @see {@link Callable.make} for declaring the Callable
 * @see {@link layer} for the connection it calls through
 * @see {@link CallableServer.toHttpEffect} for serving the Callable
 *
 * @stability unstable
 * @category constructors
 * @since 0.4.0
 */
export const make: <R extends Rpc.Any>(
  callable: R,
) => Effect.Effect<Handle<R>, never, RpcClient.Protocol | Rpc.MiddlewareClient<R> | Scope.Scope> =
  internal.make;
