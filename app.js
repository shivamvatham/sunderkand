import {verses as originalVerses} from './text-data.js?v=1.2.0';
import {TextTracker,normalize} from './matcher.js?v=1.2.0';
const $=id=>document.getElementById(id);
const storage={get(key,fallback){try{return JSON.parse(localStorage.getItem('saathi:'+key))??fallback;}catch{return fallback;}},set(key,value){try{localStorage.setItem('saathi:'+key,JSON.stringify(value));}catch{/* Reading still works when storage is unavailable. */}}};
let verses=storage.get('custom',null)||originalVerses;
if(!Array.isArray(verses)||!verses.length||verses.some(v=>typeof v.text!=='string'||typeof v.section!=='string')) verses=originalVerses;
let tracker=new TextTracker(verses),position=Math.min(Math.max(0,Number(storage.get('position',0))||0),verses.length-1);
let fontSize=Math.max(18,Math.min(38,Number(storage.get('font',24))||24));
let recognition=null,wantsListening=false,restartTimer=null,retryCount=0,previousFinal='';
let micCheckId=0,micStream=null,micContext=null,micFrame=null,micTimer=null,speechWaitTimer=null;
const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
$('follow').checked=storage.get('follow',true);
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
 $('listen').textContent=active?'Stop listening':'Start listening';$('listen').setAttribute('aria-pressed',String(active));
 $('mobile-listen').textContent=active?'Stop listening':'Start listening';$('mobile-listen').setAttribute('aria-pressed',String(active));
 $('status-title').textContent=active?'Listening to your पाठ…':'Aap padhiye, hum saath hain.';
 $('status-description').textContent=active?'Begin anywhere in the पाठ. We will find your line as you recite.':'Turn on your microphone and begin anywhere. We will find and highlight your line.';
}
// Local input-level diagnostics are independent of the browser's speech service.
function stopMicCheck(){
 micCheckId++;clearTimeout(micTimer);cancelAnimationFrame(micFrame);
 micStream?.getTracks().forEach(track=>track.stop());micStream=null;
 const context=micContext;micContext=null;if(context)context.close().catch(()=>{});
 $('check-mic').textContent='Check microphone · 10 seconds';$('check-mic').setAttribute('aria-pressed','false');
 $('mic-level').value=0;
}
$('check-mic').addEventListener('click',async()=>{
 if(micContext){stopMicCheck();$('mic-status').textContent='Microphone check stopped.';return;}
 if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){$('mic-status').textContent='Microphone checks require HTTPS or localhost and a supported browser.';return;}
 const AudioContextClass=window.AudioContext||window.webkitAudioContext;
 if(!AudioContextClass){$('mic-status').textContent='Audio-level checks are unavailable in this browser.';return;}
 stopListening();stopMicCheck();const id=micCheckId;
 $('check-mic').textContent='Stop microphone check';$('check-mic').setAttribute('aria-pressed','true');
 $('mic-status').textContent='Allow microphone access, then speak or play the recording nearby. Highlighting is paused during this check.';
 try{
  micContext=new AudioContextClass();const context=micContext;
  const resumed=context.resume();
  const stream=await navigator.mediaDevices.getUserMedia({audio:true});
  if(id!==micCheckId){stream.getTracks().forEach(track=>track.stop());return;}
  micStream=stream;await resumed;if(id!==micCheckId)return;
  const analyser=context.createAnalyser();analyser.fftSize=1024;
  const source=context.createMediaStreamSource(stream);source.connect(analyser);
  const data=new Uint8Array(analyser.fftSize);let peak=0;
  const device=stream.getAudioTracks()[0]?.label||'Default microphone';
  $('mic-status').textContent=`Checking ${device}. Speak or play the recording now.`;
  const measure=()=>{
   if(id!==micCheckId)return;
   analyser.getByteTimeDomainData(data);let sum=0;
   for(const sample of data)sum+=((sample-128)/128)**2;
   const rms=Math.sqrt(sum/data.length);peak=Math.max(peak,rms);
   $('mic-level').value=Math.min(100,Math.round(rms*500));
   micFrame=requestAnimationFrame(measure);
  };
  measure();
  micTimer=setTimeout(()=>{
   if(id!==micCheckId)return;
   stopMicCheck();
   $('mic-status').textContent=peak>=0.008?
    `Sound reached ${device}. If LAST HEARD stays empty after Start listening, the browser is not returning recognized words. Try speaking a Hindi sentence without music first.`:
    `Very little sound reached ${device}. Check the browser/OS input device, microphone mute, and recording volume; move the playback phone closer.`;
  },10000);
 }catch(error){
  if(id!==micCheckId)return;stopMicCheck();
  $('mic-status').textContent=error.name==='NotAllowedError'?'Microphone access denied. Allow access in the browser’s site settings.':error.name==='NotFoundError'?'No microphone found. Check the connected input device.':`Could not check the microphone (${error.name}). Check browser and system microphone settings.`;
 }
});
function stopListening(){wantsListening=false;clearTimeout(speechWaitTimer);clearTimeout(restartTimer);recognition?.abort();recognition=null;previousFinal='';updateListeningUI(false);}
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
 session.onstart=()=>{if(session!==recognition||!wantsListening)return;clearTimeout(speechWaitTimer);speechWaitTimer=setTimeout(()=>{if(session===recognition&&wantsListening)setMessage('No recognized words received. Try speaking a Hindi sentence yourself. Use Check microphone to verify input sound, and check your internet connection.');},12000);setMessage('Microphone is on. Begin anywhere—we are finding your starting line.');updateListeningUI(true);};
 session.onresult=event=>{
  if(session!==recognition||!wantsListening)return;
  retryCount=0;clearTimeout(speechWaitTimer);setMessage('');
  // Use the newest changed result, not the entire accumulating browser transcript.
  for(let i=event.resultIndex;i<event.results.length;i++){
   const result=event.results[i],text=result[0].transcript;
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
  else if(event.error==='no-speech'){$('confidence').textContent='The browser returned no recognized speech';setMessage('No speech recognized. Try speaking directly into the microphone without music, or use Check microphone to test the input.');}
  else if(event.error!=='aborted'){retryCount++;setMessage(`Speech recognition interrupted (${event.error}). Reconnecting…`);}
 };
 const startedAt=Date.now();
 session.onend=()=>{if(session!==recognition)return;clearTimeout(speechWaitTimer);if(Date.now()-startedAt<1500)retryCount++;scheduleRestart();};
 try{session.start();}catch{retryCount++;scheduleRestart();}
}
$('listen').addEventListener('click',()=>{
 if(wantsListening){stopListening();setMessage('Listening stopped. Your reading position is saved.');return;}
 if(!Recognition){setMessage('This browser does not support speech recognition. Try Chrome. You can still read, select lines, and test matching below.');return;}
 if(!window.isSecureContext){setMessage('Microphone access needs HTTPS or localhost. Open this site at http://localhost:5173.');return;}
 stopMicCheck();wantsListening=true;retryCount=0;previousFinal='';tracker.startTracking();$('transcript').textContent='Begin reciting from any line…';$('confidence').textContent='Finding your starting line across the full पाठ';setMessage('Requesting microphone access…');updateListeningUI(true);showReader();startSession();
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
window.addEventListener('pagehide',()=>{stopListening();stopMicCheck();});
if(!Recognition)setMessage('Speech recognition is not available here. Use Chrome to try microphone highlighting. Reading and typed matching still work.');
updateFont();render();
