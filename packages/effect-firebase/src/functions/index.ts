/**
 * Callables: server functions declared once and shared by server and client.
 *
 * @stability unstable
 * @since 0.3.0
 */
export * as Callable from "./Callable.ts";
/**
 * The error a Callable Client fails with when a call goes wrong in a way the
 * contract doesn't declare.
 *
 * @stability unstable
 * @since 0.3.0
 */
export * as CallableError from "./CallableError.ts";
/**
 * Callable Middleware: what runs around every call to the Callables it is
 * attached to, before the Payload is decoded.
 *
 * @stability unstable
 * @since 0.3.0
 */
export * as CallableMiddleware from "./CallableMiddleware.ts";
/**
 * The call a Callable is answering: who made it, from which app, and the raw
 * Payload.
 *
 * @stability unstable
 * @since 0.3.0
 */
export * as CallableRequest from "./CallableRequest.ts";
/**
 * Serves one Callable of a Callable Group over Firebase's callable protocol,
 * as an Effect `HttpEffect` any host can run.
 *
 * @stability unstable
 * @since 0.4.0
 */
export * as CallableServer from "./CallableServer.ts";
/**
 * The Callable Client: the `RpcClient.Protocol` that calls Callables over
 * Firebase's callable protocol with Effect's `HttpClient`.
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
 * The Caller, the signed-in user making a call, and the built-in
 * `Authenticated` middleware that provides it.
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
