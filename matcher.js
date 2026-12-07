// Deliberately conservative pronunciation folding for Hindi/Awadhi ASR variants.
export function normalize(text) {
  return text.normalize('NFKC').replace(/[ँं]/g,'ं').replace(/़/g,'')
    .replace(/श|ष/g,'स').replace(/व/g,'ब').replace(/ी/g,'ि').replace(/ू/g,'ु')
    .replace(/ज्ञ/g,'ग्य').replace(/्/g,'').replace(/[^\p{L}\p{M}\s]/gu,' ')
    .replace(/\s+/g,' ').trim();
}
function distance(a,b) {
  let prev=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++) {
    const row=[i];
    for(let j=1;j<=b.length;j++) row[j]=Math.min(row[j-1]+1,prev[j]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));
    prev=row;
  }
  return prev[b.length];
}
function similarity(a,b) {return 1-distance(a,b)/Math.max(a.length,b.length,1);}
function scoreLine(query,target) {
  const q=query.split(' ').slice(-28), t=target.split(' ');
  if(q.join('').length<7 || q.length<2) return 0;
  // Compare variable windows so fast recitations spanning several lines still match.
  let best=0;
  for(let count=2;count<=Math.min(q.length,t.length+3);count++) {
    const suffix=q.slice(-count).join('');
    for(let start=0;start<t.length;start++) for(let size=Math.max(2,count-2);size<=count+2;size++) {
      if(start+size>t.length) continue;
      const candidate=t.slice(start,start+size).join('');
      if(Math.min(candidate.length,suffix.length)<7) continue;
      const score=similarity(suffix,candidate)*Math.min(1,count/4);
      best=Math.max(best,score);
    }
  }
  return best;
}
function grams(text) {
  const compact=text.replace(/\s/g,'');
  return new Set(Array.from({length:Math.max(0,compact.length-1)},(_,i)=>compact.slice(i,i+2)));
}
export class TextTracker {
  constructor(lines) {
    this.lines=lines.map(x=>normalize(x.text));
    this.grams=this.lines.map(grams);
    this.position=0;this.startTracking();
  }
  startTracking() {
    // A saved highlight is a reading bookmark, not evidence of where this reciter starts.
    this.locating=true;this.pending=null;this.lastGlobal=-Infinity;
  }
  select(index) {
    this.position=Math.max(0,Math.min(index,this.lines.length-1));
    this.locating=false;this.pending=null;this.lastGlobal=-Infinity;
  }
  match(transcript,{final=false,now=Date.now()}={}) {
    const q=normalize(transcript);
    const hold=(score=0,searching=false)=>({index:this.position,score,accepted:false,searching});
    if(q.replace(/\s/g,'').length<7 || q.split(' ').length<2)return hold(0,this.locating);
    if(this.pending && now-this.pending.time>12000)this.pending=null;
    const rank=indices=>indices.map(index=>({index,score:scoreLine(q,this.lines[index])}))
      .sort((a,b)=>b.score-a.score || Math.abs(a.index-this.position)-Math.abs(b.index-this.position));
    const localIndices=Array.from({length:Math.min(this.lines.length,this.position+15)-Math.max(0,this.position-3)},(_,i)=>Math.max(0,this.position-3)+i);
    const local=rank(localIndices);
    let candidates=local,globalSearched=false;
    // Check the whole text even when the browser has not finalized a long recitation.
    // A cheap character shortlist keeps live recognition responsive on mobile.
    if(final || now-this.lastGlobal>=700) {
      this.lastGlobal=now;globalSearched=true;
      const queryGrams=grams(q.split(' ').slice(-18).join(' '));
      const shortlist=this.grams.map((target,index)=>{
        let overlap=0;for(const gram of queryGrams)if(target.has(gram))overlap++;
        return {index,overlap:overlap/Math.max(1,Math.min(queryGrams.size,target.size))};
      }).sort((a,b)=>b.overlap-a.overlap).slice(0,48).map(x=>x.index);
      const global=rank([...new Set([...shortlist,...localIndices])]);
      if(this.locating || global[0].score>local[0].score+0.035)candidates=global;
    }
    if(this.locating&&!globalSearched)return hold(0,true);
    const best=candidates[0],margin=best.score-(candidates[1]?.score||0);
    const distant=Math.abs(best.index-this.position)>4;
    const needsConfirmation=distant||this.locating;
    if(best.score<(needsConfirmation?0.77:0.72) || (margin<0.055 && (this.locating||best.index!==this.position))) {
      return hold(best.score,globalSearched || Boolean(this.pending));
    }
    if(needsConfirmation) {
      const strong=best.score>=0.92 && margin>=0.10 && q.split(' ').length>=4;
      // The next spoken line can confirm a region: the reader need not repeat one line.
      const confirmed=this.pending && Math.abs(this.pending.index-best.index)<=4 &&
        (this.pending.query!==q || (final&&!this.pending.final) || now-this.pending.time>=700);
      if(!strong&&!confirmed) {
        if(!this.pending || this.pending.index!==best.index || this.pending.query!==q)
          this.pending={index:best.index,query:q,final,time:now};
        return hold(best.score,true);
      }
    }
    const located=this.locating;
    this.position=best.index;this.pending=null;this.locating=false;
    return {...best,accepted:true,relocated:distant,located};
  }
}
