// electron-builder afterSign hook (macOS). electron-builder itself is configured not to sign.
// Signs the app with a stable identity so macOS keeps privacy permissions across rebuilds:
//   1. $MITTERFLOW_SIGN_IDENTITY if set (e.g. a "Developer ID Application: …" identity for release), else
//   2. the local self-signed "Mitterflow Local Signing" identity if it is in the keychain, else
//   3. ad-hoc ("-"), which macOS treats as a new app on every build.
const { execFileSync } = require('node:child_process');
const path = require('node:path');

module.exports = async function afterSign(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const { signAsync } = require('@electron/osx-sign');
  const appPath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  let identity = process.env.MITTERFLOW_SIGN_IDENTITY || '';
  if (!identity) {
    const ids = execFileSync('security', ['find-identity', '-p', 'codesigning'], { encoding: 'utf8' });
    identity = ids.includes('"Mitterflow Local Signing"') ? 'Mitterflow Local Signing' : '-';
  }
  const release = identity.startsWith('Developer ID');
  console.log(`  • signing with identity: ${identity}`);
  if (!release) {
    // Local build: no hardened runtime, entitlements or timestamp are needed. Sign loose helper executables
    // first, then the bundle and its nested frameworks/helper apps.
    const fs = require('node:fs');
    const binDir = path.join(appPath, 'Contents', 'Resources', 'bin');
    for (const f of fs.existsSync(binDir) ? fs.readdirSync(binDir) : []) {
      execFileSync('codesign', ['--force', '--sign', identity, '--timestamp=none', '-i', `app.mitterflow.${f}`, path.join(binDir, f)], { stdio: 'inherit' });
    }
    execFileSync('codesign', ['--force', '--deep', '--sign', identity, '--timestamp=none', appPath], { stdio: 'inherit' });
    execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'inherit' });
    return;
  }
  await signAsync({
    app: appPath,
    identity,
    identityValidation: false,
    platform: 'darwin',
    preAutoEntitlements: false,
    optionsForFile: () => ({
      // Apple's timestamp service only accepts Apple-issued certificates.
      timestamp: release ? undefined : 'none',
      hardenedRuntime: release,
      entitlements: release ? path.join(__dirname, '..', 'build', 'entitlements', 'mac.plist') : undefined,
    }),
  });
};
