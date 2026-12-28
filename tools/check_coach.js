// Solves every puzzle in the bank using only the coach's hints and prints sample clue text.
const SD=require('../src/coach.js'),D=require('../src/puzzles.json');
let n=0,bad=0,stuck=0,wrong=0,kinds={},len=0,lead={},max=0,sample={};const strip=x=>x.replace(/<\/?b>/g,'');
D.levels.forEach((lv,L)=>lv.forEach(p=>{const g=SD.parse(p),sol=SD.solution(g);let el=[];
 for(let k=0;k<200&&!g.every(v=>v);k++){const h=SD.coach(g,el);if(!h){stuck++;break;}
  const F=SD.tell(h.steps,g,el);n++;len+=F.length;max=Math.max(max,...F.map(f=>f.say.length));
  const key=h.steps.map(s=>s.k||s.t).join('>')+(h.more?'+':'');kinds[L+' '+key]=(kinds[L+' '+key]||0)+1;
  if(F.some(f=>/undefined|NaN|null|  |\.\./.test(f.say))){bad++;if(bad<4)console.log(F.map(f=>f.say));}
  if(!sample[key]||(sample[key].length<F.length&&/ /.test(key)))sample[key]=F;
  for(const s of h.steps){if(s.elim){for(const[i,d]of s.elim)if(sol[i]===d)wrong++;el.push(...SD.memo(s));}else{if(sol[s.place[0]]!==s.place[1])wrong++;g[s.place[0]]=s.place[1];}}
 }}));
console.log({n,bad,stuck,wrong,avgFrames:(len/n).toFixed(1),max});console.log(kinds);
for(const k of ['last','band','gap','count','cross','line','cell','pointing>cross','pointing>line','pointing>band','claiming>cross','nakedPair>cell','nakedPair>line','hiddenPair>cross','hiddenPair>line','xWing>line','pointing+'])if(sample[k])console.log('\n##',k,'\n'+sample[k].map(f=>strip(f.say)+(f.tip?'\n   TIP '+f.tip:'')).join('\n'));
for(const k of Object.keys(SD.HABITS))console.log(k,SD.habitExamples(k,D.levels).length);
for(const t of SD.ORDER)for(const e of D.examples[t]){const g=SD.parse(e.g),c=new Uint16Array(81);for(let i=0;i<81;i++)c[i]=parseInt(e.c.substr(i*2,2),32);const s=SD.nextStep({g,c});if(SD.walk(s,g,c).some(f=>/undefined|NaN/.test(f.say)))console.log('lesson bad',t);}
