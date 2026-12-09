/**
 * Starts the emulators on ports the OS picks, so any number of checkouts can
 * run them side by side, and runs the given command against them.
 *
 * firebase-tools reads `FIREBASE_EMULATOR_<NAME>_PORT` through
 * `patches/firebase-tools@*.patch`; the tests read the `*_EMULATOR_HOST`
 * variables, as they do against `vp run emulator`.
 *
 *   vpx ./scripts/emulators.ts vp test
 */
import { spawn } from "node:child_process";
import { createServer, type Server } from "node:net";

const host = "127.0.0.1";

// Every port firebase-tools opens for `--only firestore,auth,functions`. The
// hub, logging, Eventarc and Cloud Tasks emulators start along with them.
const names = [
  "firestore",
  "firestore.websocket",
  "auth",
  "functions",
  "hub",
  "logging",
  "eventarc",
  "tasks",
];

// Holds every server open until all ports are known, so the OS hands out a
// different port to each.
const listen = () =>
  new Promise<Server>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, host, () => resolve(server));
  });
const servers = await Promise.all(names.map(listen));
const ports = servers.map((server) => (server.address() as { port: number }).port);
await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));

const port = (name: string) => ports[names.indexOf(name)];
const env: Record<string, string> = {
  ...process.env,
  ...Object.fromEntries(
    names.map((name, i) => [
      `FIREBASE_EMULATOR_${name.replace(".", "_").toUpperCase()}_PORT`,
      String(ports[i]),
    ]),
  ),
  FIRESTORE_EMULATOR_HOST: `${host}:${port("firestore")}`,
  FIREBASE_AUTH_EMULATOR_HOST: `${host}:${port("auth")}`,
  FUNCTIONS_EMULATOR_HOST: `${host}:${port("functions")}`,
};

const command = process.argv.slice(2).join(" ");
const child = spawn(
  "vp",
  [
    "exec",
    "firebase",
    "emulators:exec",
    "--only",
    "firestore,auth,functions",
    "--project",
    "demo-effect-firebase",
    command || "echo No command given",
  ],
  { env, stdio: "inherit" },
);
child.on("exit", (code) => process.exit(code ?? 1));
