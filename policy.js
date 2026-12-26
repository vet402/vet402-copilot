import {
  ApprovalLedger,
  decide,
  extractFromTool,
  extractPayments,
  unreadableUrlRecord,
} from "./vendor/guard-core/index.js"
import { lookup } from "./client.js"
import { allowedSellers, extraGuardTools } from "./config.js"

export const SHELL_TOOLS = new Set(["bash", "powershell"])

/** MCP payment tools, on any server. See SOURCES.md. */
export const DEFAULT_GUARD_TOOLS = [
  "x402_pay",
  "x402_pay_tool",
  "pay_fetch",
  "mpp_fetch",
  "x402_fetch",
  "x402_payment",
  "x_payment",
  "x_request",
  "pay_x402",
]

/** Copilot cuts tool names to 64 characters and may replace the last one with a digit. */
const MAX_TOOL_NAME = 64

const URL_KEYS = { "*": ["url", "uri", "endpoint", "href", "target", "resource", "link"] }

const HOW_TO_ALLOW =
  "To stop being asked about a seller, add its method and URL to VET402_COPILOT_ALLOW and restart Copilot."
const TOO_LATE =
  "This seller is in VET402_COPILOT_ALLOW, but vet402 did not answer in time to rule out a BLOCK. Try again in a few seconds."
const WRITE_THE_URL = "vet402 can only check a seller whose full URL is written in the call itself."

function matches(name, pattern) {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")
  return new RegExp(`^${escaped}$`, "i").test(name)
}

/** `X402_Pay`, `x402-pay` and `x402Pay` are the same name. `pay.fetch` arrives as `pay-fetch`. */
const fold = (name) => name.toLowerCase().replace(/[-_.]/g, "")
const GUARDED = DEFAULT_GUARD_TOOLS.map(fold)

/** vet402 may still have a BLOCK for this seller: it did not answer before the timeout. */
const isLate = (record) => record.status === "unavailable" && /before the timeout/.test(record.why ?? "")

/**
 * Copilot names MCP tools `<server>-<tool>`, and both parts may contain "-". So every ending is tried:
 * `x402-pay-x402_pay` gives `pay-x402_pay` and `x402_pay`.
 */
function endings(toolName) {
  const parts = toolName.split("-")
  return parts.map((_, i) => parts.slice(i).join("-"))
}

export function isGuarded(toolName) {
  const names = endings(toolName)
  if (extraGuardTools().some((pattern) => names.some((name) => matches(name, pattern)))) return true
  if (names.some((name) => GUARDED.includes(fold(name)))) return true
  if (toolName.length < MAX_TOOL_NAME) return false
  return names.slice(1).some((name) => GUARDED.some((tool) => tool.startsWith(fold(name.slice(0, -1)))))
}

/** The payments one tool call would make. Throws when a shell command cannot be read. */
function paymentsOf(toolName, args) {
  if (SHELL_TOOLS.has(toolName)) {
    if (typeof args.command !== "string") throw new Error("no command")
    return extractPayments(args.command)
  }
  if (!isGuarded(toolName)) return []
  return [extractFromTool(toolName, args, URL_KEYS) ?? { url: null, method: "GET" }]
}

/** Returns { kind: "pass" }, or "block" or "ask" with a message. */
export async function evaluateBeforeTool(toolName, input) {
  const args = typeof input === "object" && input !== null && !Array.isArray(input) ? input : {}
  let payments
  try {
    payments = paymentsOf(toolName, args)
  } catch {
    return { kind: "block", message: "vet402 could not read this shell command, so it was stopped." }
  }

  const sellers = new Map(payments.map(({ url, method }) => [`${method} ${url}`, { url, method }]))
  const records = await Promise.all(
    [...sellers.values()].map(({ url, method }) =>
      url === null ? unreadableUrlRecord(method) : lookup(url, method),
    ),
  )

  const ledger = new ApprovalLedger()
  for (const seller of allowedSellers()) ledger.remember(seller.url, seller.method)
  // BLOCK removes the seller from the ledger, so the user's list never lets a BLOCK through.
  for (const record of records) ledger.syncRecord(record)
  const allowed = (record) => ledger.isApproved(record.url, record.method)
  const open = records.filter((record) => isLate(record) || !allowed(record))

  const result = decide(open, { canAsk: true, unknownPolicy: "ask" }, open.map((record) => record.method))
  if (result.outcome === "allow") return { kind: "pass" }
  if (result.outcome === "block") return { kind: "block", message: result.message }
  const hint = open.some((record) => !record.url) ? WRITE_THE_URL : open.every(allowed) ? TOO_LATE : HOW_TO_ALLOW
  return { kind: "ask", message: `vet402 check: ${result.message} ${hint}` }
}

/** Copilot shows an "ask" to the user in every interactive mode, and denies it when nobody can answer. */
export async function runPreToolUse(input) {
  if (typeof input?.toolName !== "string") throw new Error("no tool name")
  const { kind, message } = await evaluateBeforeTool(input.toolName, input.toolArgs)
  if (kind === "pass") return {}
  return { permissionDecision: kind === "ask" ? "ask" : "deny", permissionDecisionReason: message }
}
