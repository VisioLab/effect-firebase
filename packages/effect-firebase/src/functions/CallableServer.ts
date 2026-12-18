/**
 * Serves one Callable of a Callable Group over Firebase's callable protocol,
 * as an Effect `HttpEffect` any host can run.
 *
 * @example Serving a Callable on a local port
 * ```ts
 * import { createServer } from "node:http";
 * import { NodeHttpServer } from "@effect/platform-node";
 * import { Effect, Layer, Schema } from "effect";
 * import { HttpServer } from "effect/http";
 * import { Rpc, RpcGroup } from "effect/rpc";
 * import { CallableServer } from "@visiolab/effect-firebase/functions";
 *
 * const Users = RpcGroup.make(
 *   Rpc.make("get", { payload: { id: Schema.String }, success: Schema.String }),
 * ).prefix("users-");
 *
 * const UsersLive = Users.toLayer({ "users-get": ({ id }) => Effect.succeed(`user ${id}`) });
 *
 * const Main = Layer.effectDiscard(
 *   Effect.flatMap(CallableServer.toHttpEffect(Users, "users-get"), HttpServer.serveEffect()),
 * ).pipe(
 *   Layer.provide(UsersLive),
 *   Layer.provide(NodeHttpServer.layer(createServer, { port: 8080 })),
 * );
 * ```
 *
 * @stability unstable
 * @since 0.4.0
 */
import type { Effect, Scope } from "effect";
import type { HttpServerRequest, HttpServerResponse } from "effect/http";
// oxlint-disable-next-line no-unused-vars
import type { HttpMiddleware } from "effect/http";
import type { Rpc, RpcGroup } from "effect/rpc";
// oxlint-disable-next-line no-unused-vars
import type { RpcServer } from "effect/rpc";
// oxlint-disable-next-line no-unused-vars
import type * as CallableClient from "./CallableClient.ts";
import * as internal from "./internal/callableServer.ts";

/**
 * Starts an Effect RPC server for the one Callable named by `tag` and returns
 * the `HttpEffect` that answers its calls over Firebase's callable protocol.
 *
 * **When to use**
 *
 * Use to serve a Callable that native Firebase SDK clients and
 * `CallableClient` call, for example as the `fetch` of an Alchemy
 * `GCP.CloudFunctions.Function`. Use `RpcServer.toHttpEffect` instead for a
 * server only Effect RPC clients speaking Effect's own protocol call.
 *
 * **Details**
 *
 * Run it once per process, in a `Scope`; the returned `HttpEffect` then
 * answers every request. It answers at any path. It requires only the handler,
 * middleware and services of the Callable named by `tag`, and `tag` must be in
 * the group.
 *
 * It answers as `firebase-functions`' `onCall` does, so native Firebase SDK
 * clients can't tell the two apart, except that it sets no CORS headers and
 * answers a preflight `OPTIONS` request `400`. A browser client, such as the
 * web SDK, needs CORS: compose `HttpMiddleware.cors` from `effect/http` onto
 * the returned `HttpEffect`, as for any `HttpEffect`. A request must be a `POST` with a JSON content type (a
 * charset is allowed) and a body holding only `data`, the encoded Payload;
 * anything else is answered `400` with an `INVALID_ARGUMENT` "Bad Request".
 * Numbers the iOS and Android SDKs send as `Int64Value` or `UInt64Value`
 * objects are unwrapped; one that isn't a number is answered `500` `INTERNAL`.
 * The Payload is decoded before the handler runs:
 *
 * - success is answered `200` with `{ result }`, the encoded success value,
 *   or `null` for none
 * - a Payload that doesn't decode is answered `400` with an
 *   `INVALID_ARGUMENT` error
 * - an error the Callable or its middleware declares is answered with the
 *   status of its `callableErrorCode` annotation, else that of the nearest
 *   union it is a member of, or `500` `INTERNAL` without one, as
 *   `{ error: { status, message, details } }`: `details` is the encoded
 *   error, `message` its `message` field, else its `_tag`
 * - a defect is answered `500` with an `INTERNAL` error and no details
 *
 * Each call runs in a span named `CallableFunction.<tag>`, with the attribute
 * `rpc.system: "firebase_callable"`, under the HTTP server span the host opens.
 *
 * @example Serving a Callable as an HttpEffect
 * ```ts
 * import { Effect, Schema } from "effect";
 * import { Rpc, RpcGroup } from "effect/rpc";
 * import { CallableServer } from "@visiolab/effect-firebase/functions";
 *
 * const Users = RpcGroup.make(
 *   Rpc.make("get", { payload: { id: Schema.String }, success: Schema.String }),
 * ).prefix("users-");
 *
 * const UsersLive = Users.toLayer({ "users-get": ({ id }) => Effect.succeed(`user ${id}`) });
 *
 * const httpEffect = CallableServer.toHttpEffect(Users, "users-get").pipe(
 *   Effect.provide(UsersLive),
 * );
 * ```
 *
 * @example Allowing browser clients with CORS
 * ```ts
 * import { Effect, Schema } from "effect";
 * import { HttpMiddleware } from "effect/http";
 * import { Rpc, RpcGroup } from "effect/rpc";
 * import { CallableServer } from "@visiolab/effect-firebase/functions";
 *
 * const Users = RpcGroup.make(
 *   Rpc.make("get", { payload: { id: Schema.String }, success: Schema.String }),
 * ).prefix("users-");
 *
 * const UsersLive = Users.toLayer({ "users-get": ({ id }) => Effect.succeed(`user ${id}`) });
 *
 * const httpEffect = CallableServer.toHttpEffect(Users, "users-get").pipe(
 *   Effect.map(
 *     HttpMiddleware.cors({
 *       allowedOrigins: ["https://app.example.com"],
 *       allowedMethods: ["POST"],
 *     }),
 *   ),
 *   Effect.provide(UsersLive),
 * );
 * ```
 *
 * @see {@link HttpMiddleware.cors} for answering preflights and setting the CORS headers a browser client needs
 * @see {@link RpcServer.toHttpEffect} for serving a whole group over Effect RPC's own protocol
 * @see {@link CallableClient.layer} for calling the Callable from Effect
 *
 * @stability unstable
 * @category constructors
 * @since 0.4.0
 */
export const toHttpEffect: <Rpcs extends Rpc.Any, const Tag extends Rpcs["_tag"]>(
  group: RpcGroup.RpcGroup<Rpcs>,
  tag: Tag,
) => Effect.Effect<
  Effect.Effect<
    HttpServerResponse.HttpServerResponse,
    never,
    Scope.Scope | HttpServerRequest.HttpServerRequest
  >,
  never,
  | Scope.Scope
  | Rpc.ToHandler<Extract<Rpcs, { readonly _tag: Tag }>>
  | Rpc.Middleware<Extract<Rpcs, { readonly _tag: Tag }>>
  | Rpc.ServicesServer<Extract<Rpcs, { readonly _tag: Tag }>>
> = internal.toHttpEffect;
