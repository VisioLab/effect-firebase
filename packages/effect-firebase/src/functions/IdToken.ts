/**
 * The ID Token: where the client half of `Authenticated.layerClient` gets the
 * Caller's Firebase ID token for each call.
 *
 * @example Reading the token from your own source
 * ```ts
 * import { Effect, Layer, Option } from "effect";
 * import { IdToken } from "@visiolab/effect-firebase/functions";
 *
 * declare const currentToken: () => Promise<string | undefined>;
 *
 * const IdTokenLive = Layer.succeed(IdToken.IdToken, {
 *   get: Effect.promise(currentToken).pipe(Effect.map(Option.fromUndefinedOr)),
 * });
 * ```
 *
 * @stability unstable
 * @since 0.4.0
 */
import { Context, Effect, Layer, type Option } from "effect";
// oxlint-disable-next-line no-unused-vars
import type * as IdTokenVerifier from "./IdTokenVerifier.ts";
import * as internal from "./internal/idToken.ts";

/**
 * The service key of the ID Token, which gives the signed-in user's Firebase
 * ID token, or `none` when no one is signed in.
 *
 * **When to use**
 *
 * Provide it under `Authenticated.layerClient`: implement it with
 * `Layer.succeed` or `Layer.effect` over your token source, such as Firebase
 * Auth's `getIdToken()`, or use {@link layerEmulator} in tests.
 *
 * **Details**
 *
 * `get` runs once per call and its token is sent as is: the library doesn't
 * cache, refresh or retry it, which is the source's job. `none` fails the call
 * with `CallableError.Unauthenticated` before any request is sent. Provide
 * another ID Token around a single call to make it as another user.
 *
 * @example Calling as another user
 * ```ts
 * import { Effect, Layer, Option } from "effect";
 * import { IdToken } from "@visiolab/effect-firebase/functions";
 *
 * const asGrace = <A, E, R>(call: Effect.Effect<A, E, R>) =>
 *   Effect.provideService(call, IdToken.IdToken, {
 *     get: Effect.succeed(Option.some("grace's token")),
 *   });
 * ```
 *
 * @see {@link layerEmulator} for a token the emulator verifier accepts
 *
 * @stability unstable
 * @category services
 * @since 0.4.0
 */
export class IdToken extends Context.Service<
  IdToken,
  { readonly get: Effect.Effect<Option.Option<string>> }
>()("@visiolab/effect-firebase/functions/IdToken") {}

/**
 * Signs in as `uid` with an unsigned ID token, the kind the Auth emulator
 * issues.
 *
 * **When to use**
 *
 * Use in tests and local development to call as a signed-in user without the
 * Auth emulator, against a server on `IdTokenVerifier.layerEmulator`.
 *
 * **Details**
 *
 * Mints a fresh token on every call, valid for an hour, issued for
 * `projectId`, with `claims` as custom claims. The registered claims (`iss`,
 * `aud`, `sub`, `iat`, `exp`, `auth_time`) always win over `claims`. Only the
 * emulator verifier accepts it.
 *
 * @example Calling as a signed-in user
 * ```ts
 * import { Layer } from "effect";
 * import { Authenticated, IdToken } from "@visiolab/effect-firebase/functions";
 *
 * const AuthenticatedClientLive = Authenticated.layerClient.pipe(
 *   Layer.provide(
 *     IdToken.layerEmulator({ projectId: "demo-project", uid: "ada", claims: { role: "admin" } }),
 *   ),
 * );
 * ```
 *
 * @see {@link IdTokenVerifier.layerEmulator} for verifying the tokens it mints
 *
 * @stability unstable
 * @category layers
 * @since 0.4.0
 */
export const layerEmulator = (options: {
  readonly projectId: string;
  readonly uid: string;
  readonly claims?: Readonly<Record<string, unknown>> | undefined;
}): Layer.Layer<IdToken> =>
  Layer.succeed(IdToken, { get: Effect.asSome(internal.mintUnsigned(options)) });
