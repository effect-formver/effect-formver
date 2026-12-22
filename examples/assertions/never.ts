import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

for (const address of ["", "hello@example.com"]) {
  const validate = Effect.suspend(() =>
    address ? Effect.succeed(address) : Effect.fail("invalid address")
  ).pipe(V.operation("validate"))
  const send = Effect.succeed("sent").pipe(V.operation("send"))
  const delivery = validate.pipe(V.andThen(send))

  // Only validation can fail. No failed delivery can reach send.
  const checked = delivery.pipe(V.verify({ send: { never: true, on: "failure" } }))
  // @ts-expect-error A successful delivery does send.
  delivery.pipe(V.verify({ send: { never: true } }))

  // @ts-expect-error Even a prohibition must name an operation in the workflow.
  delivery.pipe(V.verify({ sends: { never: true } }))
  console.log(await Effect.runPromise(Effect.match(checked.effect, {
    onFailure: error => error,
    onSuccess: status => status,
  })))
}
