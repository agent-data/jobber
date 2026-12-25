# Native MCP package contract check

This fixture exposes the real native MCP HTTP transport with Basic authentication.
It runs no conversation, model, source, memory, or provider request. Its configured
model satisfies native compilation only. The test reads `tools/list` and checks the
public interface. The SDK may return the legacy SSE response envelope.

Use a private checkout and home. Run `npm ci` at the checkout root so the
[maintained patch](../../patches/README.md) applies. Leave this fixture without
a separate `node_modules`. From `tests/mcp-contract` set a temporary
`MCP_CHECK_PASSWORD` and start
`../../node_modules/.bin/eve dev --host 127.0.0.1 --port <unused-local-port>`.

Run `node --test check.mjs` with `MCP_CHECK_ENDPOINT` set to the fixture's
`http://127.0.0.1:<port>/eve/v1/mcp` and the same `MCP_CHECK_PASSWORD`. Stop the owned
fixture process after the check. Keep credentials out of evidence.

The test uses actual public tool discovery. A missing send operation, lost optional
selector, changed legacy mutation inputs, or missing observation fields fails it.
It does not create native receipts or establish runtime projection behavior.
A live conversation can incur provider charges. This check ends at tool discovery.
