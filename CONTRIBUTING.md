# Contributing

Thanks for helping. Bug reports, ideas and pull requests are all welcome. FCC is maintained by Flak (flakd).

## License and CLA
FCC is GPL-3.0 ([LICENSE](LICENSE)). Contributions are accepted under the Harmony
[Contributor License Agreement](CLA.md). You sign by ticking the CLA box in the pull request template: no extra tool or
account is needed. You keep the copyright in
your work. If any part comes from someone else, name its source and license in the pull request.

## Reporting a problem
1. Check [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).
2. Note the extension version, Chrome version, what you did and what you saw. Remove personal contact details and
   message text before sharing screenshots or logs.

## Making a change
1. Use Node.js 24. Run `npm.cmd ci --ignore-scripts`.
2. Keep each commit small: one file or one logical step, with a message that says what changed and why.
3. Add or update tests for the change. Use made-up contact data only (example.org, example.com, 555 numbers).
4. Run the full check before committing:
   ```powershell
   npm.cmd run check
   npm.cmd audit
   npm.cmd audit signatures
   ```
5. Update [CHANGELOG.md](CHANGELOG.md), the README and [docs/TESTING.md](docs/TESTING.md) when behavior changes, then run `npm run docs` to rebuild the HTML guide.
6. Bump the version in `package.json`, `package-lock.json` and `build.js` together, and tag the release `v<version>`.

## Rules
- Never run tests against a real Google account with auto-save on.
- Never commit `client.txt`, tokens or real contact data.
- Keep `public.key` unchanged: it fixes the extension ID that the Google OAuth client depends on.
- Credit only Flak (flakd) in code, docs, commits and tags, except where a third-party license requires a notice.
