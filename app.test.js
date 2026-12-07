import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {verses as originalVerses} from './text-data.js';
import {TextTracker,normalize} from './matcher.js';

// Exercise the actual app startup and speech event flow without microphone hardware.
function boot({supported=true,engine='browser'}={}) {
 const elements=new Map(),sessions=[],whisperSessions=[];
 class Element {
  constructor(){
   this.children=[];this.events={};this.attrs={};this.dataset={};this.style={setProperty(){}};
   this.value='';this.className='';this.scrollTop=0;this.clientHeight=500;this.scrollHeight=5000;
   this.classList={
    contains:name=>this.className.split(' ').includes(name),
    add:name=>{if(!this.classList.contains(name))this.className+=' '+name;},
    remove:name=>{this.className=this.className.split(' ').filter(x=>x!==name).join(' ');},
    toggle:(name,force)=>{const on=force??!this.classList.contains(name);on?this.classList.add(name):this.classList.remove(name);return on;}
   };
  }
  set id(value){this._id=value;elements.set(value,this);}get id(){return this._id;}
  setAttribute(name,value){this.attrs[name]=value;}removeAttribute(name){delete this.attrs[name];}
  append(item){this.children.push(item);}
  replaceChildren(...items){this.children=items.flatMap(x=>x.fragment?x.children:[x]);}
  get options(){return this.children;}
  addEventListener(name,fn){this.events[name]=fn;}
  click(){this.events.click?.({target:this});}
  querySelectorAll(selector){return this.children.filter(x=>x.classList.contains(selector.slice(1)));}
  getBoundingClientRect(){return {top:100};}scrollTo(options){this.scrollTop=options.top;}scrollIntoView(){}
 }
 for(const match of readFileSync(new URL('./index.html',import.meta.url),'utf8').matchAll(/\bid="([^"]+)"/g)){const el=new Element();el.id=match[1];}
 class Recognition {
  constructor(){sessions.push(this);}
  start(){this.started=true;this.onstart?.();}
  abort(){this.aborted=true;this.onend?.();}
  speak(text){const result=[{transcript:text}];result.isFinal=true;this.onresult({resultIndex:0,results:[result]});}
 }
 class WhisperRecognizer {
  constructor(callbacks){this.callbacks=callbacks;whisperSessions.push(this);}
  async start(model){this.model=model;this.started=true;this.callbacks.onState('Whisper model ready on CPU.',{phase:'listening'});}
  stop(){this.stopped=true;}
 }
 const document={getElementById:id=>elements.get(id)||null,createElement:()=>new Element(),createDocumentFragment:()=>Object.assign(new Element(),{fragment:true}),body:new Element(),documentElement:new Element(),querySelector:()=>new Element()};
 const source=readFileSync(new URL('./app.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'');
 vm.runInNewContext(source,{originalVerses,TextTracker,normalize,WhisperRecognizer,document,window:{SpeechRecognition:supported?Recognition:undefined,matchMedia:()=>({matches:false}),isSecureContext:true,addEventListener(){}},localStorage:{getItem:key=>key==='saathi:engine'?JSON.stringify(engine):null,setItem(){}},setTimeout:()=>1,clearTimeout(){},requestAnimationFrame:fn=>fn(),console});
 return {elements,sessions,whisperSessions};
}
test('both desktop and mobile controls start and stop the speech service',()=>{
 const {elements,sessions}=boot();
 elements.get('listen').click();assert.equal(sessions.length,1);assert.equal(sessions[0].started,true);
 assert.equal(sessions[0].lang,'hi-IN');assert.equal(elements.get('mobile-listen').attrs['aria-pressed'],'true');
 elements.get('mobile-listen').click();assert.equal(sessions[0].aborted,true);assert.equal(elements.get('listen').attrs['aria-pressed'],'false');
 elements.get('mobile-listen').click();assert.equal(sessions.length,2);assert.equal(sessions[1].started,true);
 assert.equal(elements.get('live-transcript').value,'');
});
test('a browser speech result updates LAST HEARD and highlights its distant line',()=>{
 const {elements,sessions}=boot();elements.get('listen').click();
 const index=originalVerses.findIndex(v=>v.text.includes('सकल सुमंगल'));
 sessions[0].speak(originalVerses[index].text);
 assert.equal(elements.get('transcript').textContent,originalVerses[index].text);
 assert.equal(elements.get('live-transcript').value,originalVerses[index].text);
 assert.equal(elements.get('live-transcript-status').textContent,'Recognized phrase');
 assert.equal(elements.get('line-'+index).attrs['aria-current'],'true');
});
test('permission denial stops listening and displays its reason',()=>{
 const {elements,sessions}=boot();elements.get('listen').click();
 sessions[0].onerror({error:'not-allowed'});
 assert.match(elements.get('message').textContent,/denied/);
 assert.equal(elements.get('listen').attrs['aria-pressed'],'false');
});
test('unsupported browsers report the missing service without crashing startup',()=>{
 const {elements,sessions}=boot({supported:false});elements.get('listen').click();
 assert.equal(sessions.length,0);assert.match(elements.get('message').textContent,/does not support/);
});

test('Whisper selection routes recognized audio to the existing highlighter without browser speech',()=>{
 const {elements,sessions,whisperSessions}=boot({engine:'whisper',supported:false});
 elements.get('listen').click();assert.equal(sessions.length,0);assert.equal(whisperSessions.length,1);
 const current=whisperSessions[0];assert.equal(current.model,'small');
 const index=originalVerses.findIndex(v=>v.text.includes('सकल सुमंगल'));
 current.callbacks.onText(originalVerses[index].text,{milliseconds:200,duration:4});
 assert.equal(elements.get('live-transcript').value,originalVerses[index].text);
 assert.equal(elements.get('line-'+index).attrs['aria-current'],'true');
 elements.get('listen').click();assert.equal(current.stopped,true);
 current.callbacks.onText('stale result',{milliseconds:1,duration:4});
 assert.equal(elements.get('live-transcript').value,originalVerses[index].text);
});
test('Whisper errors restore controls and show a retryable error',()=>{
 const {elements,whisperSessions}=boot({engine:'whisper'});elements.get('listen').click();
 whisperSessions[0].callbacks.onError(new Error('Model download unavailable'));
 assert.equal(elements.get('listen').attrs['aria-pressed'],'false');assert.equal(elements.get('engine').disabled,false);
 assert.match(elements.get('message').textContent,/Model download unavailable/);
});

test('Whisper quiet input never appears as preparing or downloading',()=>{
 const {elements,whisperSessions}=boot({engine:'whisper'});elements.get('listen').click();
 whisperSessions[0].callbacks.onState('Input is quiet',{phase:'quiet'});
 assert.equal(elements.get('live-transcript-status').textContent,'Whisper ready · Input too quiet');
 assert.equal(elements.get('model-download').hidden,true);
 whisperSessions[0].callbacks.onInput({rms:0.02,seconds:3});
 assert.ok(elements.get('audio-input-level').value>0);
 assert.match(elements.get('audio-input-status').textContent,/Sound detected/);
});
