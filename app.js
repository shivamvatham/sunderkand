import {WhisperRecognizer} from './whisper-recognizer.js?v=2.0.1';
import {verses as originalVerses} from './text-data.js?v=2.0.1';
import {TextTracker,normalize} from './matcher.js?v=2.0.1';
const $=id=>document.getElementById(id);
const storage={get(key,fallback){try{return JSON.parse(localStorage.getItem('saathi:'+key))??fallback;}catch{return fallback;}},set(key,value){try{localStorage.setItem('saathi:'+key,JSON.stringify(value));}catch{/* Reading still works when storage is unavailable. */}}};
let verses=storage.get('custom',null)||originalVerses;
if(!Array.isArray(verses)||!verses.length||verses.some(v=>typeof v.text!=='string'||typeof v.section!=='string')) verses=originalVerses;
let tracker=new TextTracker(verses),position=Math.min(Math.max(0,Number(storage.get('position',0))||0),verses.length-1);
let fontSize=Math.max(18,Math.min(38,Number(storage.get('font',24))||24));
let whisper=null;
let recognition=null,wantsListening=false,restartTimer=null,retryCount=0,previousFinal='';
const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
$('follow').checked=storage.get('follow',true);
$('engine').value=storage.get('engine','whisper');
if(!['whisper','browser'].includes($('engine').value))$('engine').value='whisper';
$('whisper-device').value=storage.get('device','wasm');
if(!['wasm','webgpu'].includes($('whisper-device').value))$('whisper-device').value='wasm';
$('whisper-model').value=storage.get('model','small');
if(!['tiny','base','small'].includes($('whisper-model').value))$('whisper-model').value='small';
document.body.classList.toggle('dark',storage.get('dark',false));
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
function applySpeech(text,final){
 $('transcript').textContent=text||'Listening for your voice…';
 if(!text.trim())return;
 const result=tracker.match(text,{final});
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
 $('engine').disabled=active;$('whisper-model').disabled=active;$('whisper-device').disabled=active;
 $('whisper-input').hidden=!active||$('engine').value!=='whisper';
 if(!active){$('resume-mic').hidden=true;$('audio-input-level').value=0;$('audio-input-status').textContent='Microphone off';}
 if(!active)$('model-download').hidden=true;
 $('live-transcript-status').textContent=active?'Listening · Waiting for words':'Microphone off';
 $('listen').textContent=active?'Stop listening':'Start listening';$('listen').setAttribute('aria-pressed',String(active));
 $('mobile-listen').textContent=active?'Stop listening':'Start listening';$('mobile-listen').setAttribute('aria-pressed',String(active));
 $('status-title').textContent=active?'Listening to your पाठ…':'Aap padhiye, hum saath hain.';
 $('status-description').textContent=active?'Begin anywhere in the पाठ. We will find your line as you recite.':'Turn on your microphone and begin anywhere. We will find and highlight your line.';
}
function stopListening(){wantsListening=false;whisper?.stop();whisper=null;clearTimeout(restartTimer);recognition?.abort();recognition=null;previousFinal='';updateListeningUI(false);}
function scheduleRestart(){
 clearTimeout(restartTimer);
 if(!wantsListening)return;
 if(retryCount>=5){stopListening();setMessage('Speech recognition keeps disconnecting. Check your connection, then press Start listening to retry.');return;}
 restartTimer=setTimeout(startSession,Math.min(6000,500*2**retryCount));
}
function startSession(){
 if(!wantsListening)return;
 const session=new Recognition();recognition=session;
 session.lang='hi-IN';session.continuous=true;session.interimResults=true;session.maxAlternatives=3;
 session.onstart=()=>{if(session!==recognition||!wantsListening)return;setMessage('Microphone is on. Waiting for a recognizable phrase.');updateListeningUI(true);};
 session.onresult=event=>{
  if(session!==recognition||!wantsListening)return;
  retryCount=0;setMessage('');
  // Use the newest changed result, not the entire accumulating browser transcript.
  for(let i=event.resultIndex;i<event.results.length;i++){
   const result=event.results[i],text=result[0].transcript;
   $('live-transcript').value=text;
   $('live-transcript-status').textContent=text.trim()?(result.isFinal?'Recognized phrase':'Recognizing…'):'Listening · No words returned';
   applySpeech(text,result.isFinal);
   if(!normalize(text).includes(' ') && previousFinal)applySpeech(previousFinal+' '+text,result.isFinal);
   if(result.isFinal)previousFinal=text.split(/\s+/).slice(-8).join(' ');
  }
 };
 session.onerror=event=>{
  if(session!==recognition||!wantsListening)return;
  const fatal={ 'not-allowed':'Microphone access was denied. Allow it in your browser’s site settings, then try again.', 'service-not-allowed':'Speech recognition is disabled in this browser. Try a supported version of Chrome.', 'audio-capture':'No microphone is available. Connect a microphone and try again.', 'language-not-supported':'Hindi recognition is unavailable in this browser. Try Chrome with an internet connection.'};
  if(fatal[event.error]){stopListening();setMessage(fatal[event.error]);return;}
  if(event.error==='network'){retryCount++;setMessage('The browser speech service is unavailable. Check your internet connection. Reconnecting…');}
  else if(event.error==='no-speech'){$('confidence').textContent='No speech detected · Your place is unchanged';}
  else if(event.error!=='aborted'){retryCount++;setMessage(`Speech recognition interrupted (${event.error}). Reconnecting…`);}
 };
 const startedAt=Date.now();
 session.onend=()=>{if(session!==recognition)return;if(Date.now()-startedAt<1500)retryCount++;scheduleRestart();};
 try{session.start();}catch{retryCount++;scheduleRestart();}
}
function recognitionError(error){
 stopListening();
 const messages={NotAllowedError:'Microphone access denied. Allow it in your browser’s site settings.',NotFoundError:'No microphone found. Connect a microphone and try again.',NotReadableError:'The microphone could not start. Close other apps using it and retry.'};
 setMessage(messages[error.name] || `Whisper could not run: ${error.message}. Try a smaller model, or select Browser speech as a fallback.`);
 $('live-transcript-status').textContent='Recognition stopped · See error below';
}
function updateEngine(){
 const local=$('engine').value==='whisper';
 $('whisper-model-setting').hidden=!local;
 $('privacy').textContent=local?'Whisper processes audio on this device. Model files download on first use; microphone audio is not uploaded or saved.':'Browser speech may send audio to its provider. This site does not save audio.';
 storage.set('engine',$('engine').value);
}
$('engine').addEventListener('change',updateEngine);
$('whisper-model').addEventListener('change',()=>storage.set('model',$('whisper-model').value));
$('whisper-device').addEventListener('change',()=>storage.set('device',$('whisper-device').value));
$('resume-mic').addEventListener('click',()=>{whisper?.resume().catch(error=>recognitionError(error));});
$('listen').addEventListener('click',()=>{
 if(wantsListening){stopListening();setMessage('Listening stopped. Your reading position is saved.');return;}
 const local=$('engine').value==='whisper';
 if(!local&&!Recognition){setMessage('This browser does not support browser speech recognition. Select Whisper instead.');return;}
 if(!window.isSecureContext){setMessage('Microphone access needs HTTPS or localhost. Open this site at http://localhost:5173.');return;}
 wantsListening=true;retryCount=0;previousFinal='';$('live-transcript').value='';tracker.startTracking();$('transcript').textContent='Begin reciting from any line…';$('confidence').textContent='Finding your starting line across the full पाठ';setMessage('Requesting microphone access…');updateListeningUI(true);
 if(local){
  const current=new WhisperRecognizer({
   onState:(message,{phase='loading'}={})=>{
    if(whisper!==current||!wantsListening)return;
    setMessage(message);
    const labels={permission:'Allow microphone',capture:'Starting microphone',loading:'Loading Whisper model…',listening:'Whisper ready · Listening',processing:'Whisper · Transcribing…',quiet:'Whisper ready · Input too quiet',paused:'Microphone paused'};
    $('live-transcript-status').textContent=labels[phase]||'Whisper · Waiting';
    $('status-title').textContent=['permission','capture','loading'].includes(phase)?'Starting Whisper…':'Listening to your पाठ…';
    $('resume-mic').hidden=phase!=='paused';
    if(['listening','quiet','processing'].includes(phase))$('model-download').hidden=true;
   },
   onInput:({rms,seconds})=>{
    if(whisper!==current||!wantsListening)return;
    $('audio-input-level').value=Math.min(100,Math.round(rms*600));
    $('audio-input-status').textContent=(rms>=0.002?'Sound detected':'Input is quiet')+` · ${Math.floor(seconds)}s captured`;
   },
   onProgress:progress=>{if(whisper!==current||!wantsListening)return;$('model-download').hidden=false;$('model-progress').value=progress;$('model-progress-label').textContent=`Downloading model · ${Math.round(progress)}% of current file`;$('live-transcript-status').textContent=`Downloading model · ${Math.round(progress)}%`;},
   onText:(text,info)=>{
    if(whisper!==current||!wantsListening)return;
    $('live-transcript').value=text;$('live-transcript-status').textContent=text.trim()?'Whisper · Recognized phrase':'Whisper · No words recognized';
    applySpeech(text,true);
    if(text.trim()&&!/[\u0900-\u097f]/.test(text)){
     setMessage('Whisper returned words outside Devanagari script. Try the Small model or a clearer recording. The raw recognized text is shown above.');
     return;
    }
    const slow=info.milliseconds>info.duration*1000;
    setMessage(slow?'This model is slower than the incoming audio. Stop and choose Base or Tiny for faster updates.':'Whisper is listening. Highlights update after each audio segment.');
   },
   onError:error=>{if(whisper===current)recognitionError(error);},
  });
  whisper=current;
  current.start($('whisper-model').value,$('whisper-device').value).catch(error=>{if(whisper===current)recognitionError(error);});
 }else startSession();
 showReader();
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
updateEngine();
updateFont();render();

// Keep mobile navigation below the floating transcript, including after font loading.
if(typeof ResizeObserver !== 'undefined') {
 const transcriptPanel=document.querySelector('.live-transcript');
 const transcriptObserver=new ResizeObserver(()=>{
  document.documentElement.style.setProperty('--transcript-offset',`${Math.ceil(transcriptPanel.getBoundingClientRect().height)+24}px`);
 });
 transcriptObserver.observe(transcriptPanel);
}
