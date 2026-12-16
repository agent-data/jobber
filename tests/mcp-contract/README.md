# Native MCP package contract check

This fixture exposes the real native MCP HTTP transport with Basic authentication.
It runs no conversation, model, source, memory, or provider request. Its configured
model satisfies native compilation only. The test reads `tools/list` and checks the
public interface. The SDK may return the legacy SSE response envelope.

Use an isolated consumer with the pinned official eve package plus Jobber's generated
patch. Install ordinary dependencies through the package manager. Copy this fixture's
`agent/` into that consumer. Set a temporary `MCP_CHECK_PASSWORD` and start its native
`eve dev --port <unused-local-port>`. Never use your regular Jobber home for this check.

Run `node --test check.mjs` with `MCP_CHECK_ENDPOINT` set to the fixture's
`http://127.0.0.1:<port>/eve/v1/mcp` and the same `MCP_CHECK_PASSWORD`. Stop the owned
fixture process after the check. Keep credentials out of evidence.

The test uses actual public tool discovery. A missing send operation, lost optional
selector, changed legacy mutation inputs, or missing observation fields fails it.
It does not create native receipts or establish runtime projection behavior.
A live conversation can incur provider charges. This check ends at tool discovery.
