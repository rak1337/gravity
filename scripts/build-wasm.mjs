// Compiles the Rust engine to WebAssembly and places it beside the TypeScript wrapper.
import { execFileSync } from 'node:child_process'
import { copyFileSync, statSync } from 'node:fs'

const root = new URL('..', import.meta.url).pathname
const args = ['build', '-p', 'gravity-wasm', '--release', '--target', 'wasm32-unknown-unknown', '--locked']
execFileSync('cargo', args, { cwd: root, stdio: 'inherit' })
const out = `${root}packages/engine/gravity.wasm`
copyFileSync(`${root}target/wasm32-unknown-unknown/release/gravity_wasm.wasm`, out)
console.log(`gravity.wasm ${(statSync(out).size / 1024).toFixed(0)} KiB`)
