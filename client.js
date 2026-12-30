import { check, configureClient, find, priceSentence } from "./vendor/guard-core/index.js"
import { apiBase, apiKey } from "./config.js"

export const VERSION = "0.1.1"

/** Two requests per seller, so one lookup takes at most 12 seconds. The hook gives up after 20. */
export function setup(timeoutMs = 6000) {
  // Copilot sets COPILOT_PLUGIN_DATA for hooks and MCP servers, and PLUGIN_DATA only for MCP servers.
  const data = process.env.COPILOT_PLUGIN_DATA || process.env.PLUGIN_DATA
  configureClient({
    api: apiBase(),
    apiKey: apiKey(),
    timeoutMs,
    userAgent: `vet402-copilot/${VERSION}`,
    cacheDir: data ? `${data}/block-cache` : undefined,
  })
}

/** The asset and the network in a price come from the seller's own offer, so free text there is not shown. */
const PLAIN_PRICE = /^The last price vet402 verified was [\d.]+( of asset [\w:./-]+)?( on [\w:./-]+)?\.$/
const UNREADABLE_PRICE = priceSentence({ amount: "" })

export async function lookup(url, method = "GET") {
  const record = await check(url, method)
  const plain = !record.price?.startsWith("The last price") || PLAIN_PRICE.test(record.price)
  return plain ? record : { ...record, price: UNREADABLE_PRICE }
}
export const findSellers = (query) => find(query)
