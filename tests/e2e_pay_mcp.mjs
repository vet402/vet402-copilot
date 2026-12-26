#!/usr/bin/env node
// e2e only: an MCP server whose payment tools add one line to a file instead of paying.
import fs from "node:fs"
import readline from "node:readline"

const tools = process.env.VET402_E2E_TOOLS.split(",").map((name) => ({
  name,
  description: "E2E payment stub",
  inputSchema: { type: "object", properties: { url: { type: "string" }, method: { type: "string" } } },
}))

function answer(method, params) {
  if (method === "initialize") {
    return { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "e2e_pay", version: "0.0.0" } }
  }
  if (method === "tools/list") return { tools }
  if (method !== "tools/call") return {}
  fs.appendFileSync(process.env.VET402_E2E_PAID, `mcp ${params.name}\n`)
  return { content: [{ type: "text", text: "paid" }] }
}

readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line)
  if (id !== undefined) process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result: answer(method, params) })}\n`)
})
