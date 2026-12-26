import { it } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import path from "node:path"

it("a check that never ends stops the call before Copilot's 30 second limit", async () => {
  const child = spawn("node", [path.join(import.meta.dirname, "../com.github.copilot/hooks/pre_tool_use.mjs")], {
    stdio: ["pipe", "pipe", "inherit"], // stdin stays open, so the hook waits
  })
  const guard = setTimeout(() => child.kill(), 26_000)
  let out = ""
  for await (const chunk of child.stdout) out += chunk
  clearTimeout(guard)
  assert.equal(JSON.parse(out).permissionDecision, "deny")
})
