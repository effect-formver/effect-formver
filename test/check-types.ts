/// <reference types="bun" />

import { expect } from "@effect/vitest"

function run(cmd: string[], cwd: string) {
  const result = Bun.spawnSync(cmd, { cwd, stdout: "pipe", stderr: "pipe" })
  const output = `${result.stdout.toString()}${result.stderr.toString()}`
  expect(result.exitCode, `${cmd.join(" ")}\n${output}`).toBe(0)
  return result.stdout.toString()
}

function writeFile(path: string, content: string) {
  const sink = Bun.file(path).writer()
  const written = sink.write(content)
  const ended = sink.end()
  if (written instanceof Promise || ended instanceof Promise) {
    throw new Error(`Unexpected async write when writing ${path}`)
  }
}

// Literal counts must reach TypeScript before erasure. Fixtures are typechecked
// in an isolated project under the package root and never executed.
export function checkTypes(source: string, options: { consumer?: string } = {}) {
  const root = Bun.fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "")
  const dir = run(["mktemp", "-d", `${root}/.formver-XXXXXX`], root).trim()
  const external = options.consumer !== undefined
  function compile(file: string, code: string, emit = false) {
    const config = `${dir}/tsconfig.${file}.json`
    writeFile(config, JSON.stringify({
      extends: "../tsconfig.json",
      compilerOptions: {
        skipLibCheck: !external,
        ...(external && { module: "NodeNext", moduleResolution: "NodeNext" }),
        ...(emit && { noEmit: false, declaration: true, emitDeclarationOnly: true, rootDir: ".", outDir: "out" }),
      },
      include: [file],
    }))
    writeFile(`${dir}/${file}`, code)
    run(["bun", "node_modules/typescript/bin/tsc", "--project", config, "--pretty", "false"], root)
  }
  try {
    if (external) {
      // A self-reference can hide accidental dependencies on private source
      // files in emitted declarations. Import a copy as an installed package.
      writeFile(`${dir}/package.json`, JSON.stringify({ type: "module" }))
      const lib = `${dir}/node_modules/@effect-formver/effect-formver`
      run(["mkdir", "-p", lib], root)
      run(["cp", "-R", `${root}/src`, `${lib}/src`], root)
      run(["cp", `${root}/package.json`, `${lib}/package.json`], root)
    }
    compile("case.ts", source, external)
    if (options.consumer !== undefined) {
      compile("consumer.ts", `import * as Lib from "./out/case.js"\n${options.consumer}`)
    }
  } finally {
    Bun.spawnSync(["rm", "-rf", dir])
  }
}
