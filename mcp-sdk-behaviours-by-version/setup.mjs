// setup.mjs — installs every version the table uses, side by side. About 3 minutes; needs npm and pip.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
export const VERSIONS = {
  sdk: ["1.10.0", "1.17.0", "1.22.0", "1.25.2", "1.27.1", "1.29.0", "1.30.1", "1.31.0", "1.32.2", "1.32.3"],
  client: ["2.0.0", "2.2.0", "2.3.1", "2.4.0", "2.5.0", "2.6.0"],
  mcp: ["1.27.2", "1.29.1", "1.30.0", "2.0.0", "2.0.1", "2.1.1", "2.2.0", "2.3.0", "2.4.0"],
  fs: ["0.6.2", "2025.3.28", "2025.7.1", "2025.8.21", "2025.11.25", "2025.12.18", "2026.1.14", "2026.8.31", "2.0.0", "2.2.0", "2.3.0", "2.4.3", "2.5.0"],
};
if (process.argv[1].endsWith("setup.mjs")) {
  const names = { sdk: "@modelcontextprotocol/sdk", client: "@modelcontextprotocol/client", fs: "@modelcontextprotocol/server-filesystem" };
  if (!existsSync("package.json")) execFileSync("npm", ["init", "-y"], { stdio: "ignore" });
  const specs = Object.entries(names).flatMap(([k, n]) => VERSIONS[k].map((v) => `${k}-${v}@npm:${n}@${v}`));
  execFileSync("npm", ["i", "--no-audit", "--no-fund", ...specs], { stdio: "inherit" });
  for (const v of VERSIONS.mcp) if (!existsSync(`py/mcp-${v}/mcp`)) execFileSync("python3", ["-m", "pip", "install", "-q", "--disable-pip-version-check", "--target", `py/mcp-${v}`, `mcp==${v}`], { stdio: "inherit" });
  console.log("installed");
}
