import { it } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

const root = path.join(import.meta.dirname, "..")
const json = (file) => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"))

it("the package holds the plugin and nothing else", () => {
  const [{ files }] = JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json"], { cwd: root, encoding: "utf8" }))
  const names = files.map((f) => f.path).filter((f) => !f.startsWith("vendor/guard-core/")).sort()
  assert.deepEqual(names, [
    ".github/plugin/marketplace.json",
    "CORE_VERSION",
    "LICENSE",
    "README.md",
    "SOURCES.md",
    "client.js",
    "com.github.copilot/hooks/hooks.json",
    "com.github.copilot/hooks/pre_tool_use.mjs",
    "config.js",
    "find_format.js",
    "mcp.json",
    "mcp/server.mjs",
    "package.json",
    "plugin.json",
    "policy.js",
  ])
})

it("the marketplace, the manifest and the code agree", async () => {
  const [entry] = json(".github/plugin/marketplace.json").plugins
  const { VERSION } = await import("../client.js")
  for (const version of [entry.version, json("plugin.json").version, json("package.json").version]) {
    assert.equal(version, VERSION)
  }
  assert.deepEqual([entry.name, entry.source], [json("plugin.json").name, "./"])
})
