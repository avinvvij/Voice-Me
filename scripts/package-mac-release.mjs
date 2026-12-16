import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const profile = process.env.VOICE_ME_NOTARY_PROFILE || 'voice-me-notary';

function run(command, args, options = {}) {
  execFileSync(command, args, { cwd: root, stdio: 'inherit', ...options });
}

function developerId() {
  const output = execFileSync('/usr/bin/security', ['find-identity', '-v', '-p', 'codesigning'], {
    encoding: 'utf8',
  });
  const identities = [...output.matchAll(/^\s*\d+\)\s+([a-f\d]{40})\s+"(Developer ID Application:[^"]+)"/gim)];
  const requested = process.env.VOICE_ME_SIGNING_IDENTITY;
  if (requested) {
    const match = identities.find(([, hash, name]) => hash === requested.toUpperCase() || name === requested);
    if (match) return match[1];
    throw new Error('VOICE_ME_SIGNING_IDENTITY does not match a valid Developer ID Application identity.');
  }
  if (!identities.length) {
    throw new Error('Install a valid Developer ID Application certificate and its private key in your macOS Keychain.');
  }
  if (identities.length > 1) {
    throw new Error('Set VOICE_ME_SIGNING_IDENTITY to the name or SHA-1 of the Developer ID Application identity to use.');
  }
  return identities[0][1];
}

function packageRelease() {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') {
    throw new Error('Build the Apple Silicon release on an Apple Silicon Mac.');
  }
  const identity = developerId();
  try {
    run('/usr/bin/xcrun', ['notarytool', 'history', '--keychain-profile', profile, '--output-format', 'json'], {
      stdio: ['ignore', 'ignore', 'inherit'],
    });
  } catch {
    throw new Error(`Set up and validate the local notarytool Keychain profile "${profile}" before packaging.`);
  }

  // Keep the public release candidate separate from the ad-hoc development bundle.
  const output = join(root, 'release', `v${manifest.version}-standard`);
  const app = join(output, 'mac-arm64', 'Voice Me.app');
  const zip = join(output, `Voice-Me-${manifest.version}-app.zip`);
  const dmg = join(output, `Voice-Me-${manifest.version}-macos-arm64.dmg`);
  const entitlements = join(root, 'native', 'release-entitlements.plist');
  const config = join(output, 'electron-builder.json');
  mkdirSync(output, { recursive: true });
  writeFileSync(config, JSON.stringify({
    ...manifest.build,
    directories: { ...manifest.build.directories, output },
    forceCodeSigning: true,
    mac: {
      ...manifest.build.mac,
      identity,
      hardenedRuntime: true,
      entitlements,
      entitlementsInherit: entitlements,
      minimumSystemVersion: '26.0',
      // Use notarytool with the selected Keychain profile and verify both tickets below.
      notarize: false,
    },
    dmg: { sign: true, artifactName: basename(dmg), writeUpdateInfo: false },
  }, null, 2));

  const bin = join(root, 'node_modules', '.bin');
  const builder = join(bin, 'electron-builder');
  const options = ['--config', config, '--arm64', '--publish', 'never'];
  run(join(bin, 'install-electron'), []);
  run('npm', ['run', 'build']);
  run(builder, [...options, '--mac', 'dir']);
  run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
  run('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, zip]);
  notarize(zip, app);
  run('/usr/sbin/spctl', ['--assess', '--type', 'execute', '--verbose=2', app]);

  run(builder, [...options, '--mac', 'dmg', '--prepackaged', app]);
  notarize(dmg, dmg);
  run('/usr/bin/hdiutil', ['verify', dmg]);

  const checksum = execFileSync('/usr/bin/shasum', ['-a', '256', basename(dmg)], {
    cwd: output, encoding: 'utf8',
  });
  writeFileSync(join(output, 'SHA256SUMS.txt'), checksum);
  console.log(`Notarized release DMG ready at ${dmg}`);
}

function notarize(submission, stapleTarget) {
  run('/usr/bin/xcrun', ['notarytool', 'submit', submission, '--keychain-profile', profile, '--wait']);
  run('/usr/bin/xcrun', ['stapler', 'staple', stapleTarget]);
  run('/usr/bin/xcrun', ['stapler', 'validate', stapleTarget]);
}

try {
  packageRelease();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
