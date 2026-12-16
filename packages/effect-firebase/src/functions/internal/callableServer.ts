/** @internal */
import { Array, Effect, Option, Schema, Scope } from "effect";
import { HttpEffect, HttpServerRequest, HttpServerResponse } from "effect/http";
import { Rpc, RpcGroup, RpcMessage, RpcSerialization, RpcServer } from "effect/rpc";
import type * as CallableError from "../CallableError.ts";
import * as Cors from "./callableCors.ts";
import * as Protocol from "./callableProtocol.ts";

/** @internal */
export interface Options {
  readonly cors?: Cors.CorsOrigin | undefined;
}

type Served<Rpcs extends Rpc.Any, Tag extends Rpcs["_tag"]> = Extract<Rpcs, { readonly _tag: Tag }>;

/** @internal */
export const toHttpEffect: <Rpcs extends Rpc.Any, const Tag extends Rpcs["_tag"]>(
  group: RpcGroup.RpcGroup<Rpcs>,
  tag: Tag,
  options?: Options,
) => Effect.Effect<
  Effect.Effect<
    HttpServerResponse.HttpServerResponse,
    never,
    Scope.Scope | HttpServerRequest.HttpServerRequest
  >,
  never,
  | Scope.Scope
  | Rpc.ToHandler<Served<Rpcs, Tag>>
  | Rpc.Middleware<Served<Rpcs, Tag>>
  | Rpc.ServicesServer<Served<Rpcs, Tag>>
> = Effect.fnUntraced(function* <Rpcs extends Rpc.Any, const Tag extends Rpcs["_tag"]>(
  group: RpcGroup.RpcGroup<Rpcs>,
  tag: Tag,
  options?: Options,
) {
  const rpc = group.requests.get(tag) as unknown as Rpc.AnyWithProps;
  const served = RpcGroup.make(rpc) as unknown as RpcGroup.RpcGroup<Served<Rpcs, Tag>>;
  const services = yield* Effect.context<Rpc.ServicesServer<Served<Rpcs, Tag>>>();
  const decoder = (schema: Schema.Top) => {
    const decode = Schema.decodeUnknownEffect(Protocol.codecFor(schema));
    return (input: unknown) =>
      Effect.provideContext(
        // @effect-diagnostics-next-line anyUnknownInErrorContext:off unsafeEffectTypeAssertion:off
        decode(input) as Effect.Effect<
          unknown,
          Schema.SchemaError,
          Rpc.ServicesServer<Served<Rpcs, Tag>>
        >,
        services,
      );
  };
  const decodePayload = decoder(rpc.payloadSchema);
  const declaredErrors = Array.map(Protocol.errorMembers(rpc), (ast) => ({
    code: Protocol.errorCode(ast),
    decode: decoder(Schema.make(ast)),
  }));
  const codeOf = (details: unknown) =>
    Effect.findFirst(declaredErrors, ({ decode }) =>
      decode(details).pipe(
        Effect.as(true),
        Effect.orElseSucceed(() => false),
      ),
    ).pipe(
      Effect.map(
        Option.match({
          onNone: (): CallableError.ErrorCode => "internal",
          onSome: ({ code }) => code,
        }),
      ),
    );
  const { httpEffect, protocol } = yield* RpcServer.makeProtocolWithHttpEffect().pipe(
    Effect.provideService(RpcSerialization.RpcSerialization, Protocol.serialization),
  );

  const statuses = new Map<number, number>();
  const respond = (clientId: number, status: number, body: Protocol.ResponseBody) => {
    statuses.set(clientId, status);
    return protocol.send(clientId, body as unknown as RpcMessage.FromServerEncoded);
  };
  const reject = (clientId: number) =>
    respond(clientId, 400, Protocol.errorBody("invalid-argument", "The Payload didn't decode"));
  const badRequest = (clientId: number) =>
    respond(clientId, 400, Protocol.errorBody("invalid-argument", "Bad Request"));
  const internal = (clientId: number) =>
    respond(clientId, 500, Protocol.errorBody("internal", "INTERNAL"));
  const fail = (clientId: number, details: unknown) =>
    Effect.flatMap(codeOf(details), (code) =>
      respond(clientId, Protocol.httpStatus[code], {
        error: {
          status: Protocol.canonicalStatus(code),
          message: Protocol.errorMessage(details),
          details,
        },
      }),
    );

  const callableProtocol = RpcServer.Protocol.of({
    ...protocol,
    run: (write) =>
      protocol.run((clientId, message) =>
        Effect.withFiber((fiber) => {
          if (message._tag !== "Request") return write(clientId, message);
          HttpEffect.appendPreResponseHandlerUnsafe(fiber.context, (_, response) =>
            Effect.sync(() => {
              const status = statuses.get(clientId) ?? 500;
              statuses.delete(clientId);
              return HttpServerResponse.setStatus(response, status);
            }),
          );
          const body = message.payload;
          if (!Protocol.isEnvelope(body)) return badRequest(clientId);
          return Option.match(Protocol.unwrapNumbers(body.data), {
            onNone: () => internal(clientId),
            onSome: (data) =>
              decodePayload(data).pipe(
                Effect.matchEffect({
                  onFailure: () => reject(clientId),
                  onSuccess: () => write(clientId, { ...message, tag, payload: data }),
                }),
              ),
          });
        }),
      ),
    send: (clientId, response) => {
      if (response._tag === "Defect") return internal(clientId);
      if (response._tag !== "Exit") return Effect.void;
      const { exit } = response;
      if (exit._tag === "Success") {
        return respond(clientId, 200, { result: exit.value === undefined ? null : exit.value });
      }
      return Option.match(
        Array.findFirst(exit.cause, (reason) =>
          reason._tag === "Fail" ? Option.some(reason.error) : Option.none(),
        ),
        { onNone: () => internal(clientId), onSome: (details) => fail(clientId, details) },
      );
    },
  });

  yield* RpcServer.make(served, {
    spanPrefix: "CallableFunction",
    spanAttributes: { "rpc.system": "firebase_callable" },
    disableFatalDefects: true,
  }).pipe(Effect.provideService(RpcServer.Protocol, callableProtocol), Effect.forkScoped);

  const badRequestResponse = HttpServerResponse.text(
    JSON.stringify(Protocol.errorBody("invalid-argument", "Bad Request")),
    { status: 400, contentType: Protocol.contentType },
  );
  const envelopeChecked = Effect.flatMap(
    Effect.service(HttpServerRequest.HttpServerRequest),
    (request) =>
      request.method === "POST" && Protocol.isJsonContentType(request.headers["content-type"])
        ? httpEffect
        : Effect.succeed(badRequestResponse),
  );

  // @effect-diagnostics-next-line returnEffectInGen:off
  return Cors.cors(options?.cors ?? true)(envelopeChecked);
});
