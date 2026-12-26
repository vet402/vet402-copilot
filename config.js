import { bareUrl } from "./vendor/guard-core/index.js"

/**
 * Settings come from the environment Copilot was started with, or from `env` in the user's own
 * settings.json. Copilot does not read `env` from a repository's settings.
 */
const read = (name) => (process.env[name] ?? "").trim()

export const apiBase = () => read("VET402_COPILOT_API") || "https://vet402.com"
export const apiKey = () => read("VET402_COPILOT_API_KEY") || undefined

/** More MCP payment tools to check. They are added to the defaults and never replace them. */
export const extraGuardTools = () => read("VET402_COPILOT_GUARD_TOOLS").split(/[\s,]+/).filter(Boolean)

/** `GET https://a.example/x POST https://b.example/y`. A URL without a method means GET. */
export function allowedSellers() {
  const rows = []
  let method = "GET"
  for (const token of read("VET402_COPILOT_ALLOW").split(/\s+/)) {
    if (/^[A-Za-z]{1,10}$/.test(token)) {
      method = token.toUpperCase()
      continue
    }
    if (/^https?:\/\//i.test(token) && URL.canParse(token)) rows.push({ url: bareUrl(token), method })
    method = "GET"
  }
  return rows
}
