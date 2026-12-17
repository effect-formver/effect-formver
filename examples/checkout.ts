import { Effect } from "effect"
import { verify } from "../src/verify"

for (const file of ["retry-checkout.ts", "retry-save.ts"]) {
  const source = await Bun.file(`${import.meta.dir}/${file}`).text()
  const verdict = await Effect.runPromise(verify({ source, target: "charge", budget: 1 }))
  console.log(file, verdict)
}
