/// <reference types="bun" />

import { expect, it } from "@effect/vitest"

function run(cmd: string[], cwd: string) {
  const result = Bun.spawnSync(cmd, { cwd, stdout: "pipe", stderr: "pipe" })
  const output = `${result.stdout.toString()}${result.stderr.toString()}`
  expect(result.exitCode, `${cmd.join(" ")}\n${output}`).toBe(0)
  return result.stdout.toString()
}

function findNode() {
  for (const dir of (Bun.env.PATH ?? "").split(":")) {
    const bin = dir ? Bun.which("node", { PATH: dir }) : null
    if (!bin) continue
    const probe = Bun.spawnSync([bin, "-e", "process.stdout.write(String('Bun' in globalThis))"], {
      stdout: "pipe",
      stderr: "pipe",
    })
    if (probe.exitCode === 0 && probe.stdout.toString() === "false") return bin
  }
  throw new Error("Could not find a real Node.js binary on PATH")
}

async function readDependencies(path: string): Promise<Record<string, string>> {
  const manifest: unknown = await Bun.file(path).json()
  if (typeof manifest !== "object" || manifest === null || !("dependencies" in manifest)) {
    throw new Error(`Missing dependencies in ${path}`)
  }
  const { dependencies } = manifest
  if (typeof dependencies !== "object" || dependencies === null) {
    throw new Error(`Invalid dependencies in ${path}`)
  }
  const entries: [string, string][] = []
  for (const [name, version] of Object.entries(dependencies)) {
    if (typeof version !== "string") {
      throw new Error(`Invalid dependency version for ${name} in ${path}`)
    }
    entries.push([name, version])
  }
  return Object.fromEntries(entries)
}

it("packed library builds cleanly and works in an isolated NodeNext project", async () => {
  const root = Bun.fileURLToPath(new URL("..", import.meta.url))
  const tsc = Bun.fileURLToPath(new URL("../node_modules/typescript/bin/tsc", import.meta.url))
  const rootDeps = await readDependencies(`${root}/package.json`)

  const tmp = run(["mktemp", "-d"], root).trim()
  const pkgDir = `${tmp}/pkg`
  const consumerDir = `${tmp}/consumer`
  try {
    run(["bun", "--bun", "vite", "build", "--outDir", pkgDir], root)
    run(["bun", tsc, "-p", "tsconfig.build.json", "--outDir", `${pkgDir}/types`], root)
    run(["bun", "pm", "pack"], pkgDir)

    const tarballs = Array.from(new Bun.Glob("*.tgz").scanSync(pkgDir))
    expect(tarballs).toHaveLength(1)

    const installedPkgDir = `${consumerDir}/node_modules/@effect-formver/effect-formver`
    run(["mkdir", "-p", installedPkgDir], tmp)
    run(["tar", "-xzf", `${pkgDir}/${tarballs[0]}`, "--strip-components=1", "-C", installedPkgDir], tmp)

    const bundle = await Bun.file(`${installedPkgDir}/index.js`).text()
    expect(bundle).not.toContain("#formver/")

    const packedDeps = await readDependencies(`${installedPkgDir}/package.json`)
    expect(packedDeps).toEqual(rootDeps)
    for (const dep of Object.keys(packedDeps)) {
      run(["cp", "-R", `${root}/node_modules/${dep}`, `${consumerDir}/node_modules/${dep}`], tmp)
    }

    await Bun.write(`${consumerDir}/package.json`, JSON.stringify({ type: "module" }))
    await Bun.write(`${consumerDir}/tsconfig.json`, JSON.stringify({
      compilerOptions: {
        target: "ES2022",
        module: "NodeNext",
        moduleResolution: "NodeNext",
        strict: true,
        skipLibCheck: false,
        noEmit: true,
      },
      include: ["check.ts"],
    }))
    await Bun.write(`${consumerDir}/check.ts`, `
      import { Effect } from "effect"
      import * as V from "@effect-formver/effect-formver"

      const charge = Effect.succeed("paid").pipe(V.operation("charge", { atMost: 1 }))
      let attempts = 0
      const save = Effect.suspend(() =>
        ++attempts === 1 ? Effect.fail("offline") : Effect.succeed("saved"),
      ).pipe(V.operation("save"))

      const valid = charge.pipe(
        V.andThen(save.pipe(V.retry({ times: 1 }))),
        V.verify({ charge: { before: "save", atMost: 1 } }),
      )

      // @ts-expect-error Retrying the whole workflow can run charge twice.
      charge.pipe(V.andThen(save), V.retry({ times: 1 }))

      const result = await Effect.runPromise(valid.effect)
      console.log(JSON.stringify({ result, bun: "Bun" in globalThis }))
    `)

    run(["bun", tsc, "--project", consumerDir, "--pretty", "false"], consumerDir)
    expect(JSON.parse(run(["bun", `${consumerDir}/check.ts`], consumerDir))).toEqual({
      result: "saved",
      bun: true,
    })
    expect(JSON.parse(run([findNode(), `${consumerDir}/check.ts`], consumerDir))).toEqual({
      result: "saved",
      bun: false,
    })
  } finally {
    Bun.spawnSync(["rm", "-rf", tmp])
  }
}, 30_000)
