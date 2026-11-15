# Contributing to Gravity

Thanks for helping. Gravity is a relativity laboratory: a Rust physics engine compiled to
WebAssembly, and a set of React labs that only ever show numbers the engine produced. Most of the
rules below protect that promise.

## Setting up

You need Node 24 or newer and [rustup](https://rustup.rs). The pinned toolchain in
`rust-toolchain.toml` (Rust 1.94.0 with `wasm32-unknown-unknown`, rustfmt and clippy) installs
itself on the first build.

```bash
npm install
```

```bash
npm run dev
```

The lab runs at http://127.0.0.1:5190. Local development is plain HTTP on purpose; don't add
certificates or HTTPS to the dev or preview servers.

## Before you open a pull request

```bash
npm run check
```

This runs rustfmt, clippy with warnings as errors, the Rust tests, a wasm build, the TypeScript
engine tests and the typecheck. CI runs the same command, so a pull request that fails it locally
will fail there too.

Keep each pull request to one change, and say in its description what a reviewer should look at
in the labs to see it.

## Rules for the engine

- All physics lives in `crates/gravity-core`. The interface never computes a clock rate itself; it
  asks the engine through `useEngine(op, args)` or `raw(json)` in `apps/lab/src/lib`.
- `gravity-core` has no dependencies and carries its own JSON in `json.rs`. Don't add any.
- Carry rates as ln(dτ/dt) (`num::Rate`). Never form `1 - x` for a small offset; recover offsets
  with `expm1`.
- Every result states its `model` and its `kind`: `exact`, `1PN` or `numerical`.
- Cite the source of any new constant. The engine uses 2019 SI, CODATA 2022, IAU 2015 and JPL
  DE440.

### Adding an operation

A new operation needs all four of these:

1. A handler in `crates/gravity-core/src/protocol.rs`.
2. An entry in `capabilities`.
3. A Rust test, ideally against a published value.
4. Request and result types in `packages/engine/src/protocol.ts`.

Then rebuild the wasm with `npm run build:wasm` so the labs pick it up. Steps 1 to 4 must all be
in the same pull request.

## Rules for the labs

- Don't show a number in the interface that the engine did not produce.
- Each lab is a visual explanation for adults. Keep labels in sentence case and the writing plain.
- Check the lab at phone width and with reduced motion turned on.

## Commits

Write commit messages in the imperative ("Add the Unruh lab", not "Added"). Don't add AI
attribution lines (`Co-Authored-By` for an AI tool, "Generated with", and so on) to commits, pull
requests, tags or release notes.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
