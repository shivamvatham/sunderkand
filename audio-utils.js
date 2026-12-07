/** Convert mono PCM to Whisper's required 16 kHz without a server. */
export function resamplePCM(input, sourceRate, targetRate = 16000) {
  if (!Number.isFinite(sourceRate) || sourceRate <= 0) throw new Error('Invalid sample rate');
  if (sourceRate === targetRate) return new Float32Array(input);
  const output = new Float32Array(Math.round(input.length * targetRate / sourceRate));
  const ratio = sourceRate / targetRate;
  for (let i = 0; i < output.length; i++) {
    const index = i * ratio, left = Math.floor(index), fraction = index - left;
    // Average source samples when downsampling, reducing high-frequency aliasing.
    if (ratio > 1) {
      const end = Math.min(input.length, Math.floor((i + 1) * ratio));
      let sum = 0;
      for (let j = left; j < end; j++) sum += input[j];
      output[i] = sum / Math.max(1, end - left);
    } else output[i] = (input[left] || 0) * (1 - fraction) + (input[Math.min(left + 1, input.length - 1)] || 0) * fraction;
  }
  return output;
}
export function rms(samples) {
  if (!samples.length) return 0;
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length);
}
/** Retain recent audio rather than build an unbounded backlog on a slow device. */
export class AudioWindow {
  constructor(capacity = 16000 * 12) { this.capacity = capacity; this.samples = new Float32Array(); this.total = 0; }
  push(samples) {
    this.total += samples.length;
    const length = Math.min(this.capacity, this.samples.length + samples.length);
    const next = new Float32Array(length);
    const incoming = samples.subarray(Math.max(0, samples.length - length));
    const retained = length - incoming.length;
    if (retained) next.set(this.samples.subarray(this.samples.length - retained));
    next.set(incoming, retained); this.samples = next;
  }
  discardBefore(absoluteSample) {
    const start = this.total - this.samples.length;
    const discard = Math.max(0, Math.min(this.samples.length, absoluteSample - start));
    this.samples = this.samples.slice(discard);
  }
  snapshot() { return this.samples.slice(); }
}
