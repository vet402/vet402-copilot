import assert from "node:assert/strict"
import { afterEach, beforeEach, describe, it } from "node:test"
import http from "node:http"
import { configureClient, find, resetClientForTests } from "../vendor/guard-core/index.js"

function startFindMock(handler) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1")
    const query = Object.fromEntries(url.searchParams.entries())
    const out = handler(url.pathname, query)
    if (out.kind === "sleep") {
      setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200, { "content-type": "application/json" })
          res.end(JSON.stringify(out.body))
        }
      }, out.seconds * 1000).unref?.()
      return
    }
    res.writeHead(out.status, { "content-type": "application/json" })
    res.end(JSON.stringify(out.body))
  })
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const base = `http://127.0.0.1:${server.address().port}`
      resolve({
        base,
        close: () =>
          new Promise((done) => {
            server.closeAllConnections?.()
            server.close(done)
          }),
      })
    })
  })
}

beforeEach(() => resetClientForTests())
afterEach(() => resetClientForTests())

function coreOpts(api, timeoutMs) {
  return { api, timeoutMs, userAgent: "vet402-copilot/0.1.2" }
}

describe("vet402_find via guard-core find()", () => {
  it("keeps 90-day sellers when delivered_30d is zero", async () => {
    const mock = await startFindMock((path) => {
      if (path.startsWith("/api/v1/find")) {
        return {
          kind: "json",
          status: 200,
          body: {
            window_days: 90,
            words_not_used: ["liquidity"],
            alternatives: [
              {
                url: "https://seller.example/pools",
                delivered_30d: 0,
                delivered_90d: 2,
                last_delivered_at: "2026-12-26T16:31:57.845Z",
                call_with: { method: "GET" },
              },
            ],
          },
        }
      }
      return { kind: "json", status: 404, body: {} }
    })
    configureClient(coreOpts(mock.base, 50))
    try {
      const out = await find("trending liquidity pools")
      assert.equal(out.none, false)
      assert.equal(out.sellers.length, 1)
      assert.equal(out.window_days, 90)
    } finally {
      await mock.close()
    }
  })

  it("30-day answers still require delivered_30d at least one", async () => {
    const row = {
      url: "https://seller.example/w",
      delivered_30d: 2,
      call_with: { method: "GET" },
    }
    const mock = await startFindMock((path) => {
      if (path.startsWith("/api/v1/find")) {
        return {
          kind: "json",
          status: 200,
          body: { window_days: 30, alternatives: [row, { ...row, delivered_30d: 0, delivered_90d: 1 }] },
        }
      }
      return { kind: "json", status: 404, body: {} }
    })
    configureClient(coreOpts(mock.base, 400))
    try {
      const out = await find("weather")
      assert.equal(out.sellers.length, 1)
      assert.equal(out.sellers[0].delivered_30d, 2)
    } finally {
      await mock.close()
    }
  })

  it("returns none when empty list", async () => {
    const mock = await startFindMock((path) =>
      path.startsWith("/api/v1/find")
        ? { kind: "json", status: 200, body: { alternatives: [] } }
        : { kind: "json", status: 404, body: {} },
    )
    configureClient(coreOpts(mock.base, 400))
    try {
      assert.equal((await find("no-match-xyz")).none, true)
    } finally {
      await mock.close()
    }
  })

  it("marks unavailable on timeout", async () => {
    const mock = await startFindMock((path) => {
      if (path.startsWith("/api/v1/find")) {
        return { kind: "sleep", seconds: 0.5, body: { alternatives: [] } }
      }
      return { kind: "json", status: 404, body: {} }
    })
    configureClient(coreOpts(mock.base, 50))
    try {
      const out = await find("slow-query-xyz")
      assert.deepEqual([out.unavailable, out.none], [true, false])
    } finally {
      await mock.close()
    }
  })
})