import { maxSeconds } from './shared';

type Recording = {
  token: number;
  stopped: boolean;
  context?: AudioContext;
  stream?: MediaStream;
  worklet?: AudioWorkletNode;
  chunks: Float32Array[];
  count: number;
};

let current: Recording | undefined;

function release(recording: Recording) {
  if (current === recording) current = undefined;
  recording.stream?.getTracks().forEach(track => track.stop());
  if (recording.context && recording.context.state !== 'closed') void recording.context.close();
}

function complete(recording: Recording) {
  if (current !== recording) {
    release(recording);
    return;
  }
  const merged = new Float32Array(recording.count);
  let offset = 0;
  for (const chunk of recording.chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  release(recording);
  window.voice.audio(recording.token, merged.buffer);
}

async function start(token: number, deviceId?: string) {
  if (current) release(current);
  const recording: Recording = { token, stopped: false, chunks: [], count: 0 };
  current = recording;
  try {
    recording.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        channelCount: 1,
        autoGainControl: false,
        echoCancellation: false,
        noiseSuppression: false,
      },
      video: false,
    });
    if (recording.stopped || current !== recording) return complete(recording);

    const context = new AudioContext({ sampleRate: 16_000 });
    recording.context = context;
    await context.audioWorklet.addModule('./pcm.js');
    if (recording.stopped || current !== recording) return complete(recording);

    const worklet = new AudioWorkletNode(context, 'voice-pcm', {
      numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit',
    });
    worklet.port.onmessage = ({ data }) => {
      if (current !== recording) return;
      if (data === 'done') {
        complete(recording);
        return;
      }
      const chunk = new Float32Array(data as ArrayBuffer);
      if (recording.count + chunk.length > 16000 * maxSeconds) return;
      recording.chunks.push(chunk);
      recording.count += chunk.length;
      if (!recording.stopped) {
        const power = chunk.reduce((sum, sample) => sum + sample * sample, 0) / chunk.length;
        window.voice.meter(token, Math.min(1, Math.sqrt(power) * 8));
      }
    };
    recording.worklet = worklet;
    context.createMediaStreamSource(recording.stream).connect(worklet);
    worklet.connect(context.destination);
    await context.resume();
  } catch (error) {
    if (current !== recording) return;
    release(recording);
    const message = error instanceof Error ? error.message : String(error);
    window.voice.failed(token, 'Microphone unavailable. ' + message);
  }
}

window.voice.onCapture(({ action, token, deviceId }) => {
  if (action === 'start') {
    void start(token, deviceId);
  } else if (current?.token === token) {
    current.stopped = true;
    current.worklet?.port.postMessage('stop');
  }
});
