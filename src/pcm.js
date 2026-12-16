class VoicePCM extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(768);
    this.count = 0;
    this.stopped = false;
    this.port.onmessage = ({ data }) => {
      if (data !== 'stop') return;
      this.stopped = true;
      this.flush();
      this.port.postMessage('done');
    };
  }

  flush() {
    if (!this.count) return;
    const chunk = this.buffer.slice(0, this.count);
    this.port.postMessage(chunk.buffer, [chunk.buffer]);
    this.count = 0;
  }

  process(inputs) {
    if (this.stopped) return false;
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const sample of channel) {
      this.buffer[this.count++] = sample;
      if (this.count === this.buffer.length) this.flush();
    }
    return true;
  }
}
registerProcessor('voice-pcm', VoicePCM);
