import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { Hotkey } from './shared';
import { keys } from './shared';

type Reply = { id?: number; event?: 'up' | 'down'; token?: number; trusted?: boolean; error?: string };

export function startBridge(
  binary: string,
  onKey: (event: 'up' | 'down', token: number) => void,
  onExit: (error: Error) => void,
) {
  const child = spawn(binary);
  let sequence = 0;
  let stopped: Error | undefined;
  const requests = new Map<number, (reply: Reply) => void>();

  function stop(error: Error) {
    if (stopped) return;
    stopped = error;
    for (const resolve of requests.values()) resolve({ error: error.message });
    onExit(error);
  }
  child.on('error', stop);
  child.stdin.on('error', stop);
  child.once('exit', () => stop(new Error('The macOS shortcut helper exited. Relaunch Voice Me.')));
  child.stderr.resume();
  createInterface({ input: child.stdout }).on('line', line => {
    let reply: Reply;
    try { reply = JSON.parse(line); } catch { return; }
    if (reply.id !== undefined) requests.get(reply.id)?.(reply);
    else if (reply.event && reply.token !== undefined) onKey(reply.event, reply.token);
  });

  function request(action: string, data: Record<string, unknown> = {}): Promise<Reply> {
    if (stopped) return Promise.reject(stopped);
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        requests.delete(id);
        reject(new Error('The macOS shortcut helper did not respond.'));
      }, 10_000);
      requests.set(id, reply => {
        clearTimeout(timer);
        requests.delete(id);
        if (reply.error) reject(new Error(reply.error));
        else resolve(reply);
      });
      child.stdin.write(JSON.stringify({ id, action, ...data }) + '\n');
    });
  }

  return {
    bind(key: Hotkey) {
      const modifiers = (key.command ? 256 : 0) | (key.shift ? 512 : 0) |
        (key.option ? 2048 : 0) | (key.control ? 4096 : 0);
      return request('bind', { key: keys[key.code], modifiers });
    },
    async trusted(prompt = false) {
      return Boolean((await request('accessibility', { prompt })).trusted);
    },
    paste(text: string, token: number) { return request('paste', { text, token }); },
    close() { child.stdin.end(); },
  };
}
