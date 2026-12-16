import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Model } from './shared';

export const models = {
  'whisper-tiny': {
    file: 'ggml-tiny.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin',
    algorithm: 'sha1',
    digest: 'bd577a113a864445d4c299885e0cb97d4ba92b5f',
  },
  'whisper-base': {
    file: 'ggml-base.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin',
    algorithm: 'sha1',
    digest: '465707469ff3a37a2b9b8d8f89f2f99de7299dac',
  },
  'whisper-small': {
    file: 'ggml-small.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin',
    algorithm: 'sha1',
    digest: '55356645c2b361a969dfd0ef2c5a50d530afd8d5',
  },
  whisper: {
    file: 'ggml-large-v3-turbo.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin',
    algorithm: 'sha1',
    digest: '4af2b29d7ec73d781377bfd1758ca957a807e941',
  },
  qwen: {
    file: 'Qwen3-4B-Instruct-2507-Q4_K_M.gguf',
    url: 'https://huggingface.co/lmstudio-community/Qwen3-4B-Instruct-2507-GGUF/resolve/dc2e722/Qwen3-4B-Instruct-2507-Q4_K_M.gguf',
    algorithm: 'sha256',
    digest: '8cdb57cbb880d313736a9bc4e3d3d2485f145b5e19cf33783746e753e82641fc',
  },
} satisfies Record<Model, { file: string; url: string; algorithm: string; digest: string }>;

export async function downloadModel(directory: string, model: Model, progress: (value: number) => void) {
  const spec = models[model];
  const path = join(directory, spec.file);
  const partial = path + '.part';
  await mkdir(directory, { recursive: true });
  try {
    const response = await fetch(spec.url);
    if (!response.ok || !response.body) throw new Error(`Model download failed (HTTP ${response.status}).`);

    const total = Number(response.headers.get('Content-Length'));
    const hash = createHash(spec.algorithm);
    let count = 0;
    let last = 0;
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        hash.update(chunk);
        count += chunk.length;
        const percent = total ? Math.min(99, Math.floor(count / total * 100)) : 0;
        if (last !== percent) {
          last = percent;
          progress(percent);
        }
        callback(null, chunk);
      },
    });
    await pipeline(Readable.from(response.body), meter, createWriteStream(partial, { mode: 0o600 }));
    if (hash.digest('hex') !== spec.digest) throw new Error('Model checksum did not match. Please retry.');
    await rename(partial, path);
  } finally {
    await rm(partial, { force: true });
  }
}
