# Contributing

Use Node.js 22 or 24 and npm.

```sh
npm ci
npm test
npm run example
bash scripts/check-consumer.sh
```

Describe the request and catalog shapes affected by policy changes, and give the expected route and reason. Add a focused test when changing a threshold, eligibility rule, or decision. Use synthetic tool definitions and fixtures in examples and issues.

The core library is a pure routing policy. Keep protocol clients, model calls, tool authorization, and sandboxing in the host or examples. Review changes to reason codes and exported types as public API changes.

## Release

Update the version and changelog together, run CI, and tag the reviewed commit. Pack that checkout and verify a consumer install. Publish a GitHub Release for the matching tag. The release workflow builds the tagged checkout, verifies the package in a clean project, and attaches the tarball.

```sh
npm pack
bash scripts/check-consumer.sh "$PWD/mcp-dispatch-0.1.1.tgz"
```

Use the version from `package.json` in the filename, tag, and release notes. Verify the public tarball URL with a clean install after publishing.
