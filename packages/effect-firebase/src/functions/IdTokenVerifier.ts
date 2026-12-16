/**
 * The ID Token Verifier: the service the server half of
 * `Authenticated.layer` verifies a Caller's Firebase ID token with.
 *
 * @example Verifying the Auth emulator's tokens
 * ```ts
 * import { Layer } from "effect";
 * import { Authenticated, IdTokenVerifier } from "@visiolab/effect-firebase/functions";
 *
 * const AuthenticatedLive = Authenticated.layer.pipe(
 *   Layer.provide(IdTokenVerifier.layerEmulator({ projectId: "demo-project" })),
 * );
 * ```
 *
 * @stability unstable
 * @since 0.4.0
 */
import { Context, Data, Effect, Layer, Redacted } from "effect";
import { SecureRandom, Signature } from "effect/crypto";
import type { HttpClient } from "effect/http";
import { Jwks } from "effect/jose";
import type * as Caller from "./Caller.ts";
// oxlint-disable-next-line no-unused-vars
import type * as IdToken from "./IdToken.ts";
import * as internal from "./internal/idToken.ts";

/**
 * An ID token that doesn't verify: badly formed, badly signed, expired, or
 * issued for another project.
 *
 * **Details**
 *
 * `message` says why, for the server's logs. `Authenticated.layer` logs it and
 * answers the call with `CallableError.Unauthenticated`, which never carries
 * it to the client. `cause` holds the `Schema.SchemaError` or `JoseError` the
 * token failed with, if it got as far as being decoded or verified.
 *
 * @stability unstable
 * @category errors
 * @since 0.4.0
 */
export class InvalidIdToken extends Data.TaggedError("InvalidIdToken")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

/**
 * The service key of the ID Token Verifier, which turns a Firebase ID token
 * into the {@link Caller.Caller} it names.
 *
 * **When to use**
 *
 * Provide it under `Authenticated.layer` with {@link layer}, or with
 * {@link layerEmulator} in tests. Implement it with `Layer.succeed` to verify
 * tokens some other way.
 *
 * **Details**
 *
 * `verify` takes the token as a `Redacted<string>`, so it isn't shown in clear
 * if logged. It succeeds with the Caller (`uid` from `sub`, the claims as
 * `token`, the token as `rawToken`) or fails with {@link InvalidIdToken}.
 *
 * @see {@link layer} for Firebase Auth's signed tokens
 * @see {@link layerEmulator} for the Auth emulator's unsigned tokens
 *
 * @stability unstable
 * @category services
 * @since 0.4.0
 */
export class IdTokenVerifier extends Context.Service<
  IdTokenVerifier,
  {
    readonly verify: (
      token: Redacted.Redacted<string>,
    ) => Effect.Effect<Caller.Caller, InvalidIdToken>;
  }
>()("@visiolab/effect-firebase/functions/IdTokenVerifier") {}

/**
 * Verifies the unsigned ID tokens of the Auth emulator and of
 * `IdToken.layerEmulator`.
 *
 * **When to use**
 *
 * Use in tests and local development, picked explicitly where the server's
 * layers are composed. Nothing switches to it from an environment variable.
 *
 * **Details**
 *
 * Accepts only tokens whose header has `alg: "none"`, and checks the same
 * claims Firebase does: `aud` is the project id, `iss` is
 * `https://securetoken.google.com/<projectId>`, `sub` is non-empty and at most
 * 128 characters, `exp` is in the future, `auth_time` is not, and `iat` is
 * neither in the future nor more than an hour old. Anything else fails with
 * {@link InvalidIdToken}.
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
 * @see {@link IdToken.layerEmulator} for minting the tokens it accepts
 * @see {@link layer} for the real, signed tokens of Firebase Auth
 *
 * @stability unstable
 * @category layers
 * @since 0.4.0
 */
export const layerEmulator = (options: {
  readonly projectId: string;
}): Layer.Layer<IdTokenVerifier> =>
  Layer.succeed(IdTokenVerifier, {
    verify: (token) =>
      Effect.mapError(
        internal.verifyUnsigned(options.projectId, Redacted.value(token)),
        (cause) => new InvalidIdToken({ message: cause.message, cause }),
      ),
  });

/**
 * Verifies the signed ID tokens Firebase Auth issues for `projectId`, against
 * Google's public keys.
 *
 * **When to use**
 *
 * Use in production, under `Authenticated.layer`, with an `HttpClient` that
 * can reach `www.googleapis.com`.
 *
 * **Details**
 *
 * Fetches the key set of `securetoken@system.gserviceaccount.com` on first use
 * and caches it for ten minutes, refetching sooner for a key id it doesn't
 * know. Accepts only RS256 tokens signed by a key in that set, and checks the
 * same claims as {@link layerEmulator}: `aud` is the project id, `iss` is
 * `https://securetoken.google.com/<projectId>`, `sub` is non-empty and at most
 * 128 characters, `exp` is in the future, `auth_time` is not, and `iat` is
 * neither in the future nor more than an hour old. Anything else, including a key set it can't fetch, fails with
 * {@link InvalidIdToken}. It doesn't check whether a token was revoked.
 *
 * A key set reached through a redirect is rejected. Give it a client that
 * doesn't follow redirects, such as `FetchHttpClient.layer` with
 * `FetchHttpClient.RequestInit` set to `{ redirect: "manual" }`, so the
 * redirected request is never sent.
 *
 * @example Verifying Firebase Auth's tokens
 * ```ts
 * import { Layer } from "effect";
 * import { FetchHttpClient } from "effect/http";
 * import { Authenticated, IdTokenVerifier } from "@visiolab/effect-firebase/functions";
 *
 * const AuthenticatedLive = Authenticated.layer.pipe(
 *   Layer.provide(IdTokenVerifier.layer({ projectId: "my-project" })),
 *   Layer.provide(FetchHttpClient.layer),
 *   Layer.provide(Layer.succeed(FetchHttpClient.RequestInit, { redirect: "manual" })),
 * );
 * ```
 *
 * @see {@link layerEmulator} for the Auth emulator's unsigned tokens
 *
 * @stability unstable
 * @category layers
 * @since 0.4.0
 */
export const layer = (options: {
  readonly projectId: string;
}): Layer.Layer<IdTokenVerifier, never, HttpClient.HttpClient> =>
  Layer.effect(
    IdTokenVerifier,
    Effect.map(Effect.context<Jwks.Jwks | Signature.Signature>(), (context) => ({
      verify: (token: Redacted.Redacted<string>) =>
        internal.verifySigned(options.projectId, Redacted.value(token)).pipe(
          Effect.provideContext(context),
          Effect.mapError((cause) => new InvalidIdToken({ message: cause.message, cause })),
        ),
    })),
  ).pipe(
    Layer.provide(
      Layer.mergeAll(
        Layer.orDie(Jwks.layerRemote({ url: internal.googleJwksUrl })),
        Signature.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto)),
      ),
    ),
  );
