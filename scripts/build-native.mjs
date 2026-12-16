import { spawnSync } from 'node:child_process';
import { mkdirSync, copyFileSync } from 'node:fs';

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

mkdirSync('bin', { recursive: true });
mkdirSync('.native-build/swift-cache', { recursive: true });
run('swiftc', ['-O', '-module-cache-path', '.native-build/swift-cache',
  'native/MacBridge.swift', '-o', 'bin/mac-bridge']);
run('cmake', ['-S', 'native', '-B', '.native-build',
  '-DCMAKE_BUILD_TYPE=Release', '-DCMAKE_OSX_ARCHITECTURES=arm64']);
run('cmake', ['--build', '.native-build', '--config', 'Release', '--parallel', '6',
  '--target', 'voice-whisper']);
copyFileSync('.native-build/voice-whisper', 'bin/voice-whisper');
copyFileSync('.native-build/_deps/whisper_cpp-src/LICENSE', 'bin/whisper.cpp-LICENSE');
