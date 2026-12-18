/**
 * Callables: Functions the client calls by name, declared once and
 * implemented as Effect RPC.
 *
 * @stability unstable
 * @since 0.4.0
 */
export * as Callable from "./Callable.ts";
/**
 * Errors of Callables: Firebase's error codes, and built-in errors that carry
 * them.
 *
 * @stability unstable
 * @since 0.3.0
 */
export * as CallableError from "./CallableError.ts";
/**
 * Serves one Callable over Firebase's callable protocol,
 * as an Effect `HttpEffect` any host can run.
 *
 * @stability unstable
 * @since 0.4.0
 */
export * as CallableServer from "./CallableServer.ts";
/**
 * The Callable Client: calls Callables over Firebase's callable protocol with
 * Effect's `HttpClient`, through a handle for each Callable.
 *
 * @stability unstable
 * @since 0.4.0
 */
export * as CallableClient from "./CallableClient.ts";
/**
 * Document Triggers: server functions that run when a document of a
 * collection changes.
 *
 * @stability unstable
 * @since 0.3.0
 */
export * as DocumentTrigger from "./DocumentTrigger.ts";
/**
 * Functions: what every kind of server function shares, whatever runs it.
 *
 * @stability unstable
 * @since 0.3.0
 */
export * as FirebaseFunction from "./FirebaseFunction.ts";
/**
 * Function Groups: named sets of Functions of any kind that deploy under the
 * group's name as a prefix.
 *
 * @stability unstable
 * @since 0.3.0
 */
export * as FunctionGroup from "./FunctionGroup.ts";
/**
 * The Caller: the signed-in user making a call to a Callable.
 *
 * @stability unstable
 * @since 0.3.0
 */
export * as Caller from "./Caller.ts";
/**
 * Firebase Auth for Callables as one Effect RPC middleware: its server half
 * verifies the Caller's ID token, and its client half sends it.
 *
 * @stability unstable
 * @since 0.4.0
 */
export * as Authenticated from "./Authenticated.ts";
/**
 * The ID Token: where the client half of `Authenticated` gets the Caller's
 * Firebase ID token for each call.
 *
 * @stability unstable
 * @since 0.4.0
 */
export * as IdToken from "./IdToken.ts";
/**
 * The ID Token Verifier: the service the server half of `Authenticated`
 * verifies a Caller's Firebase ID token with.
 *
 * @stability unstable
 * @since 0.4.0
 */
export * as IdTokenVerifier from "./IdTokenVerifier.ts";
