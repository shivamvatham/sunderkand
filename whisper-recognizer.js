/** Own one microphone stream and worker. Capture feedback starts before model loading. */
export class WhisperRecognizer {
  constructor({onText = () => {}, onState = () => {}, onProgress = () => {}, onInput = () => {}, onError = () => {},
    workerFactory = () => new Worker(new URL('./whisper-worker.js?v=2.0.1', import.meta.url), {type: 'module'}),
    mediaDevices = globalThis.navigator?.mediaDevices,
    AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext,
    WorkletNodeClass = globalThis.AudioWorkletNode, loadTimeoutMs = 180000,
  } = {}) {
    Object.assign(this, {onText, onState, onProgress, onInput, onError, workerFactory, mediaDevices, AudioContextClass, WorkletNodeClass, loadTimeoutMs});
    this.running = false; this.ready = false; this.receivedSamples = 0; this.lastInputUpdate = -Infinity;
  }
  state(message, phase) { this.onState(message, {phase}); }
  async start(model = 'small', device = 'wasm') {
    if (!this.mediaDevices?.getUserMedia || !this.AudioContextClass || !this.WorkletNodeClass)
      throw new Error('Whisper microphone capture needs a modern browser with AudioWorklet support on HTTPS or localhost.');
    this.running = true;
    try {
      this.context = new this.AudioContextClass();
      const resumed = this.context.resume(); resumed.catch(() => {});
      this.state('Requesting microphone access…', 'permission');
      const stream = await this.mediaDevices.getUserMedia({audio: {
        channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true,
      }});
      if (!this.running) { stream.getTracks().forEach(track => track.stop()); return; }
      this.stream = stream;
      for (const track of stream.getTracks()) track.addEventListener?.('ended', () => {
        if (this.running) this.fail(new Error('The microphone disconnected or its permission was revoked'));
      });
      await resumed;
      if (!this.running) return;
      // Keep capture separate from model readiness: downloads must not hide a muted input.
      this.state('Starting microphone capture…', 'capture');
      await this.context.audioWorklet.addModule(new URL('./pcm-worklet.js?v=2.0.1', import.meta.url));
      if (!this.running) return;
      this.source = this.context.createMediaStreamSource(stream);
      this.recorder = new this.WorkletNodeClass(this.context, 'microphone-pcm');
      this.mute = this.context.createGain(); this.mute.gain.value = 0;
      this.recorder.onprocessorerror = () => this.fail(new Error('Microphone audio processing stopped. Restart listening or select Browser speech.'));
      this.recorder.port.onmessage = ({data}) => {
        if (!this.running) return;
        this.receivedSamples += data.length;
        const now = Date.now();
        if (now - this.lastInputUpdate >= 200) {
          let sum = 0; for (const sample of data) sum += sample * sample;
          this.onInput({rms: Math.sqrt(sum / Math.max(1, data.length)), seconds: this.receivedSamples / this.context.sampleRate});
          this.lastInputUpdate = now;
        }
        if (this.ready) this.worker.postMessage({type: 'audio', samples: data, sampleRate: this.context.sampleRate}, [data.buffer]);
      };
      this.source.connect(this.recorder); this.recorder.connect(this.mute); this.mute.connect(this.context.destination);
      await this.context.resume();
      if (!this.running) return;
      this.context.onstatechange = () => {
        if (this.running && this.context?.state === 'suspended') this.state('Microphone audio is paused by the browser. Click Resume microphone.', 'paused');
      };
      this.captureTimer = setTimeout(() => {
        if (this.running && this.receivedSamples === 0) this.state('Microphone opened but no audio frames arrived. Click Resume microphone or check the system input device.', 'paused');
      }, 5000);
      this.captureTimer.unref?.();
      this.state('Loading Whisper model. First use can take several minutes. The input meter shows your microphone meanwhile.', 'loading');
      this.worker = this.workerFactory();
      await new Promise((resolve, reject) => {
        this.rejectLoad = reject;
        this.loadTimer = setTimeout(() => this.fail(new Error('Whisper did not finish loading within 3 minutes. Try CPU mode, a smaller model, or Browser speech; check that model downloads are not blocked.')), this.loadTimeoutMs);
        this.loadTimer.unref?.();
        this.worker.onmessage = ({data}) => {
          if (!this.running) return;
          if (data.type === 'ready') { clearTimeout(this.loadTimer); this.device = data.device; this.rejectLoad = null; resolve(); }
          else if (data.type === 'progress') this.onProgress(data.progress);
          else if (data.type === 'state') this.state(data.message, data.phase || 'loading');
          else if (data.type === 'processing') this.state('Whisper is transcribing recent audio. CPU processing can take longer than the recording.', 'processing');
          else if (data.type === 'silence') this.state('Whisper is ready, but input is very quiet. Speak closer to the microphone or increase playback volume.', 'quiet');
          else if (data.type === 'result') this.onText(data.text, data);
          else if (data.type === 'error') this.fail(new Error(data.message));
        };
        this.worker.onerror = event => this.fail(new Error(event.message || 'Could not load the Whisper worker. Check your connection and retry.'));
        this.worker.postMessage({type: 'load', model, device});
      });
      if (!this.running) return;
      this.ready = true;
      await this.resume();
    } catch (error) {
      const wasRunning = this.running; this.stop();
      if (wasRunning) throw error;
    }
  }
  async resume() {
    if (!this.running || !this.context) return;
    await this.context.resume();
    if (!this.running) return;
    if (this.context.state === 'suspended') { this.state('Microphone audio is still paused. Click Resume microphone.', 'paused'); return; }
    this.state(this.ready ? `Whisper model ready on ${this.device === 'webgpu' ? 'GPU' : 'CPU'}. Collecting audio; allow four seconds plus processing time for words.` : 'Microphone resumed. Model is still loading.', this.ready ? 'listening' : 'loading');
  }
  fail(error) {
    if (this.rejectLoad) { const reject = this.rejectLoad; this.rejectLoad = null; reject(error); }
    else { this.stop(); this.onError(error); }
  }
  stop() {
    this.running = false; this.ready = false;
    clearTimeout(this.captureTimer); clearTimeout(this.loadTimer);
    if (this.rejectLoad) { const reject = this.rejectLoad; this.rejectLoad = null; reject(new Error('Whisper loading cancelled')); }
    this.worker?.terminate(); this.worker = null;
    this.recorder?.disconnect(); this.source?.disconnect(); this.mute?.disconnect();
    this.stream?.getTracks().forEach(track => track.stop()); this.stream = null;
    const context = this.context; this.context = null;
    if (context) { context.onstatechange = null; context.close().catch(() => {}); }
  }
}
