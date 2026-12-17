import { Effect } from "effect"
import * as V from "effect-formver"

for (const address of ["", "hello@example.com"]) {
  const validate = Effect.suspend(() =>
    address ? Effect.succeed(address) : Effect.fail("invalid address")
  ).pipe(V.operation("validate"))
  const send = Effect.succeed("sent").pipe(V.operation("send"))
  const delivery = validate.pipe(V.andThen(send))

  // Only validation can fail. No failed delivery can reach send.
  delivery.pipe(V.assertNever("send", { on: "failure" }))
  // @ts-expect-error A successful delivery does send.
  delivery.pipe(V.assertNever("send"))

  // Absent labels count as zero. Double-check spelling in prohibition rules.
  delivery.pipe(V.assertNever("refund"))
  console.log(await Effect.runPromise(Effect.match(delivery, {
    onFailure: error => error,
    onSuccess: status => status,
  })))
}
