// Deliberately conservative pronunciation folding for Hindi/Awadhi ASR variants.
export function normalize(text) {
  return text.normalize('NFD').replace(/[\u093c\u0903]/g,'').normalize('NFKC')
    .replace(/[ँं]/g,'ं').replace(/ऋ|ृ/g,'रि').replace(/ण/g,'न')
    .replace(/श|ष/g,'स').replace(/व/g,'ब').replace(/ी/g,'ि').replace(/ू/g,'ु')
    .replace(/ै/g,'े').replace(/ौ/g,'ो').replace(/ज्ञ/g,'ग्य').replace(/्/g,'')
    .replace(/[^\p{L}\p{M}\s]/gu,' ').replace(/\s+/g,' ').trim();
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
function isMatchableQuery(q) {
  const compactLen=q.replace(/\s/g,'').length;
  return compactLen>=7 && (q.includes(' ') || compactLen>=10);
}
function scoreLine(query,target) {
  const q=query.split(' ').slice(-28), t=target.split(' ');
  if(!isMatchableQuery(query)) return 0;
  // Compare variable windows so fast recitations and split/merged ASR words still match.
  let best=0;
  const maxCount=Math.min(q.length,16);
  for(let count=1;count<=maxCount;count++) {
    if(count===1 && q.length>=2) continue;
    const suffix=q.slice(-count).join('');
    if(suffix.length<7) continue;
    for(let start=0;start<t.length;start++) for(let size=1;size<=t.length-start;size++) {
      const candidate=t.slice(start,start+size).join('');
      const minLen=Math.min(candidate.length,suffix.length);
      const maxLen=Math.max(candidate.length,suffix.length);
      if(minLen<7 || minLen/maxLen<0.65) continue;
      const lengthWeight=Math.min(1,minLen/11);
      const score=similarity(suffix,candidate)*lengthWeight;
      if(score>best)best=score;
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
  match(transcript,options={}) {
    return this.matchCandidates([transcript],options);
  }
  matchCandidates(transcripts,{final=false,now=Date.now()}={}) {
    const queries=[...new Set((transcripts||[]).map(t=>normalize(String(t||''))).filter(isMatchableQuery))];
    const hold=(score=0,searching=false)=>({index:this.position,score,accepted:false,searching});
    if(!queries.length)return hold(0,this.locating);
    if(this.pending && now-this.pending.time>12000)this.pending=null;
    const rank=(q,indices)=>indices.map(index=>({index,score:scoreLine(q,this.lines[index])}))
      .sort((a,b)=>b.score-a.score || Math.abs(a.index-this.position)-Math.abs(b.index-this.position));
    const localIndices=Array.from({length:Math.min(this.lines.length,this.position+15)-Math.max(0,this.position-3)},(_,i)=>Math.max(0,this.position-3)+i);
    let globalIndices=null,globalSearched=false;
    // Check the whole text even when the browser has not finalized a long recitation.
    // A cheap character shortlist keeps live recognition responsive on mobile.
    if(final || now-this.lastGlobal>=700) {
      this.lastGlobal=now;globalSearched=true;
      const queryGrams=new Set();
      for(const q of queries) for(const g of grams(q.split(' ').slice(-18).join(' '))) queryGrams.add(g);
      const shortlist=this.grams.map((target,index)=>{
        let overlap=0;for(const gram of queryGrams)if(target.has(gram))overlap++;
        return {index,overlap:overlap/Math.max(1,Math.min(queryGrams.size,target.size))};
      }).sort((a,b)=>b.overlap-a.overlap).slice(0,48).map(x=>x.index);
      globalIndices=[...new Set([...shortlist,...localIndices])];
    }
    if(this.locating&&!globalSearched)return hold(0,true);
    let bestAccepted=null,bestHeld=null;
    for(const q of queries) {
      const local=rank(q,localIndices);
      let candidates=local;
      if(globalIndices) {
        const global=rank(q,globalIndices);
        if(this.locating || global[0].score>local[0].score+0.035)candidates=global;
      }
      const best=candidates[0],margin=best.score-(candidates[1]?.score||0);
      const distant=Math.abs(best.index-this.position)>4;
      const needsConfirmation=distant||this.locating;
      const passes=best.score>=(needsConfirmation?0.77:0.72) && !(margin<0.055 && (this.locating||best.index!==this.position));
      if(passes) {
        if(!bestAccepted || best.score>bestAccepted.best.score || (best.score===bestAccepted.best.score && Math.abs(best.index-this.position)<Math.abs(bestAccepted.best.index-this.position)))
          bestAccepted={q,best,margin,distant,needsConfirmation};
      } else if(!bestHeld || best.score>bestHeld.score) {
        bestHeld={score:best.score};
      }
    }
    if(!bestAccepted) return hold(bestHeld?.score||0,globalSearched || Boolean(this.pending));
    const {q,best,margin,distant,needsConfirmation}=bestAccepted;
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
