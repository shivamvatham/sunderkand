/** Own exactly one microphone stream and worker; stop also cancels model downloads. */
export class WhisperRecognizer {
  constructor({onText = () => {}, onState = () => {}, onProgress = () => {}, onError = () => {},
    workerFactory = () => new Worker(new URL('./whisper-worker.js?v=2.0.0', import.meta.url), {type: 'module'}),
    mediaDevices = globalThis.navigator?.mediaDevices,
    AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext,
    WorkletNodeClass = globalThis.AudioWorkletNode,
  } = {}) {
    Object.assign(this, {onText, onState, onProgress, onError, workerFactory, mediaDevices, AudioContextClass, WorkletNodeClass});
    this.running = false;
  }
  async start(model = 'small') {
    if (!this.mediaDevices?.getUserMedia || !this.AudioContextClass || !this.WorkletNodeClass)
      throw new Error('Whisper microphone capture needs a modern browser with AudioWorklet support on HTTPS or localhost.');
    this.running = true;
    try {
      // Open/resume within the user's click gesture, before any model awaits.
      this.context = new this.AudioContextClass();
      const resumed = this.context.resume();
      resumed.catch(() => {});
      this.onState('Requesting microphone access…');
      const stream = await this.mediaDevices.getUserMedia({audio: {
        channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true,
      }});
      if (!this.running) { stream.getTracks().forEach(track => track.stop()); return; }
      this.stream = stream;
      for(const track of stream.getTracks())track.addEventListener?.('ended',()=>{if(this.running)this.fail(new Error('The microphone disconnected or its permission was revoked'));});
      await resumed;
      if (!this.running) return;
      this.onState('Loading Whisper. First use downloads model files; this can take a few minutes.');
      this.worker = this.workerFactory();
      await new Promise((resolve, reject) => {
        this.rejectLoad = reject;
        this.worker.onmessage = ({data}) => {
          if (!this.running) return;
          if (data.type === 'ready') { this.device = data.device; this.rejectLoad = null; resolve(); }
          else if (data.type === 'progress') this.onProgress(data.progress);
          else if (data.type === 'state') this.onState(data.message);
          else if (data.type === 'processing') this.onState('Whisper is recognizing recent audio…');
          else if (data.type === 'silence') this.onState('Very little audio detected. Check your microphone and playback volume.');
          else if (data.type === 'result') this.onText(data.text, data);
          else if (data.type === 'error') this.fail(new Error(data.message));
        };
        this.worker.onerror = event => this.fail(new Error(event.message || 'Could not load the Whisper worker. Check your connection and retry.'));
        this.worker.postMessage({type: 'load', model});
      });
      if (!this.running) return;
      await this.context.audioWorklet.addModule(new URL('./pcm-worklet.js?v=2.0.0', import.meta.url));
      if (!this.running) return;
      this.source = this.context.createMediaStreamSource(stream);
      this.recorder = new this.WorkletNodeClass(this.context, 'microphone-pcm');
      this.mute = this.context.createGain(); this.mute.gain.value = 0;
      this.recorder.port.onmessage = ({data}) => {
        if (this.running) this.worker.postMessage({type: 'audio', samples: data, sampleRate: this.context.sampleRate}, [data.buffer]);
      };
      this.source.connect(this.recorder); this.recorder.connect(this.mute); this.mute.connect(this.context.destination);
      this.onState(`Whisper is listening on ${this.device === 'webgpu' ? 'GPU' : 'CPU'}. Begin anywhere; the first result needs a few seconds of audio.`);
    } catch (error) {
      const wasRunning = this.running;
      this.stop();
      if (wasRunning) throw error;
    }
  }
  fail(error) {
    if (this.rejectLoad) { const reject = this.rejectLoad; this.rejectLoad = null; reject(error); }
    else { this.stop(); this.onError(error); }
  }
  stop() {
    this.running = false;
    if (this.rejectLoad) { const reject = this.rejectLoad; this.rejectLoad = null; reject(new Error('Whisper loading cancelled')); }
    this.worker?.terminate(); this.worker = null;
    this.recorder?.disconnect(); this.source?.disconnect(); this.mute?.disconnect();
    this.stream?.getTracks().forEach(track => track.stop()); this.stream = null;
    const context = this.context; this.context = null;
    if (context) context.close().catch(() => {});
  }
}
