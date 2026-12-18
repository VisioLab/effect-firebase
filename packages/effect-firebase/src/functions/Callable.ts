/**
 * Callables: Functions the client calls by name, declared once and
 * implemented as Effect RPC.
 *
 * @example Declaring and implementing a Callable
 * ```ts
 * import { Effect, Schema } from "effect";
 * import { Callable } from "@visiolab/effect-firebase/functions";
 *
 * const GetUser = Callable.make("users-get", {
 *   payload: { id: Schema.String },
 *   success: Schema.String,
 * });
 *
 * const GetUserLive = Callable.toLayer(GetUser, ({ id }) => Effect.succeed(`user ${id}`));
 * ```
 *
 * @stability unstable
 * @since 0.4.0
 */
import { type Effect, type Layer, Schema, type Scope } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";
// oxlint-disable-next-line no-unused-vars
import type * as CallableClient from "./CallableClient.ts";
// oxlint-disable-next-line no-unused-vars
import type * as CallableError from "./CallableError.ts";
// oxlint-disable-next-line no-unused-vars
import type * as CallableServer from "./CallableServer.ts";

/**
 * Declares a Callable: its name, its Payload, what it succeeds with and the
 * errors it can fail with.
 *
 * **When to use**
 *
 * Use to declare a Callable in a contract the server and its clients share.
 *
 * **Details**
 *
 * The name is the name the Callable is deployed under, written out in full,
 * such as `users-get`. The Callable is a plain Effect `Rpc`: attach
 * middleware with its `middleware` method, such as `Authenticated`, and an
 * `RpcClient` can call it.
 *
 * `error` takes one schema or, as `HttpApiEndpoint` does, an array of them,
 * declared as their union. A declared error answers with the Firebase code of
 * its `callableErrorCode` annotation, else that of the nearest union it is a
 * member of, or `internal` without one.
 *
 * @example Declaring a Callable
 * ```ts
 * import { Schema } from "effect";
 * import { Authenticated, Callable, CallableError } from "@visiolab/effect-firebase/functions";
 *
 * const DeleteUser = Callable.make("users-delete", {
 *   payload: { id: Schema.String },
 *   error: CallableError.PermissionDenied,
 * }).middleware(Authenticated.Authenticated);
 * ```
 *
 * @example Declaring several errors
 * ```ts
 * import { Schema } from "effect";
 * import { Callable, CallableError } from "@visiolab/effect-firebase/functions";
 *
 * class NameTaken extends Schema.TaggedError<NameTaken>()(
 *   "NameTaken",
 *   { name: Schema.String },
 *   { callableErrorCode: "already-exists" },
 * ) {}
 *
 * const Register = Callable.make("users-register", {
 *   payload: { name: Schema.String },
 *   error: [NameTaken, CallableError.PermissionDenied],
 * });
 * ```
 *
 * @see {@link toLayer} for implementing the Callable
 * @see {@link CallableServer.toHttpEffect} for serving it
 * @see {@link CallableClient.make} for calling it
 * @see {@link CallableError.errorCode} for setting a declared error's Firebase code
 *
 * @stability unstable
 * @category constructors
 * @since 0.4.0
 */
export const make = <
  const Name extends string,
  Payload extends Schema.Top | Schema.Struct.Fields = Schema.Void,
  Success extends Schema.Top = Schema.Void,
  const Error extends Schema.Top | ReadonlyArray<Schema.Top> = Schema.Never,
>(
  name: Name,
  options?: {
    readonly payload?: Payload;
    readonly success?: Success;
    readonly error?: Error;
  },
): ReturnType<
  typeof Rpc.make<
    Name,
    Payload,
    Success,
    Error extends ReadonlyArray<Schema.Top> ? Schema.Union<Error> : Error,
    false
  >
> =>
  Rpc.make<
    Name,
    Payload,
    Success,
    Error extends ReadonlyArray<Schema.Top> ? Schema.Union<Error> : Error,
    false
  >(name, { ...options, error: errorSchema(options?.error) as never });

const errorSchema = (
  error: Schema.Top | ReadonlyArray<Schema.Top> | undefined,
): Schema.Top | undefined =>
  error === undefined || Schema.isSchema(error) ? error : Schema.Union(error);

/**
 * Implements a Callable: the handler that answers its calls, as the Layer
 * {@link CallableServer.toHttpEffect} reads it from.
 *
 * **When to use**
 *
 * Use to implement one Callable. Pass an Effect that builds the handler when
 * it needs services, so they are read once when the Layer is built.
 *
 * **Details**
 *
 * The handler gets the decoded Payload and Effect RPC's request options, such
 * as the request's headers. The services its Effect requires become the
 * Layer's, and so does what the build Effect requires, except a `Scope`,
 * which is the Layer's own. A build Effect that fails fails the Layer.
 *
 * @example Implementing a Callable
 * ```ts
 * import { Effect, Schema } from "effect";
 * import { Callable } from "@visiolab/effect-firebase/functions";
 *
 * const GetUser = Callable.make("users-get", {
 *   payload: { id: Schema.String },
 *   success: Schema.String,
 * });
 *
 * const GetUserLive = Callable.toLayer(GetUser, ({ id }) => Effect.succeed(`user ${id}`));
 * ```
 *
 * @example Building the handler from services
 * ```ts
 * import { Context, Effect, Schema } from "effect";
 * import { Callable } from "@visiolab/effect-firebase/functions";
 *
 * class Greeting extends Context.Service<Greeting, string>()("app/Greeting") {}
 *
 * const Greet = Callable.make("greet", {
 *   payload: { name: Schema.String },
 *   success: Schema.String,
 * });
 *
 * const GreetLive = Callable.toLayer(
 *   Greet,
 *   Effect.gen(function* () {
 *     const greeting = yield* Greeting;
 *     return ({ name }) => Effect.succeed(`${greeting}, ${name}`);
 *   }),
 * );
 * ```
 *
 * @see {@link make} for declaring the Callable
 * @see {@link CallableServer.toHttpEffect} for serving it with this Layer
 *
 * @stability unstable
 * @category layers
 * @since 0.4.0
 */
export const toLayer = <
  R extends Rpc.Any,
  Handler extends RpcGroup.HandlerFrom<R, R["_tag"]>,
  EX = never,
  RX = never,
>(
  callable: R,
  build: Handler | Effect.Effect<Handler, EX, RX>,
): Layer.Layer<
  Rpc.Handler<R["_tag"]>,
  EX,
  Exclude<RX, Scope.Scope> | RpcGroup.HandlerServices<R, R["_tag"], Handler>
> => RpcGroup.make(callable).toLayerHandler(callable._tag, build);
