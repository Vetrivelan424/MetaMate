import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import process from "node:process";

const requiredWorkspaces = [
  ["@metamate/api", "apps/api/package.json"],
  ["@metamate/agent", "apps/agent/package.json"],
  ["@metamate/web", "apps/web/package.json"],
  ["@metamate/demo-product", "apps/demo-product/package.json"],
];

const missingWorkspaces = requiredWorkspaces.filter(([, manifest]) => !existsSync(manifest));

if (missingWorkspaces.length > 0) {
  console.error("MetaMate demo startup is not ready. Missing required workspaces:");
  for (const [name, manifest] of missingWorkspaces) {
    console.error(`- ${name} (${manifest})`);
  }
  console.error("Complete the owning scaffold tasks before claiming pnpm start:demo boots the demo.");
  process.exitCode = 1;
} else {
  process.env.VITE_API_URL ||= `http://localhost:${process.env.PORT || "3001"}`;
  process.env.VITE_LIVEKIT_URL ||= process.env.LIVEKIT_URL || "";
  const recursiveArguments = [
    "--parallel",
    ...requiredWorkspaces.flatMap(([name]) => ["--filter", name]),
    "run",
    "dev",
  ];
  const pnpmCliPath = process.env.npm_execpath;
  const child = pnpmCliPath
    ? spawn(process.execPath, [pnpmCliPath, ...recursiveArguments], { stdio: "inherit" })
    : spawn("pnpm", recursiveArguments, {
        shell: process.platform === "win32",
        stdio: "inherit",
      });

  child.on("error", (error) => {
    console.error(`Unable to launch MetaMate services: ${error.message}`);
    process.exitCode = 1;
  });
  child.on("exit", (code, signal) => {
    if (signal) {
      console.error(`MetaMate services stopped by signal ${signal}.`);
      process.exitCode = 1;
      return;
    }
    process.exitCode = code ?? 1;
  });
}
