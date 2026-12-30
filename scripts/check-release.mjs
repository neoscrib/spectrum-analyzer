import {spawn} from "node:child_process";
import {chromium} from "@playwright/test";

// Run release checks locally before pushing. Browser fixtures generate RF
// without a receiver, credentials, API server or private recordings.
const env = {
  ...process.env,
  CHROME_PATH: process.env.CHROME_PATH || chromium.executablePath()
};
let running;
let server;
function stop(signal) {
  running?.kill(signal);
  server?.kill(signal);
  process.exitCode = signal === "SIGINT" ? 130 : 143;
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
async function run(script) {
  if (process.exitCode) {
    throw Error("Quality gate interrupted");
  }
  console.log(`\nRelease check: ${script}`);
  const child = spawn("npm", ["run", script], {env, stdio: "inherit"});
  running = child;
  await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) =>
      code === 0
        ? resolve()
        : reject(Error(`${script} failed (${signal || code})`))
    );
  });
  running = undefined;
}
try {
  await run("check:standards");
  await run("lint");
  await run("test");
  await run("test:api");
  await run("test:dmr");
  await run("test:bridge");
  await run("test:wasm-artifacts");
  await run("build");
  server = spawn(
    process.execPath,
    ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "0"],
    {
      env: {...env, NO_COLOR: "1"},
      stdio: ["ignore", "pipe", "inherit"]
    }
  );
  env.APP_URL = await new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(
      () => reject(Error("Vite did not start within 20 seconds")),
      20000
    );
    server.stdout.on("data", (data) => {
      output += data;
      const url = output.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
      if (url) {
        clearTimeout(timer);
        resolve(url);
      }
    });
    server.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    server.once("exit", (code) => {
      clearTimeout(timer);
      reject(Error(`Vite stopped (${code})`));
    });
  });
  await run("test:browser:modules");
  await run("test:browser:gpu");
  await run("test:browser:mobile-layout");
  await run("test:browser:notes");
  await run("test:browser:library");
  await run("test:browser:schedules");
  await run("test:browser:replay");
  await run("test:browser:goes");
  await run("test:browser:nxdn");
  await run("test:browser:dmr");
  await run("test:browser:gps-l2c");
  await run("test:browser:p25-profiles");
  await run("test:browser:p25-control-search");
  await run("test:browser:precision");
  await run("test:browser:pwa");
  console.log("\nRelease quality gate passed.");
} finally {
  server?.kill("SIGTERM");
  process.off("SIGINT", stop);
  process.off("SIGTERM", stop);
}
