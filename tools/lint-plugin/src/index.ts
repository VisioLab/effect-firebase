import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { Array, Option, pipe, Record, String } from "effect";
import { definePlugin, defineRule } from "vite-plus/lint/plugins";
import type { Comment, Context, ESTree } from "vite-plus/lint/plugins";

export const baselineFile = "comments-baseline.json";

export const baselineOutEnv = "COMMENTS_BASELINE_OUT";

export type Baseline = Record<string, Record<string, number>>;

export interface BaselineEntry {
  readonly file: string;
  readonly ids: ReadonlyArray<string>;
}

const directive =
  /^(?:\s*@ts-expect-error\b|\s*@effect-diagnostics\b|\s*(?:oxlint|eslint)-(?:disable|enable)|\/\s*<reference\b|\s*[@#]__PURE__\s*$|\*\s*@internal\s*$)/;

const publicModule = /^packages\/[^/]+\/src\/(?!(?:.*\/)?internal\/)/;

const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

const commentId = (comment: Comment): string =>
  pipe(comment.value, String.replace(/\s+/g, " "), String.trim, sha256, String.slice(0, 12));

let baseline: Baseline | undefined;

const readBaseline = (cwd: string): Baseline => {
  if (baseline === undefined) {
    try {
      baseline = JSON.parse(readFileSync(join(cwd, baselineFile), "utf8")) as Baseline;
    } catch {
      baseline = {};
    }
  }
  return baseline;
};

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
      shrinkBaseline:
        "{{count}} baselined comment(s) in this file are gone. Run `vp run comments-baseline` to shrink the baseline.",
    },
  },
  create(context) {
    const file = pipe(
      relative(context.cwd, context.physicalFilename),
      String.split(sep),
      Array.join("/"),
    );
    return {
      "Program:exit"() {
        const banned = Array.filter(
          context.sourceCode.getAllComments(),
          (comment) => !isAllowed(context, file, comment),
        );
        const out = process.env[baselineOutEnv];
        if (out !== undefined) {
          mkdirSync(out, { recursive: true });
          const entry: BaselineEntry = { file, ids: Array.map(banned, commentId) };
          writeFileSync(join(out, `${sha256(file)}.json`), JSON.stringify(entry));
          return;
        }
        const allowance = new Map(Record.toEntries(readBaseline(context.cwd)[file] ?? {}));
        for (const comment of banned) {
          const id = commentId(comment);
          const left = allowance.get(id) ?? 0;
          if (left > 0) allowance.set(id, left - 1);
          else context.report({ loc: comment.loc, messageId: "comment" });
        }
        const count = Array.reduce(allowance.values(), 0, (sum, left) => sum + left);
        if (count > 0) {
          context.report({
            loc: { start: { line: 1, column: 0 }, end: { line: 1, column: 0 } },
            messageId: "shrinkBaseline",
            data: { count: `${count}` },
          });
        }
      },
    };
  },
});

export default definePlugin({
  meta: { name: "comments" },
  rules: { "no-comments": noComments },
});
