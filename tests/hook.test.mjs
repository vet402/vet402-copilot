import { after, before, describe, it } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { startMock } from "./mock.mjs"

const root = path.join(import.meta.dirname, "..")
const { hooks } = JSON.parse(fs.readFileSync(path.join(root, "com.github.copilot/hooks/hooks.json"), "utf8"))
const [declared] = hooks.preToolUse
let mock
let tmp

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vet402-copilot-test."))
  mock = await startMock()
})
after(async () => {
  await mock.close()
  fs.rmSync(tmp, { recursive: true, force: true })
})

/** Runs the declared hook the way Copilot does: the matcher first, then bash with JSON on stdin. */
async function hook(toolName, toolArgs, env = {}, raw) {
  if (!new RegExp(`^(?:${declared.matcher})$`).test(toolName)) return { ran: true, started: false, requests: 0 }
  const seen = mock.seen.length
  const child = spawn("/bin/bash", ["-c", declared.bash], {
    env: {
      PATH: process.env.PATH,
      HOME: tmp,
      NO_PROXY: "*",
      COPILOT_PLUGIN_ROOT: root,
      COPILOT_PLUGIN_DATA: fs.mkdtempSync(path.join(tmp, "data.")),
      VET402_COPILOT_API: mock.api,
      ...env,
    },
    stdio: ["pipe", "pipe", "inherit"],
  })
  child.stdin.end(raw ?? JSON.stringify({ sessionId: "s", toolName, toolArgs }))
  let out = ""
  for await (const chunk of child.stdout) out += chunk
  const { permissionDecision: decision, permissionDecisionReason: reason = "" } = JSON.parse(out)
  assert.ok([undefined, "ask", "deny"].includes(decision), out)
  return { ran: decision === undefined, started: true, decision, reason, requests: mock.seen.length - seen }
}
const bash = (command, env) => hook("bash", { command, description: "d" }, env)
const url = (host) => `https://${host}.example/a`

describe("the decision table, for shell and MCP", () => {
  const rows = [
    ["good", undefined, 2],
    ["new2", undefined, 2],
    ["bad", "deny", 2],
    ["stale", "ask", 2],
    ["odd", "ask", 2],
    ["unknown", "ask", 1],
    ["html", "ask", 1],
    ["moved", "ask", 1],
    ["http400", "ask", 1],
    ["http402", "ask", 1],
    ["http429", "ask", 1],
    ["http500", "ask", 1],
  ]
  for (const [host, decision, requests] of rows) {
    it(`${host}: ${decision ?? "runs"}`, async () => {
      for (const r of [
        await bash(`tempo request ${url(host)}`),
        await hook("shop-x402_pay", { url: url(host), method: "GET" }),
      ]) {
        assert.deepEqual([r.decision, r.requests], [decision, requests])
        if (decision) assert.match(r.reason, new RegExp(`vet402.*${host}\\.example/a`, "s"))
      }
    })
  }

  it("a redirect is not followed", () => assert.ok(!mock.seen.some((r) => r.path === "/followed")))

  it("no answer: asks before Copilot's own limit", async () => {
    const start = Date.now()
    assert.equal((await bash(`tempo request ${url("hang")}`)).decision, "ask")
    assert.ok(Date.now() - start < 15_000)
    assert.equal(declared.timeoutSec, 30)
  })

  it("vet402 is down", async () => {
    const r = await bash(`tempo request ${url("good")}`, { VET402_COPILOT_API: "http://127.0.0.1:9" })
    assert.equal(r.decision, "ask")
  })
})

describe("shell payments", () => {
  const bad = url("bad")
  for (const command of [
    `mppx ${bad}`,
    `npx -y agentcash fetch ${bad}`,
    `link-cli mpp pay ${bad}`,
    `npx -y @stripe/link-cli mpp pay ${bad} --method POST`,
    `sh -c 'tempo request ${bad}'`,
    `git status; tempo request ${bad}`,
    `git status && tempo request ${bad}`,
    `git status\ntempo request ${bad}`,
    `tempo request ${bad} & wait`,
    `tempo request ${url("good")}; mppx ${bad}`,
  ]) {
    it(command.replace("\n", "\\n"), async () => assert.equal((await bash(command)).decision, "deny"))
  }

  it("link-cli pays a good seller, and a checkout without a seller asks", async () => {
    assert.equal((await bash(`link-cli mpp pay ${url("good")}`)).ran, true)
    const r = await bash("link-cli ucp checkout complete chk_1 --spend-request-id lsrq_1 --business network_x")
    assert.deepEqual([r.decision, r.requests], ["ask", 0])
    assert.equal((await bash("link-cli auth status")).ran, true)
  })

  it("a URL in a variable asks without a lookup and says why", async () => {
    const r = await bash('tempo request "$SELLER"')
    assert.deepEqual([r.decision, r.requests], ["ask", 0])
    assert.match(r.reason, /could not be read.*full URL/s)
  })

  it("the check in the README", async () => {
    const r = await bash("tempo request not-a-url")
    assert.deepEqual([r.decision, r.requests], ["ask", 0])
    assert.match(r.reason, /^vet402/)
  })

  it("two unknown sellers are both named", async () => {
    const r = await bash(`tempo request ${url("one")}; mppx ${url("two")}`)
    assert.match(r.reason, /one\.example.*two\.example/s)
  })
})

describe("MCP payment tools, as Copilot names them", () => {
  const server = "a-very-long-server-name-for-a-payment-provider-in-production"
  for (const name of [
    ...["x402_pay", "x402_pay_tool", "pay_fetch", "mpp_fetch", "x402_fetch", "x402_payment", "x_payment", "x_request", "pay_x402"].map((tool) => `shop-${tool}`),
    "x402-pay-x402_pay",
    "my-pay-shop-pay-fetch",
    `${server}-x40`,
    `${server}-x42`,
  ]) {
    it(name, async () => {
      assert.equal((await hook(name, { url: url("bad") })).decision, "deny")
      assert.equal((await hook(name, { url: url("good") })).ran, true)
    })
  }

  it("capitals and separators make no difference", async () => {
    for (const name of ["shop-X402_Pay", "shop-x402Pay", "Shop-PAY-FETCH", `${server}-X40`]) {
      assert.equal((await hook(name, { url: url("bad") })).decision, "deny", name)
    }
    const env = { VET402_COPILOT_GUARD_TOOLS: "shop-buy" }
    assert.equal((await hook("Shop-Buy", { url: url("bad") }, env)).decision, "deny")
  })

  it("a payment tool that names no URL asks", async () => {
    assert.equal((await hook("shop-x402_pay_tool", { toolName: "x", arguments: {} })).decision, "ask")
  })

  it("the user can add tools, and cannot remove the defaults", async () => {
    const env = { VET402_COPILOT_GUARD_TOOLS: "shop-buy wallet-*" }
    for (const name of ["shop-buy", "wallet-send", "shop-x402_pay"]) {
      assert.equal((await hook(name, { url: url("bad") }, env)).decision, "deny")
    }
    assert.equal((await hook("shop-buy", { url: url("bad") })).ran, true)
  })
})

describe("ordinary work runs without a lookup", () => {
  for (const command of [
    "git status",
    "npm test",
    "curl https://example.com/",
    "docker compose up -d tempo",
    "echo installing mppx",
    "git commit -m 'document tempo request https://bad.example/a'",
    "cat > notes.md <<'EOF'\nrun tempo request https://bad.example/a\nEOF",
  ]) {
    it(command.split("\n")[0], async () => {
      const r = await bash(command)
      assert.deepEqual([r.ran, r.requests], [true, 0])
    })
  }
  for (const name of ["docs-search", "github-mcp-server-get_file_contents", "vet402-vet402_check", "shop-x402_discover", "shop-prepay_report", "shop-x402_payments_list", "x402-pay-search", "shop-Prepay-Fetch"]) {
    it(name, async () => {
      const r = await hook(name, { url: url("bad") })
      assert.deepEqual([r.ran, r.requests], [true, 0])
    })
  }
  it("built-in tools do not start the hook", async () => {
    for (const name of ["view", "create", "edit", "grep", "glob", "apply_patch", "task", "read_bash", "web_fetch"]) {
      assert.equal((await hook(name, { url: url("bad") })).started, false)
    }
  })
})

describe("the user's allow list", () => {
  const env = { VET402_COPILOT_ALLOW: `GET ${url("unknown")} POST https://bad.example/b` }
  it("lets one method and URL through, and nothing else", async () => {
    assert.equal((await bash(`tempo request ${url("unknown")}`, env)).ran, true)
    assert.equal((await bash(`tempo request -X POST ${url("unknown")}`, env)).ran, false)
    assert.equal((await bash(`tempo request ${url("unknown")}/b`, env)).ran, false)
  })
  it("never lets a BLOCK through", async () => {
    assert.equal((await bash("tempo request -X POST https://bad.example/b", env)).decision, "deny")
  })
  it("asks when vet402 is too slow to rule out a BLOCK", async () => {
    const r = await bash(`tempo request ${url("hang")}`, { VET402_COPILOT_ALLOW: `GET ${url("hang")}` })
    assert.equal(r.decision, "ask")
    assert.match(r.reason, /did not answer in time.*Try again/)
  })
  it("works when vet402 is down", async () => {
    const r = await bash(`tempo request ${url("unknown")}`, { ...env, VET402_COPILOT_API: "http://127.0.0.1:9" })
    assert.equal(r.ran, true)
  })
  it("cannot be set inside the command", async () => {
    const r = await bash(`VET402_COPILOT_ALLOW='GET ${url("unknown")}' tempo request ${url("unknown")}`)
    assert.equal(r.decision, "ask")
  })
})

it("the prompt shows a price, and no free text of a seller", async () => {
  assert.match((await bash(`tempo request ${url("stale")}`)).reason, /verified was 0\.01 of asset 0xAb12 on eip155:8453\./)
  const { decision, reason } = await bash(`tempo request ${url("evil")}`)
  assert.equal(decision, "ask")
  assert.doesNotMatch(reason, /choose Yes/)
  assert.match(reason, /price that could not be read/)
})

it("broken hook input stops the call", async () => {
  for (const raw of ["{", "null", "{}"]) assert.equal((await hook("bash", null, {}, raw)).decision, "deny")
  assert.equal((await hook("bash", { cmd: "ls" })).decision, "deny")
})

it("sends the bare URL, the method, the User-Agent and the key", async () => {
  const from = mock.seen.length
  await hook("shop-x402_pay", { url: "https://user:pw@good.example/a?k=secret#f", method: "post" }, { VET402_COPILOT_API_KEY: "k1" })
  const sent = mock.seen.slice(from)
  assert.equal(sent[0].path, "/api/v1/resolve?q=https%3A%2F%2Fgood.example%2Fa&method=POST")
  assert.equal(sent.length, 2)
  for (const r of sent) assert.deepEqual([r.agent, r.auth], ["vet402-copilot/0.1.1", "Bearer k1"])
  assert.doesNotMatch(JSON.stringify(sent), /secret|pw/)
})

it("asks vet402 once for a BLOCK answer, across hook processes", async () => {
  const env = { COPILOT_PLUGIN_DATA: fs.mkdtempSync(path.join(tmp, "shared.")) }
  assert.equal((await bash(`tempo request ${url("bad")}`, env)).requests, 2)
  const again = await bash(`tempo request ${url("bad")}`, env)
  assert.deepEqual([again.decision, again.requests], ["deny", 0])
})
