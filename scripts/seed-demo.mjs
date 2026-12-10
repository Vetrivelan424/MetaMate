import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import process from "node:process";

const demoManifest = "apps/demo-product/package.json";

if (!existsSync(demoManifest)) {
  console.error(`Demo seed is unavailable because ${demoManifest} does not exist.`);
  console.error("Complete C02 before claiming pnpm seed:demo creates sandbox data.");
  process.exitCode = 1;
} else {
  const pnpmArguments = ["--filter", "@metamate/demo-product", "run", "seed"];
  const pnpmCliPath = process.env.npm_execpath;
  const child = pnpmCliPath
    ? spawn(process.execPath, [pnpmCliPath, ...pnpmArguments], { stdio: "inherit" })
    : spawn("pnpm", pnpmArguments, {
        shell: process.platform === "win32",
        stdio: "inherit",
      });

  child.on("error", (error) => {
    console.error(`Unable to seed the demo product: ${error.message}`);
    process.exitCode = 1;
  });
  child.on("exit", (code, signal) => {
    if (signal) {
      console.error(`Demo seed stopped by signal ${signal}.`);
      process.exitCode = 1;
      return;
    }
    process.exitCode = code ?? 1;
  });
}
