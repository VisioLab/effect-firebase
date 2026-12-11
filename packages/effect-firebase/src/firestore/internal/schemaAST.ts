import { SchemaAST } from "effect";

interface Internals {
  readonly replaceEncoding: <A extends SchemaAST.AST>(
    ast: A,
    encoding: SchemaAST.Encoding | undefined,
  ) => A;
  readonly mapLink: (
    link: SchemaAST.Link,
    f: (ast: SchemaAST.AST) => SchemaAST.AST,
  ) => SchemaAST.Link;
  readonly replaceContext: <A extends SchemaAST.AST>(ast: A, context: SchemaAST.Context) => A;
  readonly replaceContextLastLink: <A extends SchemaAST.AST>(
    ast: A,
    context: SchemaAST.Context,
  ) => A;
  readonly applyToSelfOrLastLinkEncodingIdempotent: (
    f: (ast: SchemaAST.AST) => SchemaAST.AST,
  ) => (ast: SchemaAST.AST) => SchemaAST.AST;
  readonly parameterFromString: (ast: SchemaAST.AST) => SchemaAST.AST;
}

const internals = SchemaAST as unknown as Internals;

export const replaceEncoding = internals.replaceEncoding;

export const mapLink = internals.mapLink;

export const replaceContext = internals.replaceContext;

export const replaceContextLastLink = internals.replaceContextLastLink;

export const applyToSelfOrLastLinkEncodingIdempotent =
  internals.applyToSelfOrLastLinkEncodingIdempotent;

export const parameterFromString = internals.parameterFromString;

type JsonKeyword =
  | SchemaAST.Undefined
  | SchemaAST.Void
  | SchemaAST.Literal
  | SchemaAST.Number
  | SchemaAST.Symbol
  | SchemaAST.UniqueSymbol
  | SchemaAST.BigInt;

export const keywordToCodecJson = (ast: JsonKeyword): SchemaAST.AST =>
  (ast as unknown as { toCodecJson(): SchemaAST.AST }).toCodecJson();

export const keywordToCodecStringTree = (ast: JsonKeyword): SchemaAST.AST =>
  (ast as unknown as { toCodecStringTree(): SchemaAST.AST }).toCodecStringTree();

export const recur = <A extends SchemaAST.AST>(
  ast: A,
  f: (ast: SchemaAST.AST) => SchemaAST.AST,
  onKey?: (ast: SchemaAST.AST) => SchemaAST.AST,
): A =>
  (
    ast as unknown as {
      recur(f: (ast: SchemaAST.AST) => SchemaAST.AST, onKey?: unknown): A;
    }
  ).recur(f, onKey);
