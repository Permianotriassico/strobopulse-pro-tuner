/* AudioWorkletProcessor that ships fixed-size chronological audio windows to the main thread. */

const RING_CAPACITY = 8192;

class TunerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.capacity = RING_CAPACITY;
    this.ringBuffer = new Float32Array(RING_CAPACITY);
    this.writeIndex = 0;
    this.totalSamples = 0;
    this.samplesSinceHop = 0;
    this.windowSize = 4096;
    this.hopSize = 512;

    this.port.onmessage = (event) => {
      const data = event && event.data;
      if (!data || data.type !== 'config') return;
      if (data.windowSize === 4096 || data.windowSize === 8192) {
        this.windowSize = data.windowSize;
      }
      if (typeof data.hopSize === 'number' && Number.isFinite(data.hopSize)) {
        this.hopSize = Math.max(128, Math.floor(data.hopSize));
      }
    };
  }

  process(inputs) {
    const input = inputs[0];
    const channel = input && input[0];
    if (!channel || channel.length === 0) {
      return true;
    }

    for (let i = 0; i < channel.length; i++) {
      const sample = channel[i];
      this.ringBuffer[this.writeIndex] = sample;
      this.writeIndex = (this.writeIndex + 1) % this.capacity;
      this.totalSamples++;
      this.samplesSinceHop++;

      if (this.samplesSinceHop >= this.hopSize) {
        this.samplesSinceHop = 0;
        if (this.totalSamples >= this.windowSize) {
          this.postWindow();
        }
      }
    }

    return true;
  }

  postWindow() {
    const size = this.windowSize;
    const buffer = new Float32Array(size);
    const start = (this.writeIndex - size + this.capacity * 2) % this.capacity;
    for (let i = 0; i < size; i++) {
      buffer[i] = this.ringBuffer[(start + i) % this.capacity];
    }
    this.port.postMessage({ buffer }, [buffer.buffer]);
  }
}

registerProcessor('tuner-processor', TunerProcessor);
