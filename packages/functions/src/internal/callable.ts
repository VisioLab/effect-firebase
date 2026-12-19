/** @internal */
import {
  Array as Array_,
  Context,
  Effect,
  Exit,
  Layer,
  Option,
  Predicate,
  Record as Record_,
  Schema,
  String as String_,
  pipe,
} from "effect";
import { HttpServerRequest, HttpServerResponse } from "effect/http";
import type { Rpc } from "effect/rpc";
import {
  Authenticated,
  CallableError,
  CallableServer,
  Caller,
} from "@visiolab/effect-firebase/functions";
import {
  type CallableFunction,
  type CallableOptions as FirebaseCallableOptions,
  type CallableRequest,
  HttpsError,
  onCall,
} from "firebase-functions/v2/https";
import * as Runtime from "./runtime.ts";

/** @internal */
export type Options = Omit<FirebaseCallableOptions, "authPolicy" | "heartbeatSeconds">;

/** @internal */
export type Export = CallableFunction<unknown, Promise<unknown>>;

type Response = Parameters<Export>[1];

const OnCallAuth = Context.Service<Option.Option<Caller.Caller>>(
  "@visiolab/effect-firebase-functions/OnCallAuth",
);

const unauthenticated = new CallableError.Unauthenticated({ message: "Unauthenticated" });

const authenticatedFromOnCall = Layer.succeed(Authenticated.Authenticated, (effect) =>
  Effect.flatMap(Effect.serviceOption(OnCallAuth), (auth) =>
    Option.match(Option.flatten(auth), {
      onNone: () => Effect.fail(unauthenticated),
      onSome: (caller) =>
        Effect.provideService(effect, Caller.Caller, {
          ...caller,
          token: Record_.remove(caller.token, "uid"),
        }),
    }),
  ),
);

const unauthenticatedDetails = Schema.encodeSync(Schema.toCodecJson(CallableError.Unauthenticated))(
  unauthenticated,
);

const isBareUnauthenticated = (body: unknown) =>
  Predicate.hasProperty(body, "error") &&
  Predicate.hasProperty(body.error, "status") &&
  body.error.status === "UNAUTHENTICATED" &&
  !Predicate.hasProperty(body.error, "details");

const withUnauthenticatedDetails = (body: unknown): unknown =>
  isBareUnauthenticated(body)
    ? { error: { ...(body as { readonly error: object }).error, details: unauthenticatedDetails } }
    : body;

const skippedHeaders: ReadonlyArray<string> = [
  "content-length",
  "content-type",
  "transfer-encoding",
  "host",
  "connection",
];

const headersOf = (request: CallableRequest<unknown>): Array<[string, string]> =>
  pipe(
    Record_.toEntries(request.rawRequest.headers),
    Array_.filter(([name]) => !Array_.contains(skippedHeaders, name)),
    Array_.flatMap(([name, value]): Array<[string, string]> =>
      value === undefined
        ? []
        : [[name, Predicate.isString(value) ? value : Array_.join(value, ", ")]],
    ),
    Array_.append<[string, string]>(["content-type", "application/json"]),
  );

const codeOfStatus = (status: string) =>
  pipe(status, String_.toLowerCase, String_.replaceAll("_", "-")) as CallableError.ErrorCode;

interface ErrorBody {
  readonly status: string;
  readonly message: string;
  readonly details?: unknown;
}

const answerOf = (body: unknown): unknown => {
  if (Predicate.hasProperty(body, "result")) return body.result;
  if (Predicate.hasProperty(body, "error")) {
    const error = body.error as ErrorBody;
    throw new HttpsError(codeOfStatus(error.status), error.message, error.details);
  }
  throw new HttpsError("internal", "INTERNAL");
};

/** @internal */
export const deploy = <R extends Rpc.Any, E>(
  callable: R,
  live: Layer.Layer<unknown, E>,
  options: Options = {},
): Export => {
  const name = (callable as unknown as Rpc.AnyWithProps)._tag;
  const middlewares = (callable as unknown as Rpc.AnyWithProps).middlewares;
  const Served = Context.Service<
    Effect.Effect<HttpServerResponse.HttpServerResponse, never, HttpServerRequest.HttpServerRequest>
  >(`@visiolab/effect-firebase-functions/Callable/${name}`);
  const served = Layer.effect(
    Served,
    Effect.map(CallableServer.toHttpEffect(callable), (httpEffect) => Effect.scoped(httpEffect)),
  ).pipe(Layer.provide(Layer.merge(live, authenticatedFromOnCall)));
  const run = Runtime.make(served, {
    span: "http.server POST",
    attributes: { "faas.name": name, "faas.trigger": "http" },
    onBuildFailure: (cause) => Effect.logError("The Layer of a Callable failed to build", cause),
  });
  const call = (request: CallableRequest<unknown>) =>
    Effect.gen(function* () {
      const httpEffect = yield* Served;
      const response = yield* httpEffect.pipe(
        Effect.provideService(
          HttpServerRequest.HttpServerRequest,
          HttpServerRequest.fromWeb(
            new Request(`http://localhost/${name}`, {
              method: "POST",
              headers: headersOf(request),
              body: JSON.stringify({ data: request.data }),
            }),
          ),
        ),
        Effect.provideService(OnCallAuth, Option.fromUndefinedOr(request.auth)),
      );
      return yield* Effect.promise(() => HttpServerResponse.toWeb(response).json());
    });
  const exported = onCall(options, async (request: CallableRequest<unknown>) => {
    const exit = await run(call(request));
    if (Exit.isFailure(exit)) throw new HttpsError("internal", "INTERNAL");
    return answerOf(exit.value);
  });
  if (!middlewares.has(Authenticated.Authenticated)) return exported;
  const patched = (request: Parameters<Export>[0], response: Response) => {
    const send = response.send.bind(response);
    response.send = (body) => send(withUnauthenticatedDetails(body));
    return exported(request, response);
  };
  return Object.assign(patched, {
    __endpoint: exported.__endpoint,
    run: (request: CallableRequest<unknown>) => exported.run(request),
    stream: (...args: Parameters<Export["stream"]>) => exported.stream(...args),
  });
};
