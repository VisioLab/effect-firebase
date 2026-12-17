/** @internal */
import { Array, Effect, Match, Option, Predicate, Schema, Scope } from "effect";
import { HttpEffect, HttpServerRequest, HttpServerResponse } from "effect/http";
import { Rpc, RpcGroup, RpcMessage, RpcSerialization, RpcServer } from "effect/rpc";
import type * as CallableError from "../CallableError.ts";
import * as Protocol from "./callableProtocol.ts";

type Served<Rpcs extends Rpc.Any, Tag extends Rpcs["_tag"]> = Extract<Rpcs, { readonly _tag: Tag }>;

/** @internal */
export const toHttpEffect: <Rpcs extends Rpc.Any, const Tag extends Rpcs["_tag"]>(
  group: RpcGroup.RpcGroup<Rpcs>,
  tag: Tag,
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
  const declaredErrors = Array.map(Protocol.errorMembers(rpc), ({ ast, code }) => ({
    code,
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
  const invalidPayloads = new Set<number>();
  const respond = (clientId: number, status: number, body: Protocol.ResponseBody) => {
    statuses.set(clientId, status);
    return protocol.send(clientId, body as unknown as RpcMessage.FromServerEncoded);
  };
  const reject = (clientId: number) =>
    respond(clientId, 400, Protocol.errorBody("invalid-argument", "The Payload didn't decode"));
  const badRequestBody = Protocol.errorBody("invalid-argument", "Bad Request");
  const badRequest = (clientId: number) => respond(clientId, 400, badRequestBody);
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
          if (!Predicate.isTagged(message, "Request")) return write(clientId, message);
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
            onSome: (data) => write(clientId, { ...message, tag, payload: data }),
          });
        }),
      ),
    send: (clientId, response) =>
      Match.valueTags(response, {
        Exit: ({ exit }) =>
          invalidPayloads.delete(clientId)
            ? reject(clientId)
            : Match.valueTags(exit, {
                Success: ({ value }) =>
                  respond(clientId, 200, { result: value === undefined ? null : value }),
                Failure: ({ cause }) =>
                  Option.match(
                    Array.findFirst(cause, (reason) =>
                      Match.valueTags(reason, {
                        Fail: ({ error }) => Option.some(error),
                        Die: () => Option.none(),
                        Interrupt: () => Option.none(),
                      }),
                    ),
                    {
                      onNone: () => internal(clientId),
                      onSome: (details) => fail(clientId, details),
                    },
                  ),
              }),
        Defect: () => internal(clientId),
        Chunk: () => Effect.void,
        Pong: () => Effect.void,
        ClientProtocolError: () => Effect.void,
        Request: () => Effect.void,
      }),
  });

  yield* RpcServer.make(served, {
    spanPrefix: "CallableFunction",
    spanAttributes: { "rpc.system": "firebase_callable" },
    disableFatalDefects: true,
    onInvalidRequest: ({ reason, clientId }) =>
      Effect.sync(() => {
        if (reason === "InvalidPayload") invalidPayloads.add(clientId);
      }),
  }).pipe(Effect.provideService(RpcServer.Protocol, callableProtocol), Effect.forkScoped);

  const envelopeChecked = Effect.flatMap(
    Effect.service(HttpServerRequest.HttpServerRequest),
    (request) =>
      request.method === "POST" && Protocol.isJsonContentType(request.headers["content-type"])
        ? httpEffect
        : Effect.succeed(
            HttpServerResponse.text(JSON.stringify(badRequestBody), {
              status: 400,
              contentType: Protocol.contentType,
            }),
          ),
  );

  // @effect-diagnostics-next-line returnEffectInGen:off
  return envelopeChecked;
});
