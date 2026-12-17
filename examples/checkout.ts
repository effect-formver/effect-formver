import { Effect, pipe } from "effect"
import { verify } from "effect-formver/source"

const checkCharge = verify({ target: "charge", budget: 1 })

for (const file of ["retry-checkout.ts", "retry-save.ts"]) {
  const source = await Bun.file(`${import.meta.dir}/${file}`).text()
  const verdict = await pipe(source, checkCharge, Effect.runPromise)
  console.log(file, verdict)
}
