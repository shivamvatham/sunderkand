import test from 'node:test';
import assert from 'node:assert/strict';
import {TextTracker,normalize} from './matcher.js';
import {verses} from './text-data.js';
const find=text=>verses.findIndex(v=>v.text.includes(text));
test('normalizes punctuation, nasal forms and common pronunciation variants',()=>{
 assert.equal(normalize('शान्तं। वाणी॥२॥'),normalize('सान्तँ बाणि'));
});
test('follows an exact nearby phrase',()=>{
 const t=new TextTracker(verses);const index=find('जामवंत के बचन');t.select(index-1);
 const r=t.match('जामवंत के बचन सुहाए सुनि हनुमंत हृदय अति भाए',{final:true});
 assert.equal(r.accepted,true);assert.equal(r.index,index);
});
test('matches imperfect Hindi recognition of Awadhi',()=>{
 const t=new TextTracker(verses);const index=find('जामवंत के बचन');t.select(index);
 const r=t.match('जामवंत के वचन सुहाए सुन हनुमंत हृदय अति भाए',{final:true});
 assert.equal(r.accepted,true);assert.equal(r.index,index);
});
test('holds position for noise and a single common word',()=>{
 const t=new TextTracker(verses);t.select(40);
 for(const speech of ['राम','धन्यवाद आपका स्वागत है','music playing','']){const r=t.match(speech,{final:true});assert.equal(r.accepted,false);assert.equal(r.index,40);}
});
test('recovers a distinctive distant phrase',()=>{
 const t=new TextTracker(verses);const index=find('सकल सुमंगल');
 let r=t.match(verses[index].text,{final:true});if(!r.accepted)r=t.match(verses[index].text,{final:true});
 assert.equal(r.accepted,true);assert.equal(r.index,index);
});
test('can follow repetitions and skips in nearby lines',()=>{
 const t=new TextTracker(verses);const index=find('जामवंत के बचन');t.select(index+2);
 assert.equal(t.match(verses[index].text,{final:true}).index,index);
 assert.equal(t.match(verses[index+3].text,{final:true}).index,index+3);
});
test('includes the complete ending and all sixty dohas',()=>{
 assert.ok(verses.length>600);assert.ok(verses.at(-1).text.includes('सादर सुनहिं'));
 for(let i=1;i<=60;i++)assert.ok(verses.some(v=>new RegExp(`^(दोहा|सोरठा) ${i}(?: |$)`).test(v.section)),`Missing doha ${i}`);
});

test('jumps far ahead from interim speech without waiting for a final result',()=>{
 const t=new TextTracker(verses),index=find('सकल सुमंगल');
 const r=t.match(verses[index].text,{final:false,now:1000});
 assert.equal(r.accepted,true);assert.equal(r.index,index);assert.equal(r.relocated,true);
});
test('jumps far backward from interim speech',()=>{
 const t=new TextTracker(verses),index=find('जामवंत के बचन');t.select(650);
 const r=t.match(verses[index].text,{final:false,now:1000});
 assert.equal(r.accepted,true);assert.equal(r.index,index);
});
test('a plausible local phrase does not block a stronger distant match',()=>{
 const lines=[{text:'राम काज करि फिर मैं आऊं'},...Array.from({length:60},()=>({text:'असंबंधित पंक्ति अन्य शब्द'})),{text:'राम काज करि फिर मैं जाऊं'}];
 const t=new TextTracker(lines);
 const r=t.match(lines.at(-1).text,{now:1000});
 assert.equal(r.accepted,true);assert.equal(r.index,lines.length-1);
});
test('ambiguous distant repeated lines do not cause arbitrary jumps',()=>{
 const repeated='राम काज करि फिर मैं आऊं';
 const t=new TextTracker([{text:'एक अलग शुरुआत यहाँ है'},...Array.from({length:30},()=>({text:'अन्य असंबंधित पंक्तियां हैं'})),{text:repeated},{text:repeated}]);
 const r=t.match(repeated,{final:true,now:1000});
 assert.equal(r.accepted,false);assert.equal(r.index,0);
});
test('a nearby new phrase confirms an imperfect distant match',()=>{
 const lines=[{text:'एक अलग शुरुआत यहाँ है'},...Array.from({length:30},()=>({text:'अन्य असंबंधित पंक्तियां हैं'})),{text:'जामवंत के बचन सुहाए सुनि हनुमंत हृदय अति भाए'},{text:'तब लगि मोहि परिखेहु तुम्ह भाई सहि दुख कंद मूल फल खाई'}];
 const t=new TextTracker(lines);
 const first=t.match('जामवंत के वचन सुहाए हनुमान हृदय बहुत भाए',{now:1000});
 assert.equal(first.accepted,false);assert.equal(first.searching,true);
 const second=t.match('तब लग मोहि परखे तुम्ह भाई सह दुख कंद मूल फल खाए',{now:2000});
 assert.equal(second.accepted,true);assert.equal(second.index,32);
});

test('each listening session locates a start near the beginning, middle or end',()=>{
 const t=new TextTracker(verses);
 for(const phrase of ['जामवंत के बचन','नाम पाहरू','सकल सुमंगल']) {
  const index=find(phrase);assert.ok(index>=0);
  t.select((index+300)%verses.length);t.startTracking();
  let r=t.match(verses[index].text,{now:1000});
  if(!r.accepted)r=t.match(verses[index].text,{now:2000});
  assert.equal(r.accepted,true,phrase);assert.equal(r.index,index,phrase);
  assert.equal(r.located,true);assert.equal(t.locating,false);
 }
});
test('a saved current line cannot resolve an ambiguous starting phrase',()=>{
 const text='राम काज करि फिर मैं आऊं';
 const t=new TextTracker([{text},...Array.from({length:30},()=>({text:'अन्य असंबंधित पंक्तियां हैं'})),{text}]);
 t.select(0);t.startTracking();
 const r=t.match(text,{final:true,now:1000});
 assert.equal(r.accepted,false);assert.equal(t.locating,true);
});
test('manual selection overrides starting-line discovery',()=>{
 const t=new TextTracker(verses);t.startTracking();
 const index=find('जामवंत के बचन');t.select(index);
 assert.equal(t.locating,false);
 assert.equal(t.match(verses[index].text,{now:1000}).index,index);
});
test('matches split Sanskrit compounds, nukta/ri variants and two-word nearby bursts',()=>{
 const t=new TextTracker(verses);
 t.select(0);
 assert.equal(t.match('प्रणव पवन कुमार',{final:true,now:1000}).index,0);
 assert.equal(t.match('जासु हिरदय आगार',{final:true,now:2000}).index,1);
 const shloka=find('अतुलितबलधामं');
 t.select(shloka-1);
 assert.equal(t.match('अतुलित बल धामम हेम शैलाभ देहम',{final:true,now:3000}).index,shloka);
 const jam=find('जामवंत के बचन');
 t.select(jam-1);
 const burst=t.match('सुनि हनुमंत',{final:true,now:4000});
 assert.equal(burst.accepted,true);assert.equal(burst.index,jam);
});
test('matchCandidates picks a stronger alternative when primary result is misheard',()=>{
 const t=new TextTracker(verses);const jam=find('जामवंत के बचन');
 t.select(jam-1);
 const r=t.matchCandidates(['जाओ अंत के वचन छुआ है','जामवंत के बचन सुहाए'],{final:true,now:1000});
 assert.equal(r.accepted,true);assert.equal(r.index,jam);
});
test('rejects unrelated conversational Hindi speech',()=>{
 const t=new TextTracker(verses);t.select(10);
 for(const noise of ['आज मौसम बहुत अच्छा है','जय श्री राम','बोलो सियावर रामचंद्र की जय']){
  const r=t.match(noise,{final:true,now:1000});
  assert.equal(r.accepted,false,noise);
 }
});
