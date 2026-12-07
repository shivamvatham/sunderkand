import test from 'node:test';
import assert from 'node:assert/strict';
import {AudioWindow,resamplePCM,rms} from './audio-utils.js';
import {WhisperRecognizer} from './whisper-recognizer.js';

test('48 kHz mono audio becomes 16 kHz PCM with correct duration and amplitude',()=>{
 const result=resamplePCM(new Float32Array(48000).fill(0.25),48000);
 assert.equal(result.length,16000);assert.equal(rms(result),0.25);
});
test('audio window caps backlog and preserves overlap plus newer audio',()=>{
 const window=new AudioWindow(10);window.push(Float32Array.from([0,1,2,3,4,5]));
 const copied=window.snapshot();window.push(Float32Array.from([6,7,8,9,10,11]));
 assert.deepEqual([...window.samples],[2,3,4,5,6,7,8,9,10,11]);
 assert.deepEqual([...copied],[0,1,2,3,4,5]);
 window.discardBefore(8);assert.deepEqual([...window.samples],[8,9,10,11]);
});
function harness({ready=true,getUserMedia}={}) {
 const track={stops:0,stop(){this.stops++;}},stream={getTracks:()=>[track]};
 const workers=[],contexts=[],nodes=[];
 class Context {
  constructor(){this.sampleRate=48000;this.destination={};this.audioWorklet={addModule:async()=>{}};contexts.push(this);}
  resume(){return Promise.resolve();}close(){this.closed=true;return Promise.resolve();}
  createMediaStreamSource(){return {connect(){},disconnect(){}};}
  createGain(){return {gain:{},connect(){},disconnect(){}};}
 }
 class Node {constructor(){this.port={};nodes.push(this);}connect(){}disconnect(){this.disconnected=true;}}
 const workerFactory=()=>{const worker={messages:[],postMessage(data){this.messages.push(data);if(data.type==='load'&&ready)queueMicrotask(()=>this.onmessage({data:{type:'ready',device:'wasm'}}));},terminate(){this.terminated=true;}};workers.push(worker);return worker;};
 const errors=[],texts=[];
 const recognizer=new WhisperRecognizer({workerFactory,mediaDevices:{getUserMedia:getUserMedia|| (async()=>stream)},AudioContextClass:Context,WorkletNodeClass:Node,onError:error=>errors.push(error),onText:text=>texts.push(text)});
 return {recognizer,track,stream,workers,contexts,nodes,errors,texts};
}
test('Whisper capture forwards actual sample rate and releases all resources on stop',async()=>{
 const h=harness();await h.recognizer.start('base');
 assert.equal(h.workers[0].messages[0].model,'base');
 h.nodes[0].port.onmessage({data:new Float32Array(2048)});
 assert.equal(h.workers[0].messages[1].sampleRate,48000);
 h.recognizer.stop();assert.equal(h.track.stops,1);assert.equal(h.workers[0].terminated,true);assert.equal(h.contexts[0].closed,true);
 h.workers[0].onmessage({data:{type:'result',text:'late result'}});assert.deepEqual(h.texts,[]);
});
test('stopping while microphone permission is pending releases a late-granted stream',async()=>{
 let grant;const h=harness({getUserMedia:()=>new Promise(resolve=>{grant=resolve;})});
 const starting=h.recognizer.start();h.recognizer.stop();grant(h.stream);await starting;
 assert.equal(h.track.stops,1);assert.equal(h.workers.length,0);
});
test('model-download errors release the microphone and propagate to the caller',async()=>{
 const h=harness({ready:false});const starting=h.recognizer.start();
 await new Promise(resolve=>setImmediate(resolve));
 h.workers[0].onmessage({data:{type:'error',message:'Download failed'}});
 await assert.rejects(starting,/Download failed/);assert.equal(h.track.stops,1);assert.equal(h.workers[0].terminated,true);
});
test('stopping during model loading cancels cleanly without a spurious error',async()=>{
 const h=harness({ready:false});const starting=h.recognizer.start();
 await new Promise(resolve=>setImmediate(resolve));h.recognizer.stop();await starting;
 assert.equal(h.track.stops,1);assert.deepEqual(h.errors,[]);
});
