import {verses as originalVerses} from './text-data.js?v=2.1.0';
import {TextTracker,normalize} from './matcher.js?v=2.1.0';
const $=id=>document.getElementById(id);
const storage={get(key,fallback){try{return JSON.parse(localStorage.getItem('saathi:'+key))??fallback;}catch{return fallback;}},set(key,value){try{localStorage.setItem('saathi:'+key,JSON.stringify(value));}catch{/* Reading still works when storage is unavailable. */}}};
let verses=storage.get('custom',null)||originalVerses;
if(!Array.isArray(verses)||!verses.length||verses.some(v=>typeof v.text!=='string'||typeof v.section!=='string')) verses=originalVerses;
let tracker=new TextTracker(verses),position=Math.min(Math.max(0,Number(storage.get('position',0))||0),verses.length-1);
let fontSize=Math.max(18,Math.min(38,Number(storage.get('font',24))||24));
let recognition=null,wantsListening=false,restartTimer=null,consecutiveErrors=0,previousFinal='',listenAttemptId=0;
let activeStream=null,activeAudioTrack=null,useTrackStart=true,meterTimer=null,silentMs=0;
let audioContext=null,analyserNode=null,meterSource=null,elementSource=null,streamDestination=null,recordingObjectUrl='';
const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
const AudioCtx=window.AudioContext||window.webkitAudioContext;
const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
$('follow').checked=storage.get('follow',true);
document.body.classList.toggle('dark',storage.get('dark',false));
function getSourceMode(){return $('source-mode')?.value||'mic';}
function syncSourceUI(){
 const mode=getSourceMode();
 if($('recording-file-box'))$('recording-file-box').hidden=mode!=='file';
}
syncSourceUI();
function setMessage(message=''){$('message').textContent=message;}
function render(){
 const fragment=document.createDocumentFragment();let last='';
 for(const [index,v] of verses.entries()){
  if(v.section!==last){const title=document.createElement('div');title.className='section-label';title.textContent=v.section;fragment.append(title);last=v.section;}
  const line=document.createElement('button');line.type='button';line.className='verse';line.id='line-'+index;line.textContent=v.text;line.dataset.index=index;line.setAttribute('aria-label',`${v.text} — start reading here`);fragment.append(line);
 }
 $('verses').replaceChildren(fragment);
 $('sections').replaceChildren();const seen=new Set();
 for(const [index,v] of verses.entries())if(!seen.has(v.section)){const option=document.createElement('option');option.value=index;option.textContent=v.section;$('sections').append(option);seen.add(v.section);}
 $('line-count').textContent=`${verses.length} lines`;
 setPosition(position,true);
}
// Scroll only the reading pane so every new match stays centered without moving the page.
function scrollCurrent(){
 const line=document.getElementById('line-'+position), container=$('verses');
 if(!line || line.hidden)return;
 const top=container.scrollTop+line.getBoundingClientRect().top-container.getBoundingClientRect().top-container.clientHeight/2+line.clientHeight/2;
 container.scrollTo({top:Math.max(0,Math.min(top,container.scrollHeight-container.clientHeight)),behavior:reducedMotion.matches?'instant':'smooth'});
}
function showReader(){
 if(window.matchMedia('(max-width: 900px)').matches){
  document.querySelector('.reader').scrollIntoView({block:'start',behavior:reducedMotion.matches?'instant':'smooth'});
 }
 scrollCurrent();
}
function setPosition(index,manual=false){
 document.getElementById('line-'+position)?.classList.remove('active');document.getElementById('line-'+position)?.removeAttribute('aria-current');
 position=Math.max(0,Math.min(index,verses.length-1));if(manual)tracker.select(position);
 const line=document.getElementById('line-'+position);line?.classList.add('active');line?.setAttribute('aria-current','true');
 $('current-section').textContent=verses[position].section;
 const options=[...$('sections').options];$('sections').value=options.find(o=>o.textContent===verses[position].section)?.value||0;
 $('progress').style.width=`${(position+1)/verses.length*100}%`;
 $('progress-label').textContent=`Line ${position+1} of ${verses.length} · Place saved`;
 storage.set('position',position);
 $('mobile-current').textContent=`Line ${position+1} · Find my place`;
 if(manual){previousFinal='';$('confidence').textContent='Ready to follow from this line';}
 if($('follow').checked || manual) scrollCurrent();
}
function updateFont(){document.documentElement.style.setProperty('--reader-size',fontSize+'px');$('font-label').textContent=fontSize;storage.set('font',fontSize);if($('follow').checked)requestAnimationFrame(scrollCurrent);$('smaller').disabled=fontSize<=18;$('larger').disabled=fontSize>=38;}
function applySpeech(candidates,final,displayText){
 const list=Array.isArray(candidates)?candidates:[candidates];
 const shown=displayText??list[0]??'';
 $('transcript').textContent=shown||'Listening for your voice…';
 if(!list.some(t=>String(t||'').trim()))return;
 const result=tracker.matchCandidates(list,{final});
 if(result.accepted){
  if(result.index!==position){
   if($('follow').checked && $('search').value)clearSearch();
   setPosition(result.index);
  }
  $('confidence').textContent=result.located?'Found your starting line · Following your voice':result.relocated?'Found your place elsewhere in the text':result.score>=.88?'Strong text match · Following your voice':'Text match found · Following your voice';
 }else $('confidence').textContent=result.searching?'Searching the full पाठ · Keep reciting to confirm your place':'Waiting for a clearer phrase · Holding your place';
}
function updateListeningUI(active){
 document.body.classList.toggle('listening',active);
 if($('source-mode'))$('source-mode').disabled=active;
 if($('input-meter-wrap'))$('input-meter-wrap').hidden=!active||!activeStream;
 if(!active){
  if($('audio-input-level'))$('audio-input-level').value=0;
  if($('audio-input-status'))$('audio-input-status').textContent='Waiting for audio…';
 }
 $('live-transcript-status').textContent=active?'Listening · Waiting for words':'Microphone off';
 $('listen').textContent=active?'Stop listening':'Start listening';$('listen').setAttribute('aria-pressed',String(active));
 $('mobile-listen').textContent=active?'Stop listening':'Start listening';$('mobile-listen').setAttribute('aria-pressed',String(active));
 $('status-title').textContent=active?'Listening to your पाठ…':'Aap padhiye, hum saath hain.';
 $('status-description').textContent=active?'Begin anywhere in the पाठ. We will find your line as you recite.':'Turn on your microphone and begin anywhere. We will find and highlight your line.';
}
function stopMeter(){
 if(meterTimer && typeof clearInterval==='function')clearInterval(meterTimer);
 meterTimer=null;silentMs=0;
 try{meterSource?.disconnect();}catch{}
 meterSource=null;
}
function releaseAudio(){
 stopMeter();
 if(activeStream && activeStream!==streamDestination?.stream){
  for(const track of activeStream.getTracks()){track.onended=null;track.stop();}
 }
 if(activeAudioTrack)activeAudioTrack.onended=null;
 activeStream=null;activeAudioTrack=null;
 const audioEl=$('recording-audio');
 if(audioEl && typeof audioEl.pause==='function' && !audioEl.paused)audioEl.pause();
}
function startMeter(stream){
 stopMeter();
 if(!AudioCtx || !stream)return;
 try{
  if(!audioContext || audioContext.state==='closed')audioContext=new AudioCtx();
  audioContext.resume().catch(()=>{});
  if(!analyserNode){analyserNode=audioContext.createAnalyser();analyserNode.fftSize=1024;}
  if(stream!==streamDestination?.stream){
   meterSource=audioContext.createMediaStreamSource(stream);
   meterSource.connect(analyserNode);
  }
  const samples=new Uint8Array(analyserNode.fftSize);
  if($('input-meter-wrap'))$('input-meter-wrap').hidden=false;
  if(typeof setInterval==='function')meterTimer=setInterval(()=>{
   if(!wantsListening || !analyserNode)return;
   analyserNode.getByteTimeDomainData(samples);
   let sum=0;for(let i=0;i<samples.length;i++){const v=(samples[i]-128)/128;sum+=v*v;}
   const level=Math.min(100,Math.round(Math.sqrt(sum/samples.length)*420));
   if($('audio-input-level'))$('audio-input-level').value=level;
   if(level>=3){silentMs=0;if($('audio-input-status'))$('audio-input-status').textContent='Audio detected';}
   else{
    silentMs+=120;
    if($('audio-input-status'))$('audio-input-status').textContent=silentMs>=2500?(getSourceMode()==='mic'?'Quiet input · Speak closer or raise volume':'Waiting for audio…'):'Listening for audio…';
   }
  },120);
 }catch{}
}
async function acquireAudioSource(){
 const mode=getSourceMode();
 if(mode==='mic'){
  if(!globalThis.navigator?.mediaDevices?.getUserMedia)return null;
  try{
   return await globalThis.navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:true}});
  }catch(err){
   if(err?.name==='NotAllowedError'||err?.name==='PermissionDeniedError')throw new Error('Microphone access was denied. Allow it in your browser’s site settings, then try again.');
   if(err?.name==='NotFoundError'||err?.name==='DevicesNotFoundError')throw new Error('No microphone is available. Connect a microphone and try again.');
   return null;
  }
 }
 if(mode==='tab'){
  if(!globalThis.navigator?.mediaDevices?.getDisplayMedia)throw new Error('Tab audio sharing is unavailable in this browser. Switch to Microphone mode and play the recording on speakers.');
  const stream=await globalThis.navigator.mediaDevices.getDisplayMedia({video:true,audio:true});
  const track=stream.getAudioTracks()[0];
  if(!track){for(const t of stream.getTracks())t.stop();throw new Error('No tab audio was shared. Choose a browser tab and enable "Share tab audio".');}
  return stream;
 }
 const audioEl=$('recording-audio');
 if(!audioEl?.src)throw new Error('Choose an audio or video recording file first.');
 if(!AudioCtx)throw new Error('Audio playback routing is unavailable in this browser.');
 if(!audioContext || audioContext.state==='closed'){audioContext=new AudioCtx();elementSource=null;streamDestination=null;analyserNode=null;}
 if(audioContext.state==='suspended')await audioContext.resume();
 if(!analyserNode){analyserNode=audioContext.createAnalyser();analyserNode.fftSize=1024;}
 if(!streamDestination)streamDestination=audioContext.createMediaStreamDestination();
 if(!elementSource){
  elementSource=audioContext.createMediaElementSource(audioEl);
  elementSource.connect(analyserNode);
  elementSource.connect(audioContext.destination);
  elementSource.connect(streamDestination);
 }
 if(audioEl.paused)await audioEl.play();
 return streamDestination.stream;
}
function stopListening(){listenAttemptId++;wantsListening=false;clearTimeout(restartTimer);const active=recognition;recognition=null;active?.abort();previousFinal='';releaseAudio();updateListeningUI(false);}
function scheduleRestart(elapsed=0){
 clearTimeout(restartTimer);
 if(!wantsListening)return;
 if(consecutiveErrors>=10){stopListening();setMessage('Speech recognition keeps disconnecting. Check your connection, then press Start listening to retry.');return;}
 const delay=consecutiveErrors>0?Math.min(5000,400*2**(consecutiveErrors-1)):(elapsed<350?300:120);
 restartTimer=setTimeout(startSession,delay);
}
function startSession(){
 if(!wantsListening)return;
 const session=new Recognition();recognition=session;
 const mode=getSourceMode();
 session.lang='hi-IN';session.continuous=true;session.interimResults=true;session.maxAlternatives=3;
 let gotResult=false,lastFinalIndex=-1,usedTrackStart=false;
 session.onstart=()=>{if(session!==recognition||!wantsListening)return;setMessage(mode==='tab'?'Listening to shared tab audio…':mode==='file'?'Listening to recording…':'Microphone is on. Waiting for a recognizable phrase.');updateListeningUI(true);};
 session.onspeechstart=()=>{if(session!==recognition||!wantsListening)return;if(!$('live-transcript').value.trim())$('live-transcript-status').textContent='Hearing speech…';};
 session.onnomatch=()=>{if(session!==recognition||!wantsListening)return;$('confidence').textContent='Speech heard · Recite a few more words to match';};
 session.onresult=event=>{
  if(session!==recognition||!wantsListening)return;
  gotResult=true;consecutiveErrors=0;setMessage('');
  let latestText='',latestIsFinal=false;
  for(let i=event.resultIndex;i<event.results.length;i++){
   const result=event.results[i],alts=[];
   for(let a=0;a<result.length;a++){const t=result[a]?.transcript?.trim();if(t && !alts.includes(t))alts.push(t);}
   const primary=result[0]?.transcript||'';
   latestText=primary;latestIsFinal=Boolean(result.isFinal);
   const candidates=[];
   for(const alt of alts){
    candidates.push(alt);
    if(previousFinal)candidates.push(previousFinal+' '+alt);
   }
   if(candidates.length)applySpeech(candidates,latestIsFinal,primary);
   if(result.isFinal && i>lastFinalIndex){
    lastFinalIndex=i;
    const words=(alts[0]||'').split(/\s+/).filter(Boolean);
    if(words.length)previousFinal=(previousFinal?previousFinal.split(/\s+/).concat(words):words).slice(-14).join(' ');
   }
  }
  const live=$('live-transcript');
  live.value=latestText;live.scrollTop=live.scrollHeight;
  $('live-transcript-status').textContent=latestText.trim()?(latestIsFinal?'Recognized phrase':'Recognizing…'):'Listening · No words returned';
 };
 session.onerror=event=>{
  if(session!==recognition||!wantsListening)return;
  const fatal={ 'not-allowed':'Microphone access was denied. Allow it in your browser’s site settings, then try again.', 'service-not-allowed':'Speech recognition is disabled in this browser. Try a supported version of Chrome.', 'audio-capture':'No microphone is available. Connect a microphone and try again.', 'language-not-supported':'Hindi recognition is unavailable in this browser. Try Chrome with an internet connection.'};
  if(event.error==='audio-capture' && usedTrackStart && (mode==='mic' || mode==='file')){useTrackStart=false;return;}
  if(fatal[event.error]){stopListening();setMessage(fatal[event.error]);return;}
  if(event.error==='network'){consecutiveErrors++;setMessage('The browser speech service is unavailable. Check your internet connection. Reconnecting…');}
  else if(event.error==='no-speech'){$('confidence').textContent='Listening for speech · Your place is unchanged';}
  else if(event.error!=='aborted'){consecutiveErrors++;setMessage(`Speech recognition interrupted (${event.error}). Reconnecting…`);}
 };
 const startedAt=Date.now();
 session.onend=()=>{
  if(session!==recognition)return;
  const elapsed=Date.now()-startedAt;
  if(elapsed>=3000 || gotResult)consecutiveErrors=0;
  else if(elapsed<350)consecutiveErrors++;
  scheduleRestart(elapsed);
 };
 const track=activeAudioTrack?.readyState==='live'?activeAudioTrack:null;
 if(track && (mode==='tab' || useTrackStart)){
  try{usedTrackStart=true;session.start(track);return;}
  catch{
   usedTrackStart=false;
   if(mode==='tab'){stopListening();setMessage('Direct tab audio recognition is unavailable in this browser. Switch to Microphone mode and play the recording on speakers.');return;}
   if(mode==='mic')useTrackStart=false;
   else setMessage('Playing recording through speakers for microphone recognition.');
  }
 }
 try{session.start();}catch{consecutiveErrors++;scheduleRestart(0);}
}
$('source-mode')?.addEventListener('change',syncSourceUI);
$('recording-file')?.addEventListener('change',event=>{
 const file=event.target.files?.[0];if(!file)return;
 if(recordingObjectUrl)URL.revokeObjectURL(recordingObjectUrl);
 recordingObjectUrl=URL.createObjectURL(file);
 const audioEl=$('recording-audio');
 audioEl.src=recordingObjectUrl;audioEl.hidden=false;
 setMessage('Recording ready. Press Start listening to play and follow along.');
});
$('recording-audio')?.addEventListener('ended',()=>{
 if(wantsListening && getSourceMode()==='file'){stopListening();setMessage('Recording finished. Your reading position is saved.');}
});
$('recording-audio')?.addEventListener('seeked',()=>{
 if(wantsListening){previousFinal='';tracker.startTracking();}
});
$('listen').addEventListener('click',async()=>{
 if(wantsListening){stopListening();setMessage('Listening stopped. Your reading position is saved.');return;}
 if(!Recognition){setMessage('This browser does not support speech recognition. Try Chrome. You can still read and test line matching.');return;}
 if(!window.isSecureContext){setMessage('Microphone access needs HTTPS or localhost. Open this site at http://localhost:5173.');return;}
 const mode=getSourceMode(),attemptId=++listenAttemptId;
 wantsListening=true;consecutiveErrors=0;previousFinal='';$('live-transcript').value='';tracker.startTracking();$('transcript').textContent='Begin reciting from any line…';$('confidence').textContent='Finding your starting line across the full पाठ';setMessage(mode==='tab'?'Choose the browser tab playing your recording…':mode==='file'?'Starting recording playback…':'Requesting microphone access…');updateListeningUI(true);
 if(mode==='mic' && !globalThis.navigator?.mediaDevices?.getUserMedia){startSession();showReader();return;}
 try{
  const stream=await acquireAudioSource();
  if(!wantsListening || attemptId!==listenAttemptId){if(stream && stream!==streamDestination?.stream)for(const t of stream.getTracks())t.stop();return;}
  activeStream=stream;
  activeAudioTrack=stream?.getAudioTracks()[0]||null;
  if(activeAudioTrack)activeAudioTrack.onended=()=>{if(wantsListening){stopListening();setMessage(mode==='tab'?'Tab audio sharing ended.':'Audio input disconnected.');}};
  if(stream)startMeter(stream);
  updateListeningUI(true);
  startSession();showReader();
 }catch(err){
  if(attemptId!==listenAttemptId)return;
  stopListening();
  setMessage(err?.message||'Could not access audio input.');
 }
});
$('verses').addEventListener('click',event=>{const line=event.target.closest('[data-index]');if(line){const index=Number(line.dataset.index);clearSearch();setPosition(index,true);}});
$('sections').addEventListener('change',event=>{clearSearch();setPosition(Number(event.target.value),true);});
$('follow').addEventListener('change',()=>{storage.set('follow',$('follow').checked);if($('follow').checked)scrollCurrent();});
$('smaller').addEventListener('click',()=>{fontSize=Math.max(18,fontSize-2);updateFont();});
$('larger').addEventListener('click',()=>{fontSize=Math.min(38,fontSize+2);updateFont();});
$('theme').addEventListener('click',()=>{document.body.classList.toggle('dark');storage.set('dark',document.body.classList.contains('dark'));});
$('reset').addEventListener('click',()=>{clearSearch();setPosition(0,true);});
$('current').addEventListener('click',()=>{clearSearch();scrollCurrent();});
$('mobile-listen').addEventListener('click',()=>$('listen').click());
$('mobile-current').addEventListener('click',()=>{clearSearch();showReader();});
let resizeTimer;window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if($('follow').checked)scrollCurrent();},150);});
document.fonts?.ready.then(()=>{if($('follow').checked)scrollCurrent();});
function clearSearch(){$('search').value='';filterSearch();}
function filterSearch(){
 const q=normalize($('search').value);let count=0;
 for(const line of $('verses').querySelectorAll('.verse')){const visible=!q||normalize(line.textContent).includes(q);line.hidden=!visible;if(visible)count++;}
 for(const label of $('verses').querySelectorAll('.section-label'))label.hidden=Boolean(q);
 $('search-status').textContent=q?(count?`${count} matching lines · Tap a result to read from there`:'No matching lines. Try a shorter Hindi phrase.'):'';
}
$('search').addEventListener('input',filterSearch);
$('test').addEventListener('click',()=>{if(!$('test-speech').value.trim()){setMessage('Enter a Hindi phrase to test the line matcher.');return;}clearSearch();applySpeech($('test-speech').value,true);setMessage('Matcher test only. The microphone was not used.');});
$('custom-file').addEventListener('change',async event=>{
 const file=event.target.files[0];if(!file)return;
 if(file.size>200000){setMessage('Choose a text file smaller than 200 KB.');return;}
 try{
  const text=await file.text();const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  if(!lines.length||!/[\u0900-\u097f]/.test(text)){setMessage('Please choose a UTF-8 Hindi text file with one phrase per line.');return;}
  stopListening();verses=lines.map((text,id)=>({id,text,section:'आपका पाठ'}));tracker=new TextTracker(verses);position=0;storage.set('custom',verses);clearSearch();render();setMessage('Your text is ready. Tap a line, then start listening.');
 }catch{setMessage('Could not read this file. Please try a UTF-8 .txt file.');}
 event.target.value='';
});
$('restore').addEventListener('click',()=>{stopListening();verses=originalVerses;tracker=new TextTracker(verses);position=0;storage.set('custom',null);clearSearch();render();setMessage('Complete traditional text restored.');});
window.addEventListener('pagehide',stopListening);
if(!Recognition)setMessage('Speech recognition is unavailable in this browser. Try Chrome. Reading and typed matching still work.');
updateFont();render();

// Keep mobile navigation below the floating transcript, including after font loading.
if(typeof ResizeObserver !== 'undefined') {
 const transcriptPanel=document.querySelector('.live-transcript');
 const transcriptObserver=new ResizeObserver(()=>{
  document.documentElement.style.setProperty('--transcript-offset',`${Math.ceil(transcriptPanel.getBoundingClientRect().height)+24}px`);
 });
 transcriptObserver.observe(transcriptPanel);
}
