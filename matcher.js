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
export class TextTracker {
  constructor(lines) {this.lines=lines.map(x=>normalize(x.text));this.position=0;this.pending=null;}
  select(index) {this.position=Math.max(0,Math.min(index,this.lines.length-1));this.pending=null;}
  match(transcript,{final=false}={}) {
    const q=normalize(transcript);
    const rank=(start,end)=> {
      const candidates=[];
      for(let i=start;i<end;i++) candidates.push({index:i,score:scoreLine(q,this.lines[i])});
      return candidates.sort((a,b)=>b.score-a.score || Math.abs(a.index-this.position)-Math.abs(b.index-this.position));
    };
    let candidates=rank(Math.max(0,this.position-3),Math.min(this.lines.length,this.position+15));
    // Global recovery is allowed only for a strong, distinctive final transcript.
    let distant=false;
    if(final && candidates[0]?.score<0.73) {const global=rank(0,this.lines.length);if(global[0]?.score>0.87){candidates=global;distant=true;}}
    const best=candidates[0];
    const margin=best.score-(candidates[1]?.score||0);
    if(best.score<0.72 || (margin<0.055 && best.index!==this.position)) return {index:this.position,score:best.score,accepted:false};
    const jump=Math.abs(best.index-this.position);
    if(jump>4 || distant) {
      if(this.pending!==best.index && !(final && best.score>0.94 && margin>0.14)) {this.pending=best.index;return {index:this.position,score:best.score,accepted:false};}
    }
    this.position=best.index;this.pending=null;
    return {...best,accepted:true};
  }
}
