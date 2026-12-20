// setup.mjs — installs the SDK versions the table uses, side by side (npm aliases sdk-<version>), plus zod. About 1 minute.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
const VERSIONS = ["1.25.2", "1.27.1", "1.28.0", "1.29.0", "1.30.0", "1.30.1", "1.31.0", "1.32.2", "1.32.3"];
if (!existsSync("package.json")) execFileSync("npm", ["init", "-y"], { stdio: "ignore" });
execFileSync("npm", ["i", "--no-audit", "--no-fund", "zod@4.6.7", ...VERSIONS.map((v) => `sdk-${v}@npm:@modelcontextprotocol/sdk@${v}`)], { stdio: "inherit" });
console.log("installed");
