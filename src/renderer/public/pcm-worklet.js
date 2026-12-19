// Mitterflow capture worklet: converts the (already 16 kHz) input to Int16 PCM in 100 ms blocks
// and reports a real RMS level for each block. Runs on the audio rendering thread.
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Int16Array(1600);
    this.fill = 0;
    this.sumSquares = 0;
    this.active = true;
    this.port.onmessage = (event) => {
      if (event.data === 'flush') {
        this.flush();
        this.port.postMessage({ type: 'flushed' });
      } else if (event.data === 'stop') {
        this.active = false;
      }
    };
  }

  flush() {
    if (this.fill === 0) return;
    const out = this.block.slice(0, this.fill);
    const rms = Math.sqrt(this.sumSquares / this.fill);
    this.port.postMessage({ type: 'pcm', pcm: out.buffer, rms }, [out.buffer]);
    this.fill = 0;
    this.sumSquares = 0;
  }

  process(inputs) {
    if (!this.active) return false;
    const channel = inputs[0] && inputs[0][0];
    if (channel) {
      for (let i = 0; i < channel.length; i++) {
        const s = Math.max(-1, Math.min(1, channel[i]));
        this.block[this.fill++] = s < 0 ? s * 32768 : s * 32767;
        this.sumSquares += s * s;
        if (this.fill === this.block.length) this.flush();
      }
    }
    return true;
  }
}
registerProcessor('pcm-capture', PcmCaptureProcessor);
