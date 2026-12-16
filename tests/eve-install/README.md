# Verify the Eve patch independently

This minimal consumer checks the scheduling extension and its npm installation hook. Use Node 26.14.0 and npm 11.21.3. To check both Eve and the Linq listener in the application, follow the [contributor guide](../../CONTRIBUTING.md).

Copy this directory into a new private directory outside the checkout. Copy the application’s `patches/` directory and `scripts/check-eve-patch.mjs` into the same relative paths in that directory. Run the commands there. No credentials or services are needed.

1. Run `npm ci --ignore-scripts` to install the unchanged package. `npm run typecheck` should fail because the public scheduling method is missing. `node scripts/check-eve-patch.mjs` should report that you need to apply the patch.
2. Run `npm run apply-patches --ignore-scripts`. The explicit script applies and verifies the Eve patch. Run `npm run typecheck` again. It should pass.
3. Run `npm ci` to check the normal postinstall hook. Confirm that the hook reports verified native outputs and `npm run typecheck` still passes.

The [type check](capability.ts) uses the public `RouteHandlerArgs` type. Eve exposes `experimental.schedules.deliver` there without exporting the internal delivery types separately.

See [patch installation and verification](../../patches/README.md#normal-installation).
