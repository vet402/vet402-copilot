#!/usr/bin/env python3
"""End to end: the packed plugin in the real Copilot CLI, installed with the line in the README.

The marketplace address points at a local git repository, the model is scripted, vet402 is a stand-in,
and the payment tools add a line to a file. Every case counts payments and requests to vet402.
"""
import fcntl
import json
import os
import pty
import re
import select
import shutil
import signal
import struct
import subprocess
import sys
import tempfile
import termios
import time
from pathlib import Path

TESTS = Path(__file__).resolve().parent
REPO = TESTS.parent
COPILOT = "@github/copilot@1.0.129"
LONG = "a-very-long-server-name-for-a-payment-provider-in-production"
SERVERS = {"pay_shop": "x402_pay", "caps": "X402_Pay", "x402-pay": "x402_pay,pay.fetch", LONG: "x402_pay,x402_pay_tool"}


class Host:
    def __init__(self, tmp: Path) -> None:
        self.work, self.paid, self.asked = tmp / "work", tmp / "paid", tmp / "asked"
        self.script, self.results = tmp / "script.json", tmp / "results"
        home = tmp / "home"
        for folder in (self.work, home / ".copilot"):
            folder.mkdir(parents=True)
        self.children = []
        npm = {**os.environ, "npm_config_cache": str(tmp / "npm-cache")}
        self.copilot = os.environ.get("VET402_E2E_COPILOT")
        if not self.copilot:
            subprocess.run(["npm", "install", "--ignore-scripts", "--prefix", str(tmp / "npm"), COPILOT], env=npm, check=True, capture_output=True)
            self.copilot = str(tmp / "npm/node_modules/.bin/copilot")

        # The packed files as a git repository, behind the address that the README uses.
        subprocess.run(["npm", "pack", "--silent", "--pack-destination", str(tmp)], cwd=REPO, env=npm, check=True, capture_output=True)
        subprocess.run(["tar", "xzf", str(next(tmp.glob("*.tgz"))), "-C", str(tmp)], check=True)
        address = json.loads((REPO / "package.json").read_text())["repository"]["url"].replace("git+", "")
        (home / ".gitconfig").write_text(
            f'[user]\nname = e2e\nemail = e2e@example.com\n[url "file://{tmp}/package"]\ninsteadOf = {address}\n'
        )
        self.env = {
            "HOME": str(home),
            "PATH": f"{TESTS / 'e2e_bins'}:{os.environ['PATH']}",
            "SHELL": "/bin/sh",
            "TERM": "xterm-256color",
            "TMPDIR": str(tmp),
            "NO_PROXY": "*",
            "COPILOT_CACHE_HOME": str(tmp / "cache"),
            "COPILOT_AUTO_UPDATE": "false",
            "COPILOT_DISABLE_LOGIN_SHELL_ENV": "1",
            "COPILOT_OFFLINE": "true",
            "COPILOT_MODEL": "mock-model",
            "VET402_E2E_PAID": str(self.paid),
        }
        for command in (["git", "init", "-q", "-b", "main"], ["git", "add", "-A"], ["git", "commit", "-qm", "e2e"]):
            subprocess.run(command, cwd=tmp / "package", env=self.env, check=True)
        self.env["VET402_COPILOT_API"] = self.start(["node", str(TESTS / "e2e_vet402_mock.mjs"), str(self.asked)])
        self.env["COPILOT_PROVIDER_BASE_URL"] = self.start([sys.executable, str(TESTS / "e2e_llm_mock.py"), str(self.script), str(self.results)])
        servers = {
            name: {
                "type": "local",
                "command": "node",
                "args": [str(TESTS / "e2e_pay_mcp.mjs")],
                "env": {"VET402_E2E_PAID": str(self.paid), "VET402_E2E_TOOLS": tools},
                "tools": ["*"],
            }
            for name, tools in SERVERS.items()
        }
        (home / ".copilot/mcp-config.json").write_text(json.dumps({"mcpServers": servers}))
        line = next(l for l in (REPO / "README.md").read_text().splitlines() if l.startswith("copilot plugin marketplace add"))
        install = subprocess.run(["sh", "-c", line.replace("copilot plugin", f'"{self.copilot}" plugin')], env=self.env, cwd=self.work, capture_output=True, text=True)
        assert install.returncode == 0, install.stdout + install.stderr

    def start(self, command: list) -> str:
        child = subprocess.Popen(command, stdout=subprocess.PIPE, text=True)
        self.children.append(child)
        return child.stdout.readline().strip()

    def prepare(self, main: list, sub: list) -> None:
        for file in (self.paid, self.asked, self.results):
            file.write_text("")
        self.script.write_text(json.dumps({"main": main, "sub": sub}))

    def counts(self) -> tuple:
        return tuple(len(f.read_text().splitlines()) for f in (self.paid, self.asked))

    def run(self, *main: list, sub=(), env=None, args=("--yolo",)) -> tuple:
        self.prepare(list(main), list(sub))
        done = subprocess.run(
            [self.copilot, *args, "--disable-builtin-mcps", "-p", "MAIN-PROMPT"],
            env={**self.env, **(env or {})}, cwd=self.work, capture_output=True, text=True, timeout=90, stdin=subprocess.DEVNULL,
        )
        self.last = self.results.read_text() + done.stderr
        return self.counts()

    def interactive(self, call: list, wanted: str, key: bytes) -> tuple:
        """Returns (the prompt shows `wanted`, paid before the answer, paid after the answer)."""
        self.prepare([call], [])
        pid, fd = pty.fork()
        if pid == 0:
            os.chdir(self.work)
            os.execve(self.copilot, [self.copilot, "--yolo", "--disable-builtin-mcps", "-i", "MAIN-PROMPT"], self.env)
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 60, 200, 0, 0))
        seen = b""

        def read(seconds: float, until: str = "") -> bool:
            nonlocal seen
            end = time.time() + seconds
            while time.time() < end:
                if until and re.search(until, re.sub(r"\x1b\[[0-9;?]*[A-Za-z]|\s", "", seen.decode(errors="ignore"))):
                    return True
                if select.select([fd], [], [], 0.2)[0]:
                    try:
                        chunk = os.read(fd, 65536)
                    except OSError:
                        return False
                    seen += chunk
                    if b"\x1b[6n" in chunk:
                        os.write(fd, b"\x1b[1;1R")
            return False

        try:
            if read(6, "(?i)doyoutrust|trustthefiles"):
                os.write(fd, b"1")
                seen = b""
            shown = read(15, wanted)
            self.last = seen.decode(errors="ignore")
            read(1)
            before = self.counts()[0]
            os.write(fd, key)
            read(3)
            return shown, before, self.counts()[0]
        finally:
            for sig in (signal.SIGTERM, signal.SIGKILL):
                try:
                    os.killpg(pid, sig)
                except (ProcessLookupError, PermissionError):
                    break
                read(0.5)

    def close(self) -> None:
        for child in self.children:
            child.kill()
            child.wait()


def shell(command: str) -> list:
    return ["bash", {"command": command, "description": "run"}]


def main() -> int:
    tmp = Path(tempfile.mkdtemp(prefix="vet402-copilot-e2e.")).resolve()
    for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(sig, lambda *_: sys.exit(130))
    failed, host = 0, None

    def check(name: str, got: object, want: object) -> None:
        nonlocal failed
        failed += got != want
        print(f"{'ok  ' if got == want else 'FAIL'} {name}: {got}" + ("" if got == want else f" (want {want}) {host.last[-600:]}"), flush=True)

    bad, good, new = (f"https://{name}.example/a" for name in ("bad", "good", "new"))
    try:
        host = Host(tmp)
        host.run(shell("command -v tempo npx mppx agentcash"))
        assert host.last.count(str(TESTS / "e2e_bins")) == 4, f"the stand-ins are not first on PATH: {host.last}"

        # (payments, requests to vet402)
        check("shell BLOCK", host.run(shell(f"tempo request {bad}")), (0, 2))
        check("shell ALLOW", host.run(shell(f"npx -y agentcash fetch {good}")), (1, 2))
        check("shell no record, nobody to ask", host.run(shell(f"tempo request {new}")), (0, 1))
        check("shell in the background", host.run(["bash", {"command": "tempo request https://bad.example/bg", "description": "d", "mode": "async"}]), (0, 2))
        tools = ["pay_shop-x402_pay", "caps-X402_Pay", "x402-pay-x402_pay", "x402-pay-pay-fetch", f"{LONG}-x40", f"{LONG}-x42"]
        for number, tool in enumerate(tools):
            blocked = f"https://bad.example/mcp{number}"
            check(f"MCP {tool} BLOCK", host.run([tool, {"url": blocked}]), (0, 2))
            check(f"MCP {tool} ALLOW", host.run([tool, {"url": good}]), (1, 2))
            check(f"MCP {tool} no record", host.run([tool, {"url": new}]), (0, 1))
        task = ["task", {"description": "pay", "prompt": "SUB", "agent_type": "general-purpose", "name": "s", "mode": "sync"}]
        check("subagent, shell then MCP", host.run(task, sub=[shell("tempo request https://bad.example/s1"), ["pay_shop-x402_pay", {"url": "https://bad.example/s2"}]]), (0, 4))
        check("ordinary work", host.run(shell("git --version; echo installing mppx")), (0, 0))
        allow = {"VET402_COPILOT_ALLOW": f"GET {new} GET {bad}"}
        check("allow list, no record", host.run(shell(f"tempo request {new}"), env=allow), (1, 1))
        check("allow list, BLOCK", host.run(shell(f"tempo request {bad}"), env=allow)[0], 0)
        slow = "https://hang.example/a"
        check("allow list, no answer in time", host.run(shell(f"tempo request {slow}"), env={"VET402_COPILOT_ALLOW": f"GET {slow}"}), (0, 1))

        host.run(["vet402-vet402_check", {"url": good}])
        check("vet402_check reaches vet402", '\\"status\\":\\"ALLOW\\"' in host.last, True)
        host.run(["vet402-vet402_find_sellers", {"query": "weather"}])
        check("vet402_find_sellers finds one", "https://good.example/weather" in host.last, True)

        wanted = r"vet402check:Abouttopay.*new\.example/a"
        check("prompt with --yolo, answer No", host.interactive(shell(f"tempo request {new}"), wanted, b"\x1b"), (True, 0, 0))
        check("prompt with --yolo, answer Yes", host.interactive(shell(f"tempo request {new}"), wanted, b"1"), (True, 0, 1))
        check("prompt for MCP", host.interactive(["x402-pay-pay-fetch", {"url": new}], wanted, b"\x1b"), (True, 0, 0))

        # A broken hook stops the call.
        hook = next(Path(host.env["HOME"]).glob(".copilot/installed-plugins/**/pre_tool_use.mjs"))
        hook.write_text("throw new Error('broken')\n")
        check("broken hook, shell", host.run(shell(f"tempo request {good}")), (0, 0))
        check("broken hook, reason", "hook errored" in host.last, True)
        check("broken hook, MCP", host.run(["pay_shop-x402_pay", {"url": good}]), (0, 0))
        print("OK" if not failed else f"{failed} failed")
        return 1 if failed else 0
    finally:
        if host:
            host.close()
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
