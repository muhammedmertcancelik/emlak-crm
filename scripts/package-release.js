"use strict";
const { execFileSync } = require("node:child_process");
const { mkdirSync } = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const out = path.join(root, "scratch", "payidarcrm-release.tar.gz");
mkdirSync(path.dirname(out), { recursive: true });
execFileSync("tar", [
  "-czf", out, "-C", root,
  "package.json", "package-lock.json", "server", "public", "scripts",
  "data/locations.json", "deploy", ".env.example", "README.md", "YAPILACAKLAR.md",
], { stdio: "inherit" });
console.log(out);
