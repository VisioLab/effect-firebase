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
import { Context, Data, Effect, Layer } from "effect";
import type * as Caller from "./Caller.ts";
import * as internal from "./internal/idToken.ts";

/**
 * An ID token that doesn't verify: badly formed, badly signed, expired, or
 * issued for another project.
 *
 * **Details**
 *
 * `message` says why, for the server's logs. `Authenticated.layer` logs it and
 * answers the call with `CallableError.Unauthenticated`, which never carries
 * it to the client.
 *
 * @stability unstable
 * @category errors
 * @since 0.4.0
 */
export class InvalidIdToken extends Data.TaggedError("InvalidIdToken")<{
  readonly message: string;
}> {}

/**
 * The service key of the ID Token Verifier, which turns a Firebase ID token
 * into the {@link Caller.Caller} it names.
 *
 * **When to use**
 *
 * Provide it under `Authenticated.layer` with {@link layerEmulator}. Implement
 * it with `Layer.succeed` to verify tokens some other way.
 *
 * **Details**
 *
 * `verify` succeeds with the Caller (`uid` from `sub`, the claims as `token`,
 * the token as `rawToken`) or fails with {@link InvalidIdToken}.
 *
 * @see {@link layerEmulator} for the Auth emulator's unsigned tokens
 *
 * @stability unstable
 * @category services
 * @since 0.4.0
 */
export class IdTokenVerifier extends Context.Service<
  IdTokenVerifier,
  {
    readonly verify: (token: string) => Effect.Effect<Caller.Caller, InvalidIdToken>;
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
 * 128 characters, `exp` is in the future, and `iat` and `auth_time` are not.
 * Anything else fails with {@link InvalidIdToken}.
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
 *
 * @stability unstable
 * @category layers
 * @since 0.4.0
 */
export const layerEmulator = (options: {
  readonly projectId: string;
}): Layer.Layer<IdTokenVerifier> =>
  Layer.succeed(IdTokenVerifier)({
    verify: (token) =>
      Effect.mapError(
        internal.verifyUnsigned(options.projectId, token),
        (message) => new InvalidIdToken({ message }),
      ),
  });
