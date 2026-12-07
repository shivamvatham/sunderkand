import {AudioWindow, resamplePCM, rms} from './audio-utils.js?v=2.0.0';
const MODELS = new Set(['tiny', 'base', 'small']);
const audio = new AudioWindow();
let hindiPrefix = null;
let transcriber = null, busy = false, loading = false, lastProcessed = 0, device = 'wasm';
const send = (type, data = {}) => self.postMessage({type, ...data});
async function load(model) {
  if (loading || transcriber) return;
  loading = true;
  try {
    if (!MODELS.has(model)) throw new Error('Unsupported Whisper model');
    const {pipeline, env} = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js');
    env.allowLocalModels = false;
    env.backends.onnx.wasm.numThreads = 1;
    const progress_callback = event => {
      if (event.status === 'progress') send('progress', {progress: event.progress || 0});
    };
    const modelId = `onnx-community/whisper-${model}`;
    let adapter = null;
    try { adapter = await self.navigator.gpu?.requestAdapter(); } catch { /* CPU fallback below. */ }
    if (adapter) {
      try {
        device = 'webgpu';
        transcriber = await pipeline('automatic-speech-recognition', modelId, {
          device, dtype: {encoder_model: 'fp32', decoder_model_merged: 'q4'}, progress_callback,
        });
      } catch {
        send('state', {message: 'GPU model could not start. Loading the CPU version…'});
      }
    }
    if (!transcriber) {
      device = 'wasm';
      send('state', {message: 'Loading Whisper for CPU. A smaller model may be faster on this device.'});
      transcriber = await pipeline('automatic-speech-recognition', modelId, {device, dtype: 'q8', progress_callback});
    }
    const config = transcriber.model.generation_config;
    hindiPrefix = [
      config.decoder_start_token_id ?? transcriber.model.config.decoder_start_token_id,
      config.lang_to_id?.['<|hi|>'], config.task_to_id?.transcribe, config.no_timestamps_token_id,
    ];
    if (!hindiPrefix.every(Number.isInteger)) throw new Error('This model does not expose the Hindi transcription tokens');
    send('ready', {device});
  } catch (error) { send('error', {message: error.message || String(error)}); }
  finally { loading = false; }
}
async function processAudio() {
  if (!transcriber || busy || audio.samples.length < 16000 * 4 || audio.total - lastProcessed < 16000 * 3) return;
  const input = audio.snapshot(), end = audio.total;
  if (rms(input) < 0.002) {
    lastProcessed = end; audio.discardBefore(end - 16000 * 2);
    send('silence'); return;
  }
  busy = true;
  const started = performance.now();
  send('processing');
  try {
    const result = await transcriber(input, {
      language: 'hi', task: 'transcribe', return_timestamps: false, forced_decoder_ids: null,
      decoder_input_ids: hindiPrefix,
      max_new_tokens: 160, do_sample: false,
    });
    send('result', {text: result.text || '', milliseconds: Math.round(performance.now() - started), duration: input.length / 16000});
    lastProcessed = end;
    // Keep overlap and audio that arrived during inference, bounded to 12 seconds.
    audio.discardBefore(end - 16000 * 2);
  } catch (error) { send('error', {message: error.message || String(error)}); }
  finally { busy = false; }
}
self.onmessage = event => {
  if (event.data.type === 'load') load(event.data.model);
  else if (event.data.type === 'audio') {
    audio.push(resamplePCM(event.data.samples, event.data.sampleRate));
    processAudio();
  }
};
