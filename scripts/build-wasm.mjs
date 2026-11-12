// Compiles the Rust engine to WebAssembly and places it beside the TypeScript wrapper.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, statSync } from 'node:fs'

const root = new URL('..', import.meta.url).pathname
const args = ['build', '-p', 'td-wasm', '--release', '--target', 'wasm32-unknown-unknown']
if (existsSync(`${root}Cargo.lock`)) args.push('--locked')
execFileSync('cargo', args, { cwd: root, stdio: 'inherit' })
const out = `${root}packages/engine/td.wasm`
copyFileSync(`${root}target/wasm32-unknown-unknown/release/td_wasm.wasm`, out)
console.log(`td.wasm ${(statSync(out).size / 1024).toFixed(0)} KiB`)
