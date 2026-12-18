/**
 * The Caller: the signed-in user making a call to a Callable.
 *
 * A Callable that requires a signed-in caller attaches
 * `Authenticated.Authenticated`. Its handler then reads the {@link Caller},
 * and a call without a valid ID token fails with
 * `CallableError.Unauthenticated` before the handler runs.
 *
 * @example Reading the Caller in a handler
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
 * @since 0.3.0
 */
import { Context } from "effect";
// oxlint-disable-next-line no-unused-vars
import type * as Authenticated from "./Authenticated.ts";

/**
 * The signed-in user making a call.
 *
 * **Details**
 *
 * A portable shape, not `firebase-admin`'s `DecodedIdToken`. There is no
 * constructor: {@link Authenticated.Authenticated} provides it from the
 * request, and a test provides a fake one from a stub middleware Layer.
 *
 * @stability unstable
 * @category models
 * @since 0.3.0
 */
export interface Caller {
  /** The user's uid. */
  readonly uid: string;
  /** The decoded claims of the user's ID token. */
  readonly token: Readonly<Record<string, unknown>>;
  /** The ID token as the client sent it. */
  readonly rawToken: string;
}

/**
 * The service key of the {@link Caller}.
 *
 * @stability unstable
 * @category services
 * @since 0.3.0
 */
export const Caller: Context.Service<Caller, Caller> = Context.Service<Caller>(
  "@visiolab/effect-firebase/functions/Caller",
);
