#!/usr/bin/env node
import { setup } from "../../client.js"
import { runPreToolUse } from "../../policy.js"

/** Copilot runs the tool when a hook takes longer than its timeoutSec (30), so this answers first. */
const GIVE_UP_MS = 20_000

const deny = (permissionDecisionReason) => ({ permissionDecision: "deny", permissionDecisionReason })

async function answer() {
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  setup()
  return runPreToolUse(JSON.parse(Buffer.concat(chunks).toString("utf8")))
}

const late = new Promise((resolve) => {
  setTimeout(resolve, GIVE_UP_MS, deny("The vet402 check took too long, so this call was stopped."))
})
const output = await Promise.race([answer(), late]).catch(() =>
  deny("The vet402 check failed, so this call was stopped."),
)
process.stdout.write(`${JSON.stringify(output)}\n`, () => process.exit(0))
