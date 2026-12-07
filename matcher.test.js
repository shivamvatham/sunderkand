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
