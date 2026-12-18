/**
 * Firebase Auth for Callables as one Effect RPC middleware: its server half
 * verifies the Caller's ID token, and its client half sends it.
 *
 * @example Requiring a signed-in Caller
 * ```ts
 * import { Effect, Schema } from "effect";
 * import { Rpc, RpcGroup } from "effect/rpc";
 * import { Authenticated, Caller } from "@visiolab/effect-firebase/functions";
 *
 * const Users = RpcGroup.make(Rpc.make("whoAmI", { success: Schema.String }))
 *   .prefix("users-")
 *   .middleware(Authenticated.Authenticated);
 *
 * const UsersLive = Users.toLayer({
 *   "users-whoAmI": () => Effect.map(Effect.service(Caller.Caller), ({ uid }) => uid),
 * });
 * ```
 *
 * @stability unstable
 * @since 0.4.0
 */
import { Array, Effect, Layer, Option, Schema, SchemaGetter, SchemaTransformation } from "effect";
import { Headers } from "effect/http";
import { RpcMiddleware } from "effect/rpc";
import * as CallableError from "./CallableError.ts";
import * as Caller from "./Caller.ts";
import * as IdToken from "./IdToken.ts";
import * as IdTokenVerifier from "./IdTokenVerifier.ts";

/**
 * The middleware that requires a signed-in Caller and provides the
 * {@link Caller.Caller} to the handler.
 *
 * **When to use**
 *
 * Attach it with `.middleware(Authenticated)` to every Callable, or every
 * Callable Group, that only a signed-in user may call.
 *
 * **Details**
 *
 * Fails with `CallableError.Unauthenticated` on both sides: on the server for
 * a missing or malformed `Authorization` header or a token that doesn't
 * verify, on the client when no one is signed in. It is required for the
 * client, so `RpcClient.make` doesn't compile without {@link layerClient}.
 * Serve it with {@link layer}.
 *
 * @example Attaching it to one Callable
 * ```ts
 * import { Schema } from "effect";
 * import { Rpc, RpcGroup } from "effect/rpc";
 * import { Authenticated } from "@visiolab/effect-firebase/functions";
 *
 * const Users = RpcGroup.make(
 *   Rpc.make("whoAmI", { success: Schema.String }).middleware(Authenticated.Authenticated),
 *   Rpc.make("count", { success: Schema.Number }),
 * ).prefix("users-");
 * ```
 *
 * @see {@link layer} for its server half
 * @see {@link layerClient} for its client half
 *
 * @stability unstable
 * @category middleware
 * @since 0.4.0
 */
export class Authenticated extends RpcMiddleware.Service<
  Authenticated,
  { provides: Caller.Caller; clientError: CallableError.Unauthenticated }
>()("@visiolab/effect-firebase/functions/Authenticated", {
  error: CallableError.Unauthenticated,
  requiredForClient: true,
}) {}

const Scheme = Schema.String.pipe(
  Schema.decodeTo(Schema.String, SchemaTransformation.toLowerCase()),
  Schema.decodeTo(Schema.Literal("bearer")),
);

const SchemeSpacesAndToken = Schema.TupleWithRest(Schema.Tuple([Scheme]), [
  Schema.Literal(""),
  Schema.NonEmptyString,
]);

const BearerToken = Schema.String.pipe(
  Schema.decodeTo(Schema.Array(Schema.String), {
    decode: SchemaGetter.split({ separator: " " }),
    encode: SchemaGetter.transform(Array.join(" ")),
  }),
  Schema.decodeTo(SchemeSpacesAndToken),
  Schema.decodeTo(Schema.NonEmptyString, {
    decode: SchemaGetter.transform(Array.lastNonEmpty),
    encode: SchemaGetter.transform((token) => ["bearer", token] as const),
  }),
  Schema.decodeTo(Schema.RedactedFromValue(Schema.String)),
);

const AuthorizationHeader = Schema.Struct({ authorization: BearerToken });

/**
 * The server half of {@link Authenticated}: verifies the call's ID token and
 * provides the Caller it names.
 *
 * **When to use**
 *
 * Provide it where `CallableServer.toHttpEffect` serves a Callable that
 * {@link Authenticated} is attached to, over an `IdTokenVerifier`.
 *
 * **Details**
 *
 * Reads `Authorization: Bearer <token>` as RFC 9110 defines it: `Bearer` in
 * any case, then one or more spaces, then the token. It hands the token to the
 * `IdTokenVerifier` as a `Redacted<string>`. A missing or malformed header or
 * a token that doesn't verify fails the call with
 * `CallableError.Unauthenticated` (401). The reason is logged as a warning and
 * never sent to the client. A malformed header is logged without its value.
 *
 * @example Serving with the emulator's tokens
 * ```ts
 * import { Layer } from "effect";
 * import { Authenticated, IdTokenVerifier } from "@visiolab/effect-firebase/functions";
 *
 * const AuthenticatedLive = Authenticated.layer.pipe(
 *   Layer.provide(IdTokenVerifier.layerEmulator({ projectId: "demo-project" })),
 * );
 * ```
 *
 * @see {@link layerClient} for the client half that sends the token
 *
 * @stability unstable
 * @category layers
 * @since 0.4.0
 */
export const layer: Layer.Layer<Authenticated, never, IdTokenVerifier.IdTokenVerifier> =
  Layer.effect(
    Authenticated,
    Effect.gen(function* () {
      const verifier = yield* IdTokenVerifier.IdTokenVerifier;
      const callerOf = (headers: Headers.Headers) =>
        Schema.decodeUnknownEffect(AuthorizationHeader)(headers).pipe(
          Effect.mapError(
            () =>
              new IdTokenVerifier.InvalidIdToken({
                message: "The Authorization header isn't Bearer <ID token>",
              }),
          ),
          Effect.flatMap(({ authorization }) => verifier.verify(authorization)),
          Effect.tapError((error) =>
            Effect.logWarning(`Rejected an unauthenticated call: ${error.message}`),
          ),
          Effect.mapError(() => new CallableError.Unauthenticated({ message: "Unauthenticated" })),
        );
      return (effect, { headers }) =>
        Effect.provideServiceEffect(effect, Caller.Caller, callerOf(headers));
    }),
  );

/**
 * The client half of {@link Authenticated}: sends the `IdToken`'s token with
 * every call.
 *
 * **When to use**
 *
 * Provide it next to the `CallableClient` layer wherever `RpcClient.make`
 * builds a client for Callables that {@link Authenticated} is attached to.
 *
 * **Details**
 *
 * Gets a token from the `IdToken` on every call and sends it as
 * `Authorization: Bearer <token>`. When the `IdToken` gives `none`, the call
 * fails with `CallableError.Unauthenticated` and no request is sent. An
 * `IdToken` provided around a call takes precedence over the one this layer
 * was built with. Effect's `Headers` redact `authorization` when they are
 * logged, traced or turned into JSON, so the token isn't shown in clear unless
 * `Headers.CurrentRedactedNames` is set to a list without it.
 *
 * @example Calling the emulator as a signed-in user
 * ```ts
 * import { Effect, Layer, Schema } from "effect";
 * import { FetchHttpClient } from "effect/http";
 * import { Rpc, RpcClient, RpcGroup } from "effect/rpc";
 * import { Authenticated, CallableClient, IdToken } from "@visiolab/effect-firebase/functions";
 *
 * const Users = RpcGroup.make(Rpc.make("whoAmI", { success: Schema.String }))
 *   .prefix("users-")
 *   .middleware(Authenticated.Authenticated);
 *
 * const ClientLive = Layer.mergeAll(
 *   CallableClient.layerEmulator({
 *     projectId: "demo-project",
 *     region: "europe-west1",
 *     host: "127.0.0.1",
 *     port: 5001,
 *   }).pipe(Layer.provide(FetchHttpClient.layer)),
 *   Authenticated.layerClient.pipe(
 *     Layer.provide(IdToken.layerEmulator({ projectId: "demo-project", uid: "ada" })),
 *   ),
 * );
 *
 * const program = Effect.gen(function* () {
 *   const users = yield* RpcClient.make(Users);
 *   return yield* users["users-whoAmI"]();
 * }).pipe(Effect.scoped, Effect.provide(ClientLive));
 * ```
 *
 * @see {@link layer} for the server half that verifies the token
 *
 * @stability unstable
 * @category layers
 * @since 0.4.0
 */
export const layerClient: Layer.Layer<
  RpcMiddleware.ForClient<Authenticated>,
  never,
  IdToken.IdToken
> = RpcMiddleware.layerClient(Authenticated, ({ request, next }) =>
  Effect.gen(function* () {
    const { get } = yield* IdToken.IdToken;
    const token = yield* get;
    if (Option.isNone(token))
      return yield* new CallableError.Unauthenticated({ message: "Unauthenticated" });
    return yield* next({
      ...request,
      headers: Headers.set(request.headers, "authorization", `Bearer ${token.value}`),
    });
  }),
);
