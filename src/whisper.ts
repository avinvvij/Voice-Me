import { spawn } from 'node:child_process';
import type { Settings } from './shared';

export function startWhisper(binary: string, model: string) {
  const child = spawn(binary, [model]);
  const closed = new Promise<void>(resolve => child.once('close', () => resolve()));
  let buffered = Buffer.alloc(0);
  let failure: Error | undefined;
  let pending: { resolve: (message: string) => void; reject: (error: Error) => void } | undefined;

  function fail(error: Error) {
    failure ??= error;
    pending?.reject(failure);
    pending = undefined;
  }

  function response() {
    if (failure) return Promise.reject(failure);
    if (pending) return Promise.reject(new Error('Whisper is already processing audio.'));
    return new Promise<string>((resolve, reject) => { pending = { resolve, reject }; });
  }

  child.on('error', fail);
  child.stdin.on('error', fail);
  child.on('exit', () => fail(new Error('The local Whisper process exited.')));
  child.stderr.on('data', data => process.stderr.write(data));
  child.stdout.on('data', (chunk: Buffer) => {
    buffered = Buffer.concat([buffered, chunk]);
    if (buffered.length < 4) return;
    const header = buffered.readUInt32LE(0);
    const length = header & 0x7fffffff;
    if (buffered.length < 4 + length) return;
    const result = buffered.toString('utf8', 4, length + 4);
    buffered = buffered.subarray(length + 4);
    const receiver = pending;
    pending = undefined;
    if ((header >>> 31) === 1) receiver?.reject(new Error(result));
    else receiver?.resolve(result);
  });

  const ready = response();
  return {
    ready,
    get failed() { return failure !== undefined; },
    async transcribe(samples: ArrayBuffer, language: Settings['language']) {
      await ready;
      const result = response();
      if (failure) return result;
      const input = Buffer.alloc(5 + samples.byteLength);
      input.writeUInt32LE(samples.byteLength / 4, 0);
      input[4] = language === 'en' ? 1 : language === 'hi' ? 2 : 0;
      Buffer.from(samples).copy(input, 5);
      child.stdin.write(input);
      return (await result).trim();
    },
    close() {
      child.kill();
      return closed;
    },
  };
}
