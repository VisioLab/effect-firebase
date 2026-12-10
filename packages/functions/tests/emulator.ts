import type { TestProject } from "vite-plus/test/node";

export default async function (project: TestProject) {
  const host = project.config.env["FUNCTIONS_EMULATOR_HOST"];
  try {
    await fetch(`http://${host}/`, { signal: AbortSignal.timeout(2000) });
  } catch {
    throw new Error(
      `The Functions emulator is not running at ${host}. Start it with \`vp run emulator\` from the repository root.`,
    );
  }
}
