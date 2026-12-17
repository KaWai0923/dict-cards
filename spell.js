/* v1.6 phonics engine (no DOM): align spelling to CMUdict phonemes, split into syllables + grapheme chunks,
   label phonics rules, flag irregular/uncertain parts honestly. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.VocabSpell=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
/* Sound table: ARPAbet → IPA (North American), anchor word, Cantonese-friendly hint. */
const SOUNDS={
 AA:['ɑ','hot','口張大嘅「啊」'],AE:['æ','cat','介乎「啊」同「誒」，嘴角拉開'],AH:['ʌ','cup','短促嘅「阿」'],SCHWA:['ə','about','弱讀：輕輕一聲「呃」，唔使用力'],
 AO:['ɔ','law','加拿大多數讀似 hot 嘅「啊」'],AW:['aʊ','now','似「拗」'],AY:['aɪ','my','似「愛」'],EH:['ɛ','bed','短嘅「誒」'],
 ER:['ɝ','her','捲舌嘅「呃」，舌尖唔掂上顎'],ER0:['ɚ','teacher','弱讀捲舌「呃」'],EY:['eɪ','day','似英文字母 A'],IH:['ɪ','sit','短、放鬆，介乎「衣」同「誒」'],
 IY:['i','see','長嘅「衣」'],OW:['oʊ','go','似「歐」'],OY:['ɔɪ','boy','「柯」+「衣」連住讀'],UH:['ʊ','book','短嘅「烏」，嘴唔使太圓'],UW:['u','food','長嘅「烏」'],
 B:['b','bed','好似「巴」嘅聲母，喉嚨震'],CH:['tʃ','chair','似「卓」聲母，嘴唇推前'],D:['d','day','似「打」聲母，字尾要輕輕讀出'],DH:['ð','this','舌尖輕咬，喉嚨震（唔係 d）'],
 F:['f','fish','上牙輕咬下唇吹氣'],G:['ɡ','go','似「家」聲母'],HH:['h','hat','輕輕呼氣'],JH:['dʒ','job','似「豬」聲母，嘴唇推前'],K:['k','key','似「卡」聲母，字尾唔好吞'],
 L:['l','leg','舌尖頂上顎；字尾都要讀出，唔好變「烏」'],M:['m','map','閉嘴鼻音'],N:['n','no','舌尖頂上顎嘅鼻音（唔係 l）'],NG:['ŋ','sing','似「生」嘅韻尾'],P:['p','pen','似「爬」聲母，字尾唔好吞'],
 R:['ɹ','red','舌尖唔掂上顎，嘴唇微圓（唔係 l／w）'],S:['s','sun','似「沙」聲母'],SH:['ʃ','she','似「詩」但嘴唇推前'],T:['t','top','似「他」聲母；北美喺兩個元音中間會變輕快似 d'],
 TH:['θ','think','舌尖輕咬吹氣（唔係 f／s）'],V:['v','van','上牙咬下唇，喉嚨震（唔係 w）'],W:['w','we','嘴唇圓、推前'],Y:['j','yes','似「也」聲母'],Z:['z','zoo','似 s 但喉嚨震'],ZH:['ʒ','vision','似 sh 但喉嚨震']};
const VOWELS=new Set(['AA','AE','AH','AO','AW','AY','EH','ER','EY','IH','IY','OW','OY','UH','UW']);
const LONG=new Set(['EY','IY','AY','OW','UW']),LAX=new Set(['AE','EH','IH','AA','AH','UH']);
/* Grapheme options: [phonemes, cost]. Lower cost = more regular. cost ≥2 = irregular for this word. */
const G={
 a:[['AE',0],['EY',0],['AA',0],['AH',0],['AO',.5],['EH',1],['IH',1],['',2.5]],e:[['EH',0],['IY',0],['AH',0],['IH',0],['',0]],i:[['IH',0],['Y',1],['IY AH',1],['AY',0],['IY',.5],['AH',0],['',2]],
 o:[['AA',0],['OW',0],['AH',0],['AO',0],['UW',1],['UH',1.5],['W AH',3],['IH',2],['',2.5]],u:[['AH',0],['Y AH',.5],['Y UH',.5],['UW',0],['Y UW',0],['UH',0],['IH',2],['EH',2.5],['W',1],['',1.5]],
 y:[['Y',0],['AH',.5],['IY',0],['AY',0],['IH',0]],
 ai:[['EY',0],['EH',2],['AH',1]],ay:[['EY',0],['EH',2]],au:[['AO',0],['AA',0],['AE',2]],aw:[['AO',0],['AA',0]],ee:[['IY',0],['IH',1.5]],ea:[['IY',0],['EH',0],['EY',1.5],['IH',1]],
 ei:[['EY',0],['IY',1],['AY',1],['IH',1.5]],ey:[['EY',0],['IY',0]],ew:[['UW',0],['Y UW',0]],eu:[['UW',.5],['Y UW',.5]],ie:[['IY',0],['AY',0],['EH',2.5],['AH',1]],igh:[['AY',0]],
 oa:[['OW',0]],eau:[['Y UW',.5],['OW',.5]],oe:[['OW',0],['UW',1]],oi:[['OY',0]],oy:[['OY',0]],oo:[['UW',0],['UH',0],['AH',2.5]],ou:[['AW',0],['UW',.5],['AH',1],['OW',1],['UH',1.5],['AO',1]],ow:[['OW',0],['AW',0]],
 ue:[['UW',0],['Y UW',0]],ui:[['UW',.5],['IH',2]],
 ar:[['AA R',0],['ER',.5],['EH R',1]],er:[['ER',0]],ir:[['ER',0]],ur:[['ER',0]],or:[['AO R',0],['ER',.5]],ear:[['IH R',0],['ER',.5],['EH R',1]],air:[['EH R',0]],are:[['EH R',0],['AA R',1]],
 ore:[['AO R',0]],our:[['AW ER',0],['AW R',0],['AO R',.5],['ER',1]],eer:[['IH R',0]],ere:[['IH R',.5],['EH R',1]],ure:[['ER',.5],['Y UH R',.5]],re:[['ER',.5]],
 b:[['B',0],['',3]],bb:[['B',0]],c:[['K',0],['S',0],['SH',1.5],['CH',2.5]],cc:[['K',0],['K S',0]],ch:[['CH',0],['K',1],['SH',1]],ck:[['K',0]],d:[['D',0],['JH',1.5],['T',1]],dd:[['D',0]],dg:[['JH',0]],dge:[['JH',0]],
 f:[['F',0],['V',3]],ff:[['F',0]],g:[['G',0],['JH',0],['ZH',2]],gg:[['G',0]],gh:[['',1],['F',1],['G',1]],gn:[['N',1]],h:[['HH',0],['',1.5]],j:[['JH',0],['Y',3]],k:[['K',0],['',3]],kn:[['N',0]],
 l:[['L',0],['AH L',.5],['',3]],ll:[['L',0]],le:[['AH L',0],['L',.5]],m:[['M',0]],mm:[['M',0]],mb:[['M',0]],n:[['N',0],['NG',0],['',3]],nn:[['N',0]],ng:[['NG',0],['NG G',.5],['N JH',1]],
 p:[['P',0],['',3]],pp:[['P',0]],ph:[['F',0]],q:[['K',0]],qu:[['K W',0],['K',1]],r:[['R',0],['ER',1],['',1]],rr:[['R',0]],wr:[['R',0]],rh:[['R',0]],
 s:[['S',0],['Z',0],['SH',1.5],['ZH',1.5],['',3]],ss:[['S',0],['SH',1.5]],sh:[['SH',0]],si:[['ZH',1],['SH',1]],ci:[['SH',.5]],ti:[['SH',.5],['CH',1]],
 t:[['T',0],['CH',1],['SH',1.5],['D',1],['',2.5]],tt:[['T',0],['D',1]],tch:[['CH',0]],th:[['TH',0],['DH',0]],v:[['V',0]],w:[['W',0],['',3]],wh:[['W',0],['HH',1]],
 x:[['K S',0],['K',1],['G Z',.5],['Z',1],['K SH',1]],z:[['Z',0],['S',2],['ZH',2]],zz:[['Z',0]],
 tion:[['SH AH N',0],['CH AH N',.5]],sion:[['ZH AH N',0],['SH AH N',0]],ed:[['D',0],['T',0],['IH D',0],['AH D',0]],es:[['IH Z',0],['AH Z',0],['Z',.3]]};
const MAXG=4,TEAMS=new Set(['eau','ai','ay','au','aw','ee','ea','ei','ey','ew','eu','ie','igh','oa','oe','oi','oy','oo','ou','ow','ue','ui']),RCTRL=new Set(['ar','er','ir','ur','or','ear','air','are','ore','our','eer','ere','ure','re']);
const DIGRAPH=new Set(['sh','ch','th','ph','wh','ck','ng','tch','dge','kn','wr','gh','gn','mb','qu','rh']);
const IRREG=new Set(['said','says','one','once','two','of','does','do','were','have','give','live','come','some','done','gone','love','put','could','would','should','people','women','woman','busy','any','many','again','friend','eye','laugh','ocean','island','answer','who','whose','whole','sure','sugar','iron','colonel','wednesday','february','the','was','what','want','water','there','where','their','they','your','you','to','into','through','though','thought','enough','tough','eight','buy','build','pretty','been','heart','hour','honest','listen','often','castle','yacht','debt','doubt','receipt']);
function vowelLetter(ch){return 'aeiouy'.includes(ch);}
function parsePron(text){const m=new Map();for(const line of String(text||'').split('\n')){if(!line||line[0]==='#')continue;const t=line.indexOf('\t');if(t>0)m.set(line.slice(0,t),line.slice(t+1));}return m;}
/* Canadian/British spelling → CMU (US) form for lookup. Display keeps the original spelling. */
function usVariants(w){const v=[];if(/our/.test(w))v.push(w.replace(/our(?=s?$|ed$|ing$|ite$|able$|ful$|hood$)/,'or'));if(/tre$/.test(w)||/tres$/.test(w))v.push(w.replace(/tre(s?)$/,'ter$1'));if(/is(e|ed|es|ing|ation)$/.test(w))v.push(w.replace(/is(e|ed|es|ing|ation)$/,'iz$1'));if(/ys(e|ed|es|ing)$/.test(w))v.push(w.replace(/ys(e|ed|es|ing)$/,'yz$1'));if(/ll(ed|ing|er)$/.test(w))v.push(w.replace(/ll(ed|ing|er)$/,'l$1'));if(/ogue$/.test(w))v.push(w.replace(/ogue$/,'og'));if(/ence$/.test(w))v.push(w.replace(/ence$/,'ense'));return v;}
function lookup(map,word){const w=String(word||'').toLowerCase().replace(/[^a-z]/g,'');if(!w||!map)return null;if(map.has(w))return {key:w,phones:map.get(w),variant:false};for(const v of usVariants(w))if(map.has(v))return {key:v,phones:map.get(v),variant:true};return null;}
function phonesOf(str){return String(str).trim().split(/\s+/).map(x=>{const m=x.match(/^([A-Z]+)([012])?$/);return {p:m[1],s:m[2]===undefined?null:Number(m[2])};});}
/* DP alignment of letters to phonemes. Context costs for soft c/g, silent e, endings. */
function align(word,phones){const w=word,n=w.length,m=phones.length,INF=1e9;const best=Array.from({length:n+1},()=>new Array(m+1).fill(INF)),back=Array.from({length:n+1},()=>new Array(m+1).fill(null));best[0][0]=0;
 const ctx=(g,ps,i)=>{const next=w[i+g.length]||'',soft='eiy'.includes(next)&&next!=='';let c=0;
  if(g==='c'){if(ps==='S')c+=soft?0:3;else if(ps==='K')c+=soft?2:0;}
  if(g==='g'){if(ps==='JH')c+=soft?0:2.5;else if(ps==='G')c+=soft?.5:0;}
  if(g==='e'&&ps===''){const end=i===n-1,endish=i===n-2&&'sd'.includes(w[n-1]),cmp=i>0&&!vowelLetter(w[i-1]);c+=end?0:endish&&cmp?.3:1.5;}
  if((g==='ed'||g==='es')&&i+g.length!==n)c+=INF;if(g==='le'&&i+2!==n&&!(i+3===n&&w[n-1]==='s'))c+=2;if(g==='re'&&i+2!==n)c+=INF;
  if(g==='y'&&ps==='Y'&&i>0&&!vowelLetter(w[i+1]||''))c+=3;if(g==='y'&&ps!=='Y'&&i===0)c+=3;
  return c;};
 for(let i=0;i<n;i++)for(let j=0;j<=m;j++){const base=best[i][j];if(base>=INF)continue;
  for(let len=Math.min(MAXG,n-i);len>=1;len--){const g=w.substr(i,len),opts=G[g];if(!opts)continue;
   for(const [ps,c] of opts){const arr=ps?ps.split(' '):[];if(j+arr.length>m)continue;let ok=true;for(let k=0;k<arr.length;k++)if(phones[j+k].p!==arr[k]){ok=false;break;}if(!ok)continue;
    const cost=base+c+ctx(g,ps,i)+.25;const ni=i+len,nj=j+arr.length;if(cost<best[ni][nj]){best[ni][nj]=cost;back[ni][nj]={i,j,g,ps,c:c+ctx(g,ps,i),unk:false};}}}
  /* catch-all so we always finish; flagged uncertain */
  const g=w[i];for(const k of [0,1,2]){if(j+k>m)continue;const cost=base+6+k*.5+.25,ni=i+1,nj=j+k;if(cost<best[ni][nj]){best[ni][nj]=cost;back[ni][nj]={i,j,g,ps:phones.slice(j,j+k).map(x=>x.p).join(' '),c:6,unk:true};}}}
 if(best[n][m]>=INF)return null;const chunks=[];let i=n,j=m;while(i>0||j>0){const b=back[i][j];if(!b)return null;chunks.unshift({letters:b.g,phones:b.ps?b.ps.split(' '):[],pi:b.j,cost:b.c,unk:b.unk});i=b.i;j=b.j;}return {chunks,cost:best[n][m]};}
const ONSETS=new Set(['S T R','S P R','S K R','S P L','S K W','S T','S P','S K','S M','S N','S L','S W','P R','B R','T R','D R','K R','G R','F R','TH R','SH R','P L','B L','K L','G L','F L','T W','D W','K W','G W','TH W','P Y','B Y','K Y','F Y','M Y','V Y','HH Y','N Y']);
/* Syllables over phonemes: maximal onset, but a stressed lax vowel keeps one consonant (closed syllable: lem-on, cab-in). */
function syllabify(ph){const vi=ph.map((x,i)=>VOWELS.has(x.p)?i:-1).filter(i=>i>=0);if(!vi.length)return ph.map(()=>0);const syl=new Array(ph.length).fill(0);let start=0;
 for(let k=0;k<vi.length;k++){const v=vi[k];if(k===0){for(let i=0;i<=v;i++)syl[i]=0;start=v+1;continue;}const prev=vi[k-1],cons=[];for(let i=prev+1;i<v;i++)cons.push(i);
  let split=cons.length;for(let c=0;c<=cons.length;c++){const on=cons.slice(c).map(i=>ph[i].p).join(' ');if(c===cons.length||cons.length-c===1&&ph[cons[c]].p!=='NG'||ONSETS.has(on)){split=c;break;}}
  if(split===cons.length-1&&cons.length===1&&LAX.has(ph[prev].p)&&ph[prev].s===1&&ph[v].s!==1&&!['R','Y','W','HH'].includes(ph[cons[0]].p))split=1;
  for(let c=0;c<cons.length;c++)syl[cons[c]]=c<split?k-1:k;syl[v]=k;}
 for(let i=vi[vi.length-1]+1;i<ph.length;i++)syl[i]=vi.length-1;return syl;}
function soundKey(p){if(p.p==='AH'&&p.s===0)return 'SCHWA';if(p.p==='ER'&&p.s===0)return 'ER0';return p.p;}
function ipaOf(phs){return phs.map(p=>SOUNDS[soundKey(p)]?.[0]||'').join('');}
/* Simple respelling for TTS syllable cues (approximate). */
const RESP={AA:'ah',AE:'a',AH:'uh',SCHWA:'uh',AO:'aw',AW:'ow',AY:'eye',EH:'eh',ER:'er',ER0:'er',EY:'ay',IH:'ih',IY:'ee',OW:'oh',OY:'oy',UH:'oo',UW:'oo',B:'b',CH:'ch',D:'d',DH:'th',F:'f',G:'g',HH:'h',JH:'j',K:'k',L:'l',M:'m',N:'n',NG:'ng',P:'p',R:'r',S:'s',SH:'sh',T:'t',TH:'th',V:'v',W:'w',Y:'y',Z:'z',ZH:'zh'};
function cueOf(phs){return phs.map(p=>RESP[soundKey(p)]||'').join('');}
function analyze(word,map){const raw=String(word||'').trim(),w=raw.toLowerCase().replace(/[^a-z]/g,'');if(!w)return null;const hit=lookup(map,w);
 if(!hit)return {word:raw,key:w,source:'none',uncertain:true,syllables:[],rules:[],irregular:IRREG.has(w)};
 const ph=phonesOf(hit.phones);let al=hit.variant?null:align(w,ph);let usedVariant=false;
 if(!al||al.chunks.some(c=>c.unk)){const alt=hit.variant?align(w,ph):null;if(alt&&(!al||alt.cost<al.cost))al=alt;}
 if(!al)return {word:raw,key:w,source:'cmu',uncertain:true,phones:ph,ipa:ipaOf(ph),syllables:[],rules:[],irregular:IRREG.has(w)};
 const syl=syllabify(ph),n=w.length;let chunks=al.chunks.map(c=>({...c,ph:c.phones.map((_,k)=>ph[c.pi+k])}));
 /* split doubled consonant chunk across a syllable break: rab|bit */
 const out=[];for(const c of chunks){if(/^(bb|cc|dd|ff|gg|ll|mm|nn|pp|rr|ss|tt|zz)$/.test(c.letters)&&c.ph.length===1){const s=syl[c.pi],prevV=c.pi>0?syl[c.pi-1]:s;if(s!==prevV||(c.pi+1<ph.length&&syl[c.pi+1]!==s)){out.push({...c,letters:c.letters[0],ph:[],phones:[],shared:true,syl:Math.min(s,prevV)});out.push({...c,letters:c.letters[1],syl:Math.max(s,c.pi+1<ph.length?syl[c.pi+1]:s)});continue;}}out.push(c);}chunks=out;
 let lastSyl=0;for(const c of chunks){if(c.syl===undefined)c.syl=c.ph.length?syl[c.pi]:lastSyl;lastSyl=c.syl;}
 /* leading silent letters join the next sound's syllable */
 for(let k=chunks.length-1;k>=0;k--)if(!chunks[k].ph.length&&k+1<chunks.length&&k===0)chunks[k].syl=chunks[k+1].syl;
 /* rules */
 const rules=new Set();let pos=0;
 chunks.forEach((c,k)=>{const L=c.letters,first=c.ph[0],start=pos;pos+=L.length;c.rule=null;c.kind=c.ph.length?'sound':(c.shared?'shared':'silent');
  if(c.unk){c.rule='uncertain';return;}
  if(L==='e'&&!c.ph.length&&(start===n-1||(start===n-2&&'sd'.includes(w[n-1])))){const v=chunks[k-2];if(v&&v.letters.length===1&&vowelLetter(v.letters)&&v.ph.length===1&&LONG.has(v.ph[0].p)&&chunks[k-1].ph.length&&!VOWELS.has(chunks[k-1].ph[0].p)){c.rule='silent-e';v.rule='magic-e';rules.add('silent-e');}else{c.rule='silent';}return;}
  if(TEAMS.has(L)&&c.ph.length){c.rule='vowel-team';rules.add('vowel-team');}
  else if(RCTRL.has(L)||(c.ph.some(p=>p.p==='ER')&&/^[aeiou]?r$|^[aeiou]r$/.test(L))){c.rule='r-controlled';rules.add('r-controlled');}
  else if(L==='c'&&first&&first.p==='S'){c.rule='soft-c';rules.add('soft-c');}else if(L==='g'&&first&&first.p==='JH'){c.rule='soft-g';rules.add('soft-g');}
  else if(L==='tion'||L==='sion'){c.rule='tion';rules.add('tion');}else if(L==='le'&&c.ph.length===2){c.rule='consonant-le';rules.add('consonant-le');}
  else if(L==='ed'){c.rule='ending-ed';rules.add('ending-ed');}else if(L==='es'||(L==='s'&&start===n-1&&n>2)){c.rule='ending-s';rules.add('ending-s');}
  else if(DIGRAPH.has(L)){c.rule=c.ph.length?'digraph':'silent';rules.add(c.ph.length?'digraph':'silent');}
  else if(!c.ph.length&&!c.shared){c.rule='silent';rules.add('silent');}
  else if(c.ph.length===1&&c.ph[0].p==='AH'&&c.ph[0].s===0&&vowelLetter(L)){c.rule='schwa';rules.add('schwa');}
  if(c.cost>=2&&!c.unk){c.irregular=true;}});
 const syllables=[];for(const c of chunks){const s=syllables[c.syl]||(syllables[c.syl]={text:'',chunks:[],ph:[],stress:0});s.text+=c.letters;s.chunks.push(c);s.ph.push(...c.ph);}
 for(let k=0;k<syllables.length;k++)if(!syllables[k])syllables[k]={text:'',chunks:[],ph:[],stress:0};
 for(const s of syllables){const v=s.ph.find(p=>VOWELS.has(p.p));s.stress=v?v.s:0;s.ipa=ipaOf(s.ph);s.cue=cueOf(s.ph);const vc=s.chunks.find(c=>c.ph.some(p=>VOWELS.has(p.p)));
  s.type=s.chunks.some(c=>c.rule==='consonant-le')?'consonant-le':s.chunks.some(c=>c.rule==='r-controlled')?'r-controlled':s.chunks.some(c=>c.rule==='silent-e')?'silent-e':vc&&TEAMS.has(vc.letters)?'vowel-team':vc&&s.chunks[s.chunks.length-1]===vc&&vc.letters.length===1?'open':'closed';
  if(s.stress===0&&s.ph.some(p=>p.p==='AH'&&p.s===0))s.schwa=true;}
 const irregular=IRREG.has(w)||chunks.some(c=>c.irregular),uncertain=chunks.some(c=>c.unk);if(syllables.length>1)rules.add('stress');
 return {word:raw,key:w,source:'cmu',variant:hit.variant,phones:ph,ipa:ipaOf(ph),syllables:syllables.filter(s=>s.text),chunks,rules:[...rules],irregular,uncertain,cost:al.cost};}
const RULES={
 'silent-e':['Silent e（魔法 e）','字尾 e 唔讀，但令前面個元音讀返字母名（cap → cape）。通常啱，唔係次次。'],
 'magic-e':['長元音（因為字尾 e）','呢個元音讀返字母名，因為後面有 silent e。'],
 'vowel-team':['Vowel team 元音組合','兩三個字母一齊讀一個音。ee／ai／ay／oa 好可靠；ea／ow／oo 有兩種讀法。'],
 'r-controlled':['r 控制元音','元音後面有 r，個元音會變（car, her, bird, turn, for）。北美要捲舌。'],
 'soft-c':['Soft c','c 喺 e／i／y 前面通常讀 /s/（city, ice）。'],'soft-g':['Soft g','g 喺 e／i／y 前面好多時讀 /dʒ/（page, gym），但有例外（get, give）。'],
 'digraph':['兩個字母一個音','sh, ch, th, ph, ck, ng 等：兩個字母合埋讀一個音。'],'silent':['唔發音字母','呢啲字母唔讀（know, write, light）。'],
 'tion':['-tion／-sion','讀 /ʃən/（station）或者 /ʒən/（vision）。'],'consonant-le':['Consonant + le','字尾 -ble／-tle 等讀「輔音 + əl」（ta-ble）。'],
 'ending-ed':['-ed 三種讀法','清音後 /t/（walked）、濁音後 /d/（called）、t／d 後 /ɪd/（wanted）。'],'ending-s':['-s／-es 讀法','清音後 /s/（cats）、濁音後 /z/（dogs）、s／sh／ch 後 /ɪz/（buses）。'],
 'schwa':['Schwa ə 弱讀','非重讀嘅元音好多時讀輕輕嘅 /ə/，英文最常見嘅音。'],'stress':['重音','粗體嗰個音節讀重啲、長啲；其他音節讀輕。'],
 'shared':['雙寫字母','兩個一樣嘅字母只讀一次。'],'uncertain':['未確定','呢部份對唔到字典讀音，請以整個字嘅讀音為準。'],
 'closed':['Closed 閉音節','元音後面有輔音收尾，通常讀短音（cat, bed）。'],'open':['Open 開音節','元音喺音節尾，通常讀長音（go, me, ba-by）。']};
const TYPE_ZH={closed:'閉音節',open:'開音節','silent-e':'silent e','vowel-team':'元音組合','r-controlled':'r 控制','consonant-le':'輔音+le'};

/* Phonics track: reliable rules first (Johnston 2001), adult Toronto words, continuous blending. Checks: sound (which sound does the chunk make), spell (hear → pick spelling), stress (which syllable is strong). */
const TRACK=[
 {id:'p01',title:'短元音同閉音節',zh:'a e i o u 夾喺輔音中間（閉音節）通常讀短音。',focus:['a','e','i','o','u'],words:['map','bed','fix','stop','bus','cash'],pairs:[['bag','big'],['pen','pan'],['hot','hut']],
  check:[{type:'sound',word:'cash',letters:'a',options:['AE','EH','AA']},{type:'sound',word:'fix',letters:'i',options:['IH','IY','EH']},{type:'sound',word:'stop',letters:'o',options:['AA','OW','AH']},{type:'spell',word:'bus',options:['bus','bas','bos']}]},
 {id:'p02',title:'兩個字母一個音：sh ch th ph ck ng',zh:'兩個字母合埋讀一個音。th 舌尖要伸出嚟（唔係 f／s／d）。',focus:['sh','ch','th','ph','ck','ng'],words:['shop','check','thanks','phone','back','long'],pairs:[['ship','chip'],['think','sink'],['thin','fin']],
  check:[{type:'sound',word:'thanks',letters:'th',options:['TH','F','S']},{type:'sound',word:'phone',letters:'ph',options:['F','P','V']},{type:'sound',word:'shop',letters:'sh',options:['SH','S','CH']},{type:'spell',word:'back',options:['back','bak','bach']}]},
 {id:'p03',title:'輔音串：str、tr、-nd、-st',zh:'廣東話冇輔音串，好易漏一粒或者加「呃」。每粒輔音都要讀，但唔好加元音。',focus:['s','t','r','n','d'],words:['street','train','plan','hand','desk','first'],pairs:[['tree','three'],['play','pay'],['ten','tent']],
  check:[{type:'spell',word:'street',options:['street','steet','seet']},{type:'spell',word:'hand',options:['hand','han','hang']},{type:'spell',word:'desk',options:['desk','dek','des']},{type:'spell',word:'train',options:['train','tain','rain']}]},
 {id:'p04',title:'Silent e：cap → cape',zh:'字尾 e 唔讀，令前面元音讀返字母名（a_e, i_e, o_e, u_e）。好多時啱，但唔係次次（have, give 係例外）。',focus:['a','i','o','u','e'],words:['cake','time','home','cute','late','ride'],pairs:[['cap','cape'],['kit','kite'],['hop','hope']],
  check:[{type:'sound',word:'time',letters:'i',options:['AY','IH','IY']},{type:'sound',word:'home',letters:'o',options:['OW','AA','UW']},{type:'spell',word:'cape',options:['cape','cap','caap']},{type:'spell',word:'kite',options:['kite','kit','keet']}]},
 {id:'p05',title:'開音節：元音喺尾讀長音',zh:'音節喺元音收尾（go, me, ba-by），元音通常讀返字母名。',focus:['a','e','i','o','u'],words:['go','me','hi','baby','paper','open'],pairs:[['me','met'],['go','got'],['hi','hit']],
  check:[{type:'sound',word:'baby',letters:'a',options:['EY','AE','AA']},{type:'sound',word:'open',letters:'o',options:['OW','AA','AH']},{type:'sound',word:'me',letters:'e',options:['IY','EH','EY']},{type:'spell',word:'paper',options:['paper','pepper','papper']}]},
 {id:'p06',title:'可靠嘅元音組合：ee ai ay oa',zh:'兩個元音一齊讀一個長音。ee, ai, ay, oa 差唔多次次都啱。',focus:['ee','ai','ay','oa'],words:['meet','rain','pay','coat','wait','sleep'],pairs:[['met','meet'],['ran','rain'],['cot','coat']],
  check:[{type:'sound',word:'rain',letters:'ai',options:['EY','AE','AY']},{type:'sound',word:'coat',letters:'oa',options:['OW','AA','AW']},{type:'sound',word:'sleep',letters:'ee',options:['IY','EH','IH']},{type:'spell',word:'wait',options:['wait','wet','wate']}]},
 {id:'p07',title:'兩種讀法：ea、oo、ow',zh:'呢啲組合有兩個常見讀法。讀出嚟唔似識嘅字，就試另一個（set for variability）。',focus:['ea','oo','ow'],words:['eat','bread','food','book','snow','now'],pairs:[['eat','bread'],['food','good'],['show','how']],
  check:[{type:'sound',word:'bread',letters:'ea',options:['EH','IY','EY']},{type:'sound',word:'book',letters:'oo',options:['UH','UW','OW']},{type:'sound',word:'now',letters:'ow',options:['AW','OW','AO']},{type:'sound',word:'food',letters:'oo',options:['UW','UH','AH']}]},
 {id:'p08',title:'r 控制元音：ar or er ir ur',zh:'元音後面跟 r 會變音。er, ir, ur 通常讀一樣（her, bird, turn）。北美要捲舌，唔好讀成「呃」。',focus:['ar','or','er','ir','ur'],words:['car','park','short','her','bird','turn'],pairs:[['cat','cart'],['fist','first'],['hut','hurt']],
  check:[{type:'sound',word:'bird',letters:'ir',options:['ER','IH','IY']},{type:'sound',word:'park',letters:'ar',options:['AA R','AE','ER']},{type:'spell',word:'turn',options:['turn','tern','torn']},{type:'sound',word:'short',letters:'or',options:['AO R','ER','OW']}]},
 {id:'p09',title:'Soft c 同 soft g',zh:'c 喺 e／i／y 前面讀 /s/；g 喺 e／i／y 前面好多時讀 /dʒ/（但 get, give 例外）。',focus:['c','g'],words:['city','ice','price','page','gym','large'],pairs:[['cap','city'],['go','gym'],['bag','badge']],
  check:[{type:'sound',word:'city',letters:'c',options:['S','K','CH']},{type:'sound',word:'page',letters:'g',options:['JH','G','ZH']},{type:'sound',word:'price',letters:'c',options:['S','K','Z']},{type:'sound',word:'gym',letters:'g',options:['JH','G','Y']}]},
 {id:'p10',title:'唔發音字母同例外字',zh:'kn, wr, igh, -mb 有字母唔讀。said, one, two 係例外，直接記住就得。',focus:['kn','wr','igh'],words:['know','write','light','listen','said','one'],pairs:[['night','knight'],['right','write'],['no','know']],
  check:[{type:'spell',word:'know',options:['know','no','now']},{type:'spell',word:'write',options:['write','rite','wright']},{type:'sound',word:'light',letters:'igh',options:['AY','IH','IY']},{type:'spell',word:'said',options:['said','sed','sayed']}]},
 {id:'p11',title:'-ed 同 -s 嘅三種讀法',zh:'-ed：清音後 /t/、濁音後 /d/、t／d 後 /ɪd/。-s：/s/、/z/、/ɪz/。字尾要讀出，唔好吞（對聽文法都重要）。',focus:['ed','s','es'],words:['walked','called','wanted','cats','dogs','buses'],pairs:[['walk','walked'],['call','called'],['bus','buses']],
  check:[{type:'sound',word:'walked',letters:'ed',options:['T','D','IH D']},{type:'sound',word:'called',letters:'ed',options:['D','T','IH D']},{type:'sound',word:'wanted',letters:'ed',options:['IH D','T','D']},{type:'sound',word:'buses',letters:'es',options:['IH Z','Z','S']}]},
 {id:'p12',title:'長字：重音、schwa、-tion、-le',zh:'長字有一個音節最重；其他元音好多時讀輕輕嘅 /ə/。-tion 讀 /ʃən/，-ble 讀 /bəl/。',focus:['tion','le'],words:['about','problem','station','table','appointment','Toronto'],pairs:[['station','nation'],['table','able']],
  check:[{type:'stress',word:'appointment'},{type:'stress',word:'about'},{type:'sound',word:'station',letters:'tion',options:['SH AH N','T IH N','S AH N']},{type:'stress',word:'problem'}]}];
const OPT_LABEL={'AA R':['ɑr','car'],'AO R':['ɔr','for'],'IH D':['ɪd','wanted'],'IH Z':['ɪz','buses'],'SH AH N':['ʃən','station'],'T IH N':['tɪn','tin'],'S AH N':['sən','person']};
function optionLabel(key){if(OPT_LABEL[key])return {ipa:OPT_LABEL[key][0],anchor:OPT_LABEL[key][1]};const s=SOUNDS[key];return s?{ipa:s[0],anchor:s[1]}:{ipa:key,anchor:''};}
/* Which phonemes does the chunk with these letters make in this word? (stress-free string) */
function chunkSound(an,letters){if(!an||!an.chunks)return null;const c=an.chunks.find(c=>c.letters===letters&&c.ph.length);return c?c.ph.map(p=>p.p).join(' '):null;}
const REVIEW_GAPS=[1,3,7,21];
function phonicsNext(prog,today){const done=prog||{};const dayNum=d=>Math.round(Date.parse(d+'T12:00:00Z')/864e5);
 for(const l of TRACK){const p=done[l.id];if(p&&dayNum(today)-dayNum(p.date)>=REVIEW_GAPS[Math.min(p.box,REVIEW_GAPS.length-1)]&&p.box<REVIEW_GAPS.length)return {lesson:l,review:true};}
 const next=TRACK.find(l=>!done[l.id]);return next?{lesson:next,review:false}:null;}
function phonicsRecord(prog,id,score,total,today){const out={...(prog||{})},p=out[id];const good=score>=Math.ceil(total*.75);out[id]={date:today,box:p?(good?Math.min(p.box+1,REVIEW_GAPS.length):0):(good?0:0)};if(!p&&good)out[id].box=0;return out;}
return {TRACK,optionLabel,chunkSound,phonicsNext,phonicsRecord,REVIEW_GAPS,SOUNDS,RULES,TYPE_ZH,G,parsePron,lookup,usVariants,phonesOf,align,syllabify,analyze,soundKey,ipaOf,cueOf,IRREG};
});
