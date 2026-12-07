import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {verses as originalVerses} from './text-data.js';
import {TextTracker,normalize} from './matcher.js';

// Exercise the actual app startup and speech event flow without microphone hardware.
function boot({supported=true}={}) {
 const elements=new Map(),sessions=[];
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
  speakAlts(texts,{final=true}={}){const result=texts.map(transcript=>({transcript}));result.isFinal=final;this.onresult({resultIndex:0,results:[result]});}
 }
 const document={getElementById:id=>elements.get(id)||null,createElement:()=>new Element(),createDocumentFragment:()=>Object.assign(new Element(),{fragment:true}),body:new Element(),documentElement:new Element(),querySelector:()=>new Element()};
 const source=readFileSync(new URL('./app.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'');
 const timers=[];
 vm.runInNewContext(source,{originalVerses,TextTracker,normalize,document,window:{SpeechRecognition:supported?Recognition:undefined,matchMedia:()=>({matches:false}),isSecureContext:true,addEventListener(){}},localStorage:{getItem:()=>null,setItem(){}},setTimeout:fn=>{timers.push(fn);return timers.length;},clearTimeout(){},requestAnimationFrame:fn=>fn(),console});
 return {elements,sessions,timers};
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
test('uses speech alternatives and rolling final words for split phrases',()=>{
 const {elements,sessions}=boot();elements.get('listen').click();
 const index=originalVerses.findIndex(v=>v.text.includes('जामवंत के बचन'));
 elements.get('line-'+(index-1)).click();
 sessions[0].speak('जामवंत के');
 sessions[0].speakAlts(['अजनबी शब्द','बचन सुहाए']);
 assert.equal(elements.get('line-'+index).attrs['aria-current'],'true');
});
test('no-speech pauses keep restarting rather than stopping listening',()=>{
 const {elements,sessions,timers}=boot();elements.get('listen').click();
 for(let i=0;i<7;i++){
  const current=sessions.at(-1);
  current.onerror({error:'no-speech'});
  current.onend();
  timers.at(-1)?.();
 }
 assert.equal(elements.get('listen').attrs['aria-pressed'],'true');
 assert.equal(sessions.length,8);
});
test('recording file mode reports missing file cleanly instead of listening silently',async()=>{
 const {elements,sessions}=boot();
 elements.get('source-mode').value='file';
 await elements.get('listen').events.click({target:elements.get('listen')});
 assert.equal(sessions.length,0);
 assert.match(elements.get('message').textContent,/Choose an audio or video recording file first/);
 assert.equal(elements.get('listen').attrs['aria-pressed'],'false');
});
