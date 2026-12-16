/** @internal */
import {
  Array,
  Effect,
  Exit,
  Layer,
  Option,
  Predicate,
  Record,
  Schema,
  SchemaAST,
  SchemaParser,
  SchemaTransformation,
} from "effect";
import { HttpBody, HttpClient, HttpClientError, HttpClientRequest } from "effect/http";
import { RpcClient, RpcClientError, RpcMessage, type RpcSerialization } from "effect/rpc";
import * as CallableError from "../CallableError.ts";
import * as Protocol from "./callableProtocol.ts";

const isExitSchema = (schema: Schema.Top): schema is Schema.Codec<unknown, unknown> => {
  const representation = SchemaAST.resolve(schema.ast)?.representation;
  return (
    SchemaAST.isDeclaration(schema.ast) &&
    Predicate.hasProperty(representation, "id") &&
    representation.id === "effect/schema/Exit"
  );
};

const errorCodeOf = (status: unknown): CallableError.ErrorCode =>
  Option.getOrElse(
    Array.findFirst(
      Record.keys(Protocol.httpStatus),
      (code) => Protocol.canonicalStatus(code) === status,
    ),
    (): CallableError.ErrorCode => "unknown",
  );

const undeclaredAnswer = (error: unknown) => {
  const code = errorCodeOf(Predicate.hasProperty(error, "status") ? error.status : undefined);
  return Exit.die(
    new CallableError.ResponseError({
      code,
      message:
        Predicate.hasProperty(error, "message") && Predicate.isString(error.message)
          ? error.message
          : code,
      details: Predicate.hasProperty(error, "details") ? error.details : undefined,
    }),
  );
};

const answerCodec = (exit: Schema.Codec<unknown, unknown>) => {
  const codec = Protocol.codecFor(exit);
  const decodeExit = SchemaParser.decodeUnknownEffect(codec);
  const encodeExit = SchemaParser.encodeUnknownEffect(codec);
  const decodeError = (error: unknown) =>
    Predicate.hasProperty(error, "details") && error.details !== undefined
      ? decodeExit({ _tag: "Failure", cause: [{ _tag: "Fail", error: error.details }] }).pipe(
          Effect.orElseSucceed(() => undeclaredAnswer(error)),
        )
      : Effect.succeed(undeclaredAnswer(error));
  return Schema.Unknown.pipe(
    Schema.decodeTo(
      Schema.toType(exit),
      SchemaTransformation.transformEffect({
        decode: (answer, options) =>
          Predicate.hasProperty(answer, "error")
            ? decodeError(answer.error)
            : decodeExit(answer, options),
        encode: (value, options) => encodeExit(value, options),
      }),
    ),
  );
};

const codecFor = ((schema: Schema.Top) =>
  isExitSchema(schema)
    ? answerCodec(schema)
    : Protocol.codecFor(schema)) as RpcSerialization.CodecFor;

const transportError = (error: HttpClientError.HttpClientError) =>
  new RpcClientError.RpcClientError({
    reason: HttpClientError.HttpClientErrorSchema.fromHttpClientError(error),
  });

const responseDefect = (message: string, cause: unknown) =>
  new RpcClientError.RpcClientError({
    reason: new RpcClientError.RpcClientDefect({ message, cause }),
  });

const toExit = (body: unknown): RpcMessage.ResponseExitEncoded["exit"] =>
  Predicate.hasProperty(body, "result")
    ? { _tag: "Success", value: body.result }
    : (body as RpcMessage.ResponseExitEncoded["exit"]);

/** @internal */
export const layer = (
  baseUrl: string,
): Layer.Layer<RpcClient.Protocol, never, HttpClient.HttpClient> =>
  Layer.effect(RpcClient.Protocol)(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      return yield* RpcClient.Protocol.make((writeResponse) =>
        Effect.succeed({
          send: (clientId, request) => {
            if (request._tag !== "Request") return Effect.void;
            const post = HttpClientRequest.post(`${baseUrl}/${request.tag}`).pipe(
              HttpClientRequest.setHeaders(request.headers),
              HttpClientRequest.setBody(HttpBody.jsonUnsafe({ data: request.payload })),
            );
            return client.execute(post).pipe(
              Effect.flatMap((response) => response.json),
              Effect.mapError(transportError),
              Effect.flatMap((body) =>
                Predicate.hasProperty(body, "result") || Predicate.hasProperty(body, "error")
                  ? writeResponse(clientId, {
                      _tag: "Exit",
                      requestId: request.id,
                      exit: toExit(body),
                    })
                  : Effect.fail(
                      responseDefect("The Callable answered neither result nor error", body),
                    ),
              ),
            );
          },
          supportsAck: false,
          supportsTransferables: false,
          codecFor,
        }),
      );
    }),
  );
