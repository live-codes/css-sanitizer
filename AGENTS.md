<!--VITE PLUS START-->

# Using Vite+, the Unified Toolchain for the Web

This project is using Vite+, a unified toolchain built on top of Vite, Rolldown, Vitest, tsdown, Oxlint, Oxfmt, and Vite Task. Vite+ wraps runtime management, package management, and frontend tooling in a single global CLI called `vp`. Vite+ is distinct from Vite, and it invokes Vite through `vp dev` and `vp build`. Run `vp help` to print a list of commands and `vp <command> --help` for information about a specific command.

Docs are local at `node_modules/vite-plus/docs` or online at https://viteplus.dev/guide/.

## Review Checklist

- [ ] Run `vp install` after pulling remote changes and before getting started.
- [ ] Run `vp check` and `vp test` to format, lint, type check and test changes.
- [ ] Check if there are `vite.config.ts` tasks or `package.json` scripts necessary for validation, run via `vp run <script>`.
- [ ] If setup, runtime, or package-manager behavior looks wrong, run `vp env doctor` and include its output when asking for help.

<!--VITE PLUS END-->

# CSS Sanitizer — Project Guide

A zero-dependency CSS sanitizer that strips dangerous patterns from untrusted CSS. Pure TypeScript, no browser APIs.

## Architecture

Single-pass character scanner (no AST, no full tokenizer). The scanner walks input character by character, tracking context and emitting safe CSS directly.

- `src/scanner.ts` — constants (blocklists), scanner core, helper functions (`readIdent`, `readString`, `skipComment`, `skipBalancedParens`), and `sanitizeCSS` entry point.
- `src/index.ts` — public API re-export.
- `tests/scanner.test.ts` — unit tests for helper functions.
- `tests/index.test.ts` — integration tests for `sanitizeCSS`.

## Key Design Decisions

- **No regex for security-critical matching.** Regex is bypassable via nested parens, CSS escapes, and string context. The scanner tracks string/comment/paren/brace state and decodes CSS escapes before blocklist comparison.
- **Escape decoding is the security core.** `readIdent` returns both `raw` (for output) and `decoded` (for comparison). Without it, `ur\6c(`, `@\69 mport`, `beh\61 vior` bypass the blocklist.
- **Blocklist model.** Strips known-dangerous patterns (`@import`, `@charset`, `@namespace`, `behavior`, `-moz-binding`, `expression()`); keeps everything else.
- **`url()` stripping with `data:` exception.** All `url()` calls are stripped except `data:` URLs, which are inline resources that make no external request and can't be used for exfiltration. `@import` is stripped entirely regardless of URL scheme — `@import url(data:text/css,...)` would import unsanitized CSS.
- **Empty-declaration removal.** When a function strip leaves a declaration value empty, the entire declaration is removed (not left as `prop:;`).
- **Comments stripped.** All comments are removed since they can obscure attacks.

## Conventions

- No external dependencies. Keep the bundle small.
- Helper functions in `scanner.ts` are exported so they can be unit-tested directly.
- Tests use `vite-plus/test` (Vitest). Integration tests assert exact output strings — update expectations if output formatting changes.
- Run `vp check --fix` to auto-format before committing.
