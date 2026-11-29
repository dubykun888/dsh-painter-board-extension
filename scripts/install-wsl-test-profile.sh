#!/usr/bin/env bash
set -eu
PROFILE=/home/dubykun/.dsh/profiles/painter-dev
PLUGIN=/mnt/d/Dshworkstation/DeepseekharnesspainterExtension
cd "$PROFILE"
PLUGIN="$PLUGIN" node -e '
const fs = require("fs");
const p = JSON.parse(fs.readFileSync("package.json", "utf8"));
p.dependencies = p.dependencies || {};
p.dependencies["@local/dsh-painter"] = "link:" + process.env.PLUGIN;
p.dsh = p.dsh || {};
p.dsh.profile = p.dsh.profile || {};
const bundles = Array.isArray(p.dsh.profile.bundles) ? p.dsh.profile.bundles : [];
if (!bundles.includes("@local/dsh-painter")) bundles.push("@local/dsh-painter");
p.dsh.profile.bundles = bundles;
fs.writeFileSync("package.json", JSON.stringify(p, null, 2) + "\n");
console.log(JSON.stringify(p, null, 2));
'
export PATH=/home/dubykun/.local/bin:$PATH
timeout 240 dsh plugin --profile painter-dev install 2>&1 | tail -40
echo "install_exit=$?"
ls -la node_modules/@local 2>&1 || true
