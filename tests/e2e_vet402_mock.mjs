// e2e only: the stand-in for vet402 in a process of its own. Writes one line per request.
import fs from "node:fs"
import { startMock } from "./mock.mjs"

const mock = await startMock()
const push = mock.seen.push
mock.seen.push = (row) => {
  fs.appendFileSync(process.argv[2], `${row.path}\n`)
  return push.call(mock.seen, row)
}
console.log(mock.api)
