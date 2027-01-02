import { it } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import readline from "node:readline"
import { startMock } from "./mock.mjs"

const root = path.join(import.meta.dirname, "..")
const { vet402 } = JSON.parse(fs.readFileSync(path.join(root, "mcp.json"), "utf8")).mcpServers

it("the declared MCP server checks a URL and finds sellers", async () => {
  // Copilot passes "${NAME}" in `env` as literal text, so the server takes its settings from the environment.
  assert.equal(vet402.env, undefined)
  const mock = await startMock()
  const child = spawn(vet402.command, vet402.args, {
    cwd: root,
    env: { PATH: process.env.PATH, NO_PROXY: "*", VET402_COPILOT_API: mock.api },
    stdio: ["pipe", "pipe", "inherit"],
  })
  const lines = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let id = 0
  const call = async (method, params = {}) => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params })}\n`)
    return JSON.parse((await lines.next()).value).result
  }
  const tool = async (name, args) => JSON.parse((await call("tools/call", { name, arguments: args })).content[0].text)
  try {
    await call("initialize")
    const { tools } = await call("tools/list")
    assert.deepEqual(tools.map((t) => [t.name, t.inputSchema.required]), [
      ["vet402_check", ["url"]],
      ["vet402_find_sellers", ["query"]],
    ])
    assert.equal((await tool("vet402_check", { url: "https://bad.example/a" })).status, "BLOCK")
    const found = await tool("vet402_find_sellers", { query: "weather" })
    assert.deepEqual([found.none, found.sellers[0].url], [false, "https://good.example/weather"])
    assert.equal((await tool("vet402_find_sellers", { query: "nothing" })).none, true)
    assert.ok(mock.seen.every((r) => r.agent === "vet402-copilot/0.1.2"))
  } finally {
    child.kill()
    await mock.close()
  }
})
