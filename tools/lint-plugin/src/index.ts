import { relative, sep } from "node:path";
import { Array, Option, pipe, String } from "effect";
import { definePlugin, defineRule } from "vite-plus/lint/plugins";
import type { Comment, Context, ESTree } from "vite-plus/lint/plugins";

const directive =
  /^(?:\s*@ts-expect-error\b|\s*@effect-diagnostics\b|\s*(?:oxlint|eslint)-(?:disable|enable)|\/\s*<reference\b|\s*[@#]__PURE__\s*$|\*\s*@internal\s*$)/;

const publicModule = /^packages\/[^/]+\/src\/(?!(?:.*\/)?internal\/)/;

const isFileHeader = (context: Context, comment: Comment): boolean => {
  const { sourceCode } = context;
  return pipe(
    Array.head(sourceCode.ast.body),
    Option.match({
      onNone: () => false,
      onSome: (first) =>
        comment.range[1] <= first.range[0] &&
        Option.contains(Array.head(sourceCode.getAllComments()), comment),
    }),
  );
};

const documentsExport = (context: Context, comment: Comment): boolean => {
  const next = context.sourceCode.getTokenAfter(comment, { includeComments: false });
  if (next === null) return false;
  if (isFileHeader(context, comment)) return true;
  for (
    let node: ESTree.Node | null = context.sourceCode.getNodeByRangeIndex(next.range[0]);
    node !== null;
    node = node.parent
  ) {
    if (exporting.has(node.type)) return true;
    if (node.type === "TSModuleDeclaration" && node.declare) return true;
  }
  return false;
};

const exporting: ReadonlySet<string> = new Set([
  "ExportNamedDeclaration",
  "ExportDefaultDeclaration",
  "ExportAllDeclaration",
]);

const isAllowed = (context: Context, file: string, comment: Comment): boolean =>
  comment.type === "Shebang" ||
  directive.test(comment.value) ||
  (comment.type === "Block" &&
    String.startsWith("*")(comment.value) &&
    publicModule.test(file) &&
    documentsExport(context, comment));

const noComments = defineRule({
  meta: {
    type: "suggestion",
    messages: {
      comment:
        "Delete this comment. Say it in code, a test name, or an ADR in docs/adr; see .agents/skills/delete-comments/CLASSIFY.md.",
    },
  },
  create(context) {
    const file = pipe(
      relative(context.cwd, context.physicalFilename),
      String.split(sep),
      Array.join("/"),
    );
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          if (!isAllowed(context, file, comment)) {
            context.report({ loc: comment.loc, messageId: "comment" });
          }
        }
      },
    };
  },
});

export default definePlugin({
  meta: { name: "comments" },
  rules: { "no-comments": noComments },
});
