// Ad-hoc code signing for macOS builds.
//
// We have no Apple Developer ID, but Apple Silicon Macs refuse to run code
// without a valid signature, and packaging changes the Electron bundle after
// it was signed. An ad-hoc signature ("-") costs nothing and makes the app
// runnable; users still have to get past Gatekeeper once (xattr -cr).
const { execFileSync } = require('child_process');

exports.default = async function adhocSign(opts) {
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', opts.app], { stdio: 'inherit' });
};
