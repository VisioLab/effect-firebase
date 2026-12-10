import type { TestProject } from "vite-plus/test/node";

const answers = async (host: string | undefined) => {
  try {
    await fetch(`http://${host}/`, { signal: AbortSignal.timeout(2000) });
    return true;
  } catch {
    return false;
  }
};

export default async function (project: TestProject) {
  for (const [name, variable] of [
    ["Firestore", "FIRESTORE_EMULATOR_HOST"],
    ["Functions", "FUNCTIONS_EMULATOR_HOST"],
    ["Auth", "FIREBASE_AUTH_EMULATOR_HOST"],
  ] as const) {
    const host = project.config.env[variable];
    if (await answers(host)) continue;
    throw new Error(
      `The ${name} emulator is not running at ${host}. Start it with \`vp run emulator\` from the repository root.`,
    );
  }
}
