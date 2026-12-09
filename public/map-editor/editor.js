'use strict';
const DATA=window.CF_MAP_DATA;
const $=id=>document.getElementById(id),T=16,COLS=20,PCELL=24,PS=1.5;
let placing=false,tsize=1,mpos=null,paintVal=null,sheet,setKey,W=40,H=30,map,sel=0,tool='paint',zoom=2,undo=[],redo=[],painting=false,last=null,drag=null,hut=null,hutSet=new Set(),models={},ov;
const cv=$('map'),cx=cv.getContext('2d'),pv=$('pal'),px=pv.getContext('2d'),gh=$('ghost'),gx=gh.getContext('2d');
const nTiles=()=>DATA.sets[setKey].n;
(function(){const KO={hut:0,helipad:1,bridge:2,island:3,building:4,warehouse:5,tree:6},mir=s=>({k:s.k,n:s.n+' ⇆',w:s.w,h:s.h,t:s.t.map((_,q)=>{const v=s.t[((q/s.w)|0)*s.w+(s.w-1-q%s.w)];return v<0?v:v|512})}),
 rot=s=>{const nt=new Array(s.t.length).fill(-1);s.t.forEach((v,q)=>{const i=q%s.w,j=(q/s.w)|0;nt[i*s.h+(s.h-1-j)]=v<0?v:v|1024});return{k:s.k,n:s.n+' ↻',w:s.h,h:s.w,t:nt}};
 for(const k in DATA.stamps){const o=[];for(const s of DATA.stamps[k]){o.push(s);if(s.k==='hut'||s.k==='island')o.push(mir(s));if(s.k==='bridge')o.push(rot(s))}o.sort((a,b)=>KO[a.k]-KO[b.k]);DATA.stamps[k]=o}})();
const tc={};
function tcv(id,xf){const key=setKey+'_'+id+'_'+xf;let o=tc[key];if(o)return o;o=document.createElement('canvas');o.width=o.height=T;const g=o.getContext('2d');g.imageSmoothingEnabled=false;g.translate(8,8);if(xf&2)g.rotate(Math.PI/2);if(xf&1)g.scale(-1,1);g.translate(-8,-8);g.drawImage(sheet,(id%COLS)*T,((id/COLS)|0)*T,T,T,0,0,T,T);return tc[key]=o}
const dt=(c,t,x,y,s)=>{c.imageSmoothingEnabled=false;const id=t&511,xf=t>>9;if(xf)c.drawImage(tcv(id,xf),x,y,T*s,T*s);else c.drawImage(sheet,(id%COLS)*T,((id/COLS)|0)*T,T,T,x,y,T*s,T*s)};
const hutList=()=>(DATA.stamps[setKey]||[]).concat(CUSTOM[setKey]||[]);
/* ---- Clear ground + structure cut-outs ----------------------------------------------------------------------------
   Each tileset has a few plain base ground tiles (dirt, grass, snow ...). A tile counts as clear ground when (almost)
   all of its pixels use the colours of those base tiles, so roads, water, shores, trees, rocks and structures do not.
   Structures are analysed pixel by pixel: starting at the structure's outer edge, ground-coloured pixels whose
   surroundings look like plain ground (not like the object itself) are flood-filled and become transparent. Placed
   structures therefore lie on top of the map's own ground instead of bringing their own patch of dirt/snow/grass. */
const GROUND={des:{b:[0],t:.97},jun0:{b:[124,0],t:.9},jun1:{b:[124,0],t:.9},ice:{b:[0,20],t:.97},mor:{b:[0,60],t:.97,x:[295,344]},int:{b:[4],t:.97}};
const sets={};
const lum=c=>.3*(c>>16&255)+.59*(c>>8&255)+.11*(c&255);
const rgbAt=(d,i)=>d[4*i+3]<128?-1:d[4*i]<<16|d[4*i+1]<<8|d[4*i+2];
function tilePx(d,w,id){const a=new Int32Array(T*T),X=(id%COLS)*T,Y=((id/COLS)|0)*T;for(let y=0;y<T;y++)for(let x=0;x<T;x++)a[y*T+x]=rgbAt(d,(Y+y)*w+X+x);return a}
function prepSet(k){if(sets[k])return sets[k];
 const c=document.createElement('canvas');c.width=sheet.width;c.height=sheet.height;const g=c.getContext('2d');g.drawImage(sheet,0,0);const d=g.getImageData(0,0,c.width,c.height).data;
 const cfg=GROUND[k]||{b:[0],t:.97},hide=new Set(DATA.hide[k]||[]),ex=new Set(cfg.x||[]),base=new Set();
 for(const b of cfg.b)for(const v of tilePx(d,c.width,b))base.add(v);
 const clear=new Set(),hist=new Map();let ls=0,ln=0,tot=0;
 for(let id=0;id<DATA.sets[k].n;id++){if(hide.has(id)||ex.has(id))continue;const p=tilePx(d,c.width,id);let n=0;for(const v of p)if(base.has(v))n++;
  if(n/(T*T)>=cfg.t){clear.add(id);for(const v of p){hist.set(v,(hist.get(v)||0)+1);tot++;if(base.has(v)){ls+=lum(v);ln++}}}}
 const rare=[...base].filter(v=>(hist.get(v)||0)/tot<.1);
 return sets[k]={clear,base,rare,gl:ln?ls/ln:0}}
const isClear=v=>sets[setKey].clear.has(v&511);
/* Per stamp cell: null = draw the whole tile, 0 = nothing of the object here, Uint8Array(256) = 1 where the object is kept. */
function cutStamp(s){const G=sets[setKey],W=s.w*T,H=s.h*T,c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d');drawHut(g,s,0,0,1);
 const d=g.getImageData(0,0,W,H).data,col=new Int32Array(W*H),mat=new Uint8Array(W*H);for(let i=0;i<W*H;i++)col[i]=rgbAt(d,i);
 if(s.k!=='bridge'&&s.k!=='island'){ // bridges and islands belong to the water/chasm around them, so they stay whole
  const isM=i=>col[i]>=0&&G.base.has(col[i]),WIN=4,okC=new Int8Array(W*H);
  const ok=i=>{if(okC[i])return okC[i]>0;const x=i%W,y=(i/W)|0,rc=new Map();let n=0,nm=0,ls=0,lc=0;
   for(let dy=-WIN;dy<=WIN;dy++){const Y=y+dy;if(Y<0||Y>=H)continue;for(let dx=-WIN;dx<=WIN;dx++){const X=x+dx;if(X<0||X>=W)continue;const v=col[Y*W+X];if(v<0)continue;n++;
    if(!G.base.has(v))nm++;else{ls+=lum(v);lc++;rc.set(v,(rc.get(v)||0)+1)}}}
   let r=nm/n<=.3&&(lc?ls/lc:0)<=G.gl+12;if(r)for(const q of G.rare)if((rc.get(q)||0)/n>.45){r=false;break}
   okC[i]=r?1:-1;return r};
  const nb=i=>{const x=i%W,y=(i/W)|0;return[x>0?i-1:-1,x<W-1?i+1:-1,y>0?i-W:-1,y<H-1?i+W:-1]},st=[];
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=y*W+x;if(col[i]<0)continue;
   const edge=x===0||y===0||x===W-1||y===H-1||col[i-1]<0||col[i+1]<0||col[i-W]<0||col[i+W]<0;if(edge&&isM(i)&&ok(i)){mat[i]=1;st.push(i)}}
  while(st.length){const i=st.pop();for(const j of nb(i))if(j>=0&&!mat[j]&&isM(j)&&ok(j)){mat[j]=1;st.push(j)}}
  let fr=[];for(let i=0;i<W*H;i++)if(mat[i])fr.push(i);
  for(let r=0;r<3;r++){const nf=[];for(const i of fr)for(const j of nb(i))if(j>=0&&!mat[j]&&isM(j)){mat[j]=1;nf.push(j)}fr=nf}} // clean the last ground pixels off the outline
 return s.t.map((t,q)=>{if(t<0)return null;const bx=(q%s.w)*T,by=((q/s.w)|0)*T,m=new Uint8Array(T*T);let keep=0;
  for(let y=0;y<T;y++)for(let x=0;x<T;x++)if(!mat[(by+y)*W+bx+x]){m[y*T+x]=1;keep++}
  return keep===T*T?null:keep===0?0:m})}
const cuts=s=>s.m||(s.m=cutStamp(s));
/* Overlay layer: a cell can hold one partly transparent structure tile drawn over its ground tile. */
const OVL=[],ovIdx=new Map(),oc={};
function ovlId(t,m){let a=ovIdx.get(m);if(!a){a=new Map();ovIdx.set(m,a)}let i=a.get(t);if(i===undefined){i=OVL.length;OVL.push({t,m});a.set(t,i)}return i}
function ovCanvas(i){const key=setKey+'_'+i;let o=oc[key];if(o)return o;const e=OVL[i];o=document.createElement('canvas');o.width=o.height=T;const g=o.getContext('2d');dt(g,e.t,0,0,1);
 const d=g.getImageData(0,0,T,T);for(let p=0;p<T*T;p++)if(!e.m[p])d.data[4*p+3]=0;g.putImageData(d,0,0);return oc[key]=o}
const dov=(c,i,x,y,s)=>{c.imageSmoothingEnabled=false;c.drawImage(ovCanvas(i),x,y,T*s,T*s)};
function drawCut(c,s,x,y,sc){if(s.k==='custom'){s.t.forEach((t,q)=>{if(t<0)return;const X=x+(q%s.w)*T*sc,Y=y+((q/s.w)|0)*T*sc,e=s.om[q];dt(c,t,X,Y,sc);if(e)dov(c,ovlId(e[0],e[1]),X,Y,sc)});return}const m=cuts(s);s.t.forEach((t,q)=>{if(t<0||m[q]===0)return;const X=x+(q%s.w)*T*sc,Y=y+((q/s.w)|0)*T*sc;m[q]===null?dt(c,t,X,Y,sc):dov(c,ovlId(t,m[q]),X,Y,sc)})}
/* ---- Unsaved work: reported to the surrounding app (which warns before the tab closes) */
let dirty=false;const framed=window.parent!==window;
function setDirty(v){if(dirty===v)return;dirty=v;if(framed)parent.postMessage({type:'cf-map-dirty',dirty:v},location.origin)}
addEventListener('beforeunload',e=>{if(!framed&&dirty){e.preventDefault();e.returnValue=''}});
let flashT=0;function flash(msg,warn=true){const h=$('hint');h.textContent=msg;h.classList.toggle('warn',warn);clearTimeout(flashT);flashT=setTimeout(()=>{h.classList.remove('warn');setHint()},4000)}
const HUT_BAD='Huts and cabins can only go on clear ground – not on roads, water, trees or other structures (hold Shift to place anyway)';

function loadSet(k){return new Promise(r=>{const im=new Image();im.onload=()=>{sheet=im;setKey=k;$('setSel').value=k;hutSet=new Set(DATA.hide[k]||[]);palS.clear();palOp=null;prepSet(k);r()};im.src=DATA.sets[k].png})}
function drawHut(c,s,x,y,sc){s.t.forEach((t,q)=>{if(t>=0)dt(c,t,x+(q%s.w)*T*sc,y+((q/s.w)|0)*T*sc,sc)})}
function drawPal(){const n=nTiles();pv.width=COLS*PCELL;pv.height=Math.ceil(n/COLS)*PCELL;px.fillStyle='#202020';px.fillRect(0,0,pv.width,pv.height);
 for(let i=0;i<n;i++)if(!hutSet.has(i))dt(px,i,(i%COLS)*PCELL,((i/COLS)|0)*PCELL,PS);
 if(hut===null){const x=(sel%COLS)*PCELL,y=((sel/COLS)|0)*PCELL;px.lineWidth=2;px.strokeStyle='#fff';px.strokeRect(x+1,y+1,PCELL-2,PCELL-2);px.strokeStyle='#e00';px.strokeRect(x+3,y+3,PCELL-6,PCELL-6)}
 drawPalSel();
 $('selInfo').textContent=palS.size||palOp?`· ${palCells().size} tiles selected`:hut===null?'· selected #'+sel:'· structure selected';if(placing)drawOv()}
let hR=[];const IH=108;
function drawHuts(){const l=hutList(),hx=hv.getContext('2d'),MW=496,it=[];let x=4,y=2;hR=[];
 for(const s of l){const sc=Math.min(2,88/(s.h*T),104/(s.w*T)),cw=Math.max(Math.ceil(s.w*T*sc),64)+10;
  if(x+cw>MW&&x>4){x=4;y+=IH}it.push([s,sc,x,y,cw]);hR.push([x,y,cw,IH]);x+=cw}
 hv.width=MW;hv.height=l.length?y+IH+4:1;
 $('hnote').textContent=l.length?'':'No structures in this tileset.';
 hx.font='10px system-ui';
 it.forEach(([s,sc,x,y,cw])=>{drawCut(hx,s,x+2,y+2,sc);hx.fillStyle=s.k==='custom'?'#e0bd5c':'#999';hx.fillText((s.k==='custom'?'★ ':'')+s.n,x+2,y+IH-6,cw-6);if(hut===s){hx.lineWidth=3;hx.strokeStyle='#e00';hx.strokeRect(x,y,cw-6,IH-4)}})}
function cell(i){const s=T*zoom,x=(i%W)*s,y=((i/W)|0)*s;dt(cx,map[i],x,y,zoom);if(ov[i]>=0)dov(cx,ov[i],x,y,zoom);
 if($('grid').checked){cx.strokeStyle='rgba(255,255,255,.18)';cx.lineWidth=1;cx.strokeRect(x+.5,y+.5,s-1,s-1)}}
function redraw(){cv.width=W*T*zoom;cv.height=H*T*zoom;for(let i=0;i<W*H;i++)cell(i);$('w').value=W;$('h').value=H;drawOv()}
const tv=$('txt2'),tx=tv.getContext('2d');
const FONT={A:[14,17,17,31,17,17,17],B:[30,17,17,30,17,17,30],C:[14,17,16,16,16,17,14],D:[30,17,17,17,17,17,30],E:[31,16,16,30,16,16,31],F:[31,16,16,30,16,16,16],G:[14,17,16,23,17,17,15],H:[17,17,17,31,17,17,17],I:[14,4,4,4,4,4,14],J:[7,2,2,2,2,18,12],K:[17,18,20,24,20,18,17],L:[16,16,16,16,16,16,31],M:[17,27,21,21,17,17,17],N:[17,25,21,19,17,17,17],O:[14,17,17,17,17,17,14],P:[30,17,17,30,16,16,16],Q:[14,17,17,17,21,18,13],R:[30,17,17,30,20,18,17],S:[15,16,16,14,1,1,30],T:[31,4,4,4,4,4,4],U:[17,17,17,17,17,17,14],V:[17,17,17,17,17,10,4],W:[17,17,17,21,21,27,17],X:[17,17,10,4,10,17,17],Y:[17,17,10,4,4,4,4],Z:[31,1,2,4,8,16,31],
0:[14,17,19,21,25,17,14],1:[4,12,4,4,4,4,14],2:[14,17,1,2,4,8,31],3:[30,1,1,14,1,1,30],4:[2,6,10,18,31,2,2],5:[31,16,30,1,1,17,14],6:[6,8,16,30,17,17,14],7:[31,1,2,4,8,8,8],8:[14,17,17,14,17,17,14],9:[14,17,17,15,1,2,12],
'.':[0,0,0,0,0,12,12],',':[0,0,0,0,12,4,8],'!':[4,4,4,4,4,0,4],'?':[14,17,1,2,4,0,4],'-':[0,0,0,31,0,0,0],':':[0,12,12,0,12,12,0],"'":[4,4,8,0,0,0,0]};
function textStamp(str,s){let x=0;const cells=[];
 for(const ch of str.toUpperCase()){if(ch===' '){x+=4;continue}const g=FONT[ch]||FONT['?'];
  for(let r=0;r<7;r++)for(let c=0;c<5;c++)if(g[r]>>(4-c)&1)for(let dy=0;dy<s;dy++)for(let dx=0;dx<s;dx++)cells.push([(x+c)*s+dx,r*s+dy]);x+=6}
 const w=Math.max(1,x-1)*s,h=7*s,tl=new Array(w*h).fill(-1);for(const [cx_,cy] of cells)if(cx_<w)tl[cy*w+cx_]=sel;return{w,h,t:tl}}
function drawOv(){tv.width=cv.width;tv.height=cv.height;drawSel();if(!placing||!mpos)return;const s=textStamp($('txt').value,tsize),ox=mpos.x-((s.w/2)|0),oy=mpos.y-((s.h/2)|0);
 tx.globalAlpha=.75;s.t.forEach((v,q)=>{if(v>=0)dt(tx,v,(ox+q%s.w)*T*zoom,(oy+((q/s.w)|0))*T*zoom,zoom)});tx.globalAlpha=1}
const HINT='Left-click paints · right-click erases · middle-click (or Pick) copies a tile · Ctrl+click selects tiles · Shift+drag selects an area · drag a selection to move it · right-click a selection to add it to Structures · huts go on clear ground only (Shift+click forces)';
function setHint(){$('hint').textContent=placing?'Click the map to place the text (built from the selected tile – pick another tile any time) · right-click = double size / back to normal · Esc cancels':HINT;cv.style.cursor=placing?'copy':'crosshair'}
const snap=()=>({W,H,m:map.slice(),o:ov.slice()});
function push(){undo.push(snap());if(undo.length>60)undo.shift();redo=[];setDirty(true)}
function restore(s){W=s.W;H=s.H;map=s.m.slice();ov=s.o.slice();selOp=null;selS.clear();setDirty(true);redraw()}
function cellAt(e){const r=cv.getBoundingClientRect();if(e.clientX<r.left||e.clientX>=r.right||e.clientY<r.top||e.clientY>=r.bottom)return null;
 const x=Math.floor((e.clientX-r.left)*cv.width/r.width/(T*zoom)),y=Math.floor((e.clientY-r.top)*cv.height/r.height/(T*zoom));return{x,y,i:y*W+x}}
function setCell(i,t){if(map[i]!==t||ov[i]>=0){map[i]=t;ov[i]=-1;cell(i)}}
function line(a,b,f){let x=a.x,y=a.y;const dx=Math.abs(b.x-x),dy=-Math.abs(b.y-y),sx=x<b.x?1:-1,sy=y<b.y?1:-1;let e=dx+dy;
 for(;;){f(y*W+x);if(x===b.x&&y===b.y)break;const e2=2*e;if(e2>=dy){e+=dy;x+=sx}if(e2<=dx){e+=dx;y+=sy}}}
function flood(c,t){const o=map[c.i];if(o===t)return;const st=[c.i];
 while(st.length){const i=st.pop();if(map[i]!==o)continue;map[i]=t;ov[i]=-1;const x=i%W,y=(i/W)|0;
  if(x>0)st.push(i-1);if(x<W-1)st.push(i+1);if(y>0)st.push(i-W);if(y<H-1)st.push(i+W)}redraw()}
function pick(c){sel=map[c.i]&511;hut=null;drawPal();drawHuts()}
cv.addEventListener('contextmenu',e=>e.preventDefault());
cv.addEventListener('pointerdown',e=>{
 if(placing){if(e.button===2){tsize=tsize===1?2:1;drawOv()}else if(e.button===0){const c=cellAt(e);if(c){push();stamp(c,textStamp($('txt').value,tsize));placing=false;drawOv();setHint()}}return}
  const c=cellAt(e);if(!c)return;
 if(selDown(e,c))return;
 if(e.button===1||(tool==='pick'&&e.button===0)){e.preventDefault();pick(c);return}
 if(e.button===0&&hut!==null&&tool==='paint'){tryStamp(c,hut,e.shiftKey);return}
 push();
 if(e.button===2)paintVal=ground();
 else{if(tool==='fill'){flood(c,sel);return}paintVal=sel}
 last=c;cv.setPointerCapture(e.pointerId);setCell(c.i,paintVal)});
cv.addEventListener('pointermove',e=>{if(placing){mpos=cellAt(e);drawOv()}if(selOp){selMove(e);return}const c=cellAt(e);if(!c)return;
 cv.style.cursor=placing?'copy':selS.has(c.i)?'move':'crosshair';
 $('pos').textContent=`x ${c.x}  y ${c.y}  tile #${map[c.i]&511}`;
 if(paintVal!==null){line(last,c,i=>setCell(i,paintVal));last=c}});
cv.addEventListener('pointerup',()=>{paintVal=null;selUp()});
cv.addEventListener('pointercancel',()=>{paintVal=null;if(selOp){selOp=null;drawOv()}});
cv.addEventListener('pointerleave',()=>{if(placing){mpos=null;drawOv()}});
const hv=$('huts');
function startDrag(e,a,id){const sw=(a?a.w:1)*T*zoom,sh=(a?a.h:1)*T*zoom;gh.width=sw;gh.height=sh;gh.dataset.w=sw;gh.dataset.h=sh;gx.clearRect(0,0,sw,sh);a?drawCut(gx,a,0,0,zoom):dt(gx,id,0,0,zoom);gh.classList.remove('bad');gh.style.display='block';drag={a,id};mg(e);e.preventDefault()}
const mg=e=>{gh.style.left=e.clientX-gh.dataset.w/2+'px';gh.style.top=e.clientY-gh.dataset.h/2+'px'};
pv.addEventListener('contextmenu',e=>e.preventDefault());
pv.addEventListener('pointerdown',e=>{const r=pv.getBoundingClientRect(),k=Math.floor((e.clientX-r.left)*pv.width/r.width/PCELL),l=Math.floor((e.clientY-r.top)*pv.height/r.height/PCELL),id=l*COLS+k;
 if(k<0||k>=COLS||l<0)return;if(palDown(e,{x:k,y:l,i:id}))return;
 if(id>=nTiles()||hutSet.has(id))return;sel=id;hut=null;drawPal();drawHuts();startDrag(e,null,id)});
pv.addEventListener('pointermove',e=>{if(palOp)palMove(e)});
pv.addEventListener('pointerup',palUp);
pv.addEventListener('pointercancel',()=>{if(palOp){palOp=null;drawPal()}});
hv.addEventListener('contextmenu',e=>e.preventDefault());
hv.addEventListener('pointerdown',e=>{const r=hv.getBoundingClientRect(),x=(e.clientX-r.left)*hv.width/r.width,y=(e.clientY-r.top)*hv.height/r.height,l=hutList(),i=hR.findIndex(q=>x>=q[0]&&x<q[0]+q[2]&&y>=q[1]&&y<q[1]+q[3]);if(i<0)return;
 const s=l[i];if(e.button===2){if(s.k==='custom'){hut=s;drawPal();drawHuts();showCtx(e.clientX,e.clientY,[[`Delete structure “${s.n}”`,()=>deleteCustom(s)]])}else flash(BUILTIN_DEL);return}
 if(e.button!==0)return;hut=s;drawPal();drawHuts();startDrag(e,s,null)});
addEventListener('pointermove',e=>{if(!drag)return;mg(e);if(drag.a){const c=cellAt(e),o=c&&origin(c,drag.a);gh.classList.toggle('bad',!!o&&!e.shiftKey&&!hutOK(drag.a,o.x,o.y))}});
addEventListener('pointerup',e=>{if(!drag)return;gh.style.display='none';const c=cellAt(e);if(c){if(drag.a!==null)tryStamp(c,drag.a,e.shiftKey);else{push();setCell(c.i,drag.id)}}drag=null});
const origin=(c,s)=>({x:c.x-((s.w/2)|0),y:c.y-((s.h/2)|0)});
/* Writes a stamp: whole tiles replace the ground, cut-out tiles go to the overlay layer above the existing ground. */
function placeAt(s,x0,y0,draw){if(s.k==='custom'){s.t.forEach((t,q)=>{const x=x0+q%s.w,y=y0+((q/s.w)|0);if(t<0||x<0||y<0||x>=W||y>=H)return;const i=y*W+x,e=s.om[q];map[i]=t;ov[i]=e?ovlId(e[0],e[1]):-1;if(draw)cell(i)});return}
 const m=s.k?cuts(s):null;s.t.forEach((t,q)=>{const x=x0+q%s.w,y=y0+((q/s.w)|0);if(t<0||x<0||y<0||x>=W||y>=H)return;
 const mk=m?m[q]:null;if(mk===0)return;const i=y*W+x;if(mk===null){map[i]=t;ov[i]=-1}else ov[i]=ovlId(t,mk);if(draw)cell(i)})}
function stamp(c,s){const o=origin(c,s);placeAt(s,o.x,o.y,true)}
/* Huts/cabins: every cell the hut covers must be clear ground without another structure on it. */
function hutOK(s,x0,y0){if(s.k!=='hut')return true;const m=cuts(s);
 for(let q=0;q<s.t.length;q++){if(s.t[q]<0||m[q]===0)continue;const x=x0+q%s.w,y=y0+((q/s.w)|0);if(x<0||y<0||x>=W||y>=H)return false;const i=y*W+x;if(!isClear(map[i])||ov[i]>=0)return false}return true}
function tryStamp(c,s,force){const o=origin(c,s);if(!force&&!hutOK(s,o.x,o.y)){flash(HUT_BAD);return}push();placeAt(s,o.x,o.y,true)}
function resize(w,h){push();const m=new Uint16Array(w*h).fill(sel),o=new Int32Array(w*h).fill(-1);for(let y=0;y<Math.min(h,H);y++)for(let x=0;x<Math.min(w,W);x++){m[y*w+x]=map[y*W+x];o[y*w+x]=ov[y*W+x]}W=w;H=h;map=m;ov=o;selS.clear();redraw()}
const clamp=v=>Math.max(5,Math.min(200,+v||5));
$('resize').onclick=()=>resize(clamp($('w').value),clamp($('h').value));
$('fillAll').onclick=()=>{push();map.fill(sel);ov.fill(-1);redraw()};
for(const [id,t] of [['tPaint','paint'],['tFill','fill'],['tPick','pick']])$(id).onclick=()=>{tool=t;for(const b of ['tPaint','tFill','tPick'])$(b).classList.toggle('on',b===id)};
$('zoom').onchange=e=>{zoom=+e.target.value;redraw()};$('grid').onchange=redraw;
$('undo').onclick=()=>{if(undo.length){redo.push(snap());restore(undo.pop())}};
$('redo').onclick=()=>{if(redo.length){undo.push(snap());restore(redo.pop())}};
addEventListener('keydown',e=>{if(dlgOpen())return;
 if(e.key==='Escape'){if(!$('ctx').hidden){hideCtx();return}if(selOp&&selOp.k==='move'){selOp=null;drawOv();return}if(placing){placing=false;drawOv();setHint();return}if(selS.size){clearSel();return}if(palS.size){clearPalSel();return}}
 if(e.target.tagName==='INPUT'||e.target.tagName==='SELECT')return;
 if(e.key==='Delete'&&hut!==null){e.preventDefault();if(hut.k==='custom')confirmDelete(hut);else flash(BUILTIN_DEL);return}
 if(!(e.ctrlKey||e.metaKey))return;if(e.key==='z'){e.preventDefault();$((e.shiftKey)?'redo':'undo').click()}else if(e.key==='y'){e.preventDefault();$('redo').click()}});
$('setSel').onchange=async e=>{await loadSet(e.target.value);sel=Math.min(sel,nTiles()-1);hut=null;drawPal();drawHuts();redraw()};
$('mapSel').onchange=async e=>{const m=DATA.maps[e.target.value];if(m===undefined)return;await loadSet(m.set);const b=atob(m.d),u=new Uint16Array(m.w*m.h);
 for(let i=0;i<u.length;i++)u[i]=b.charCodeAt(2*i)|b.charCodeAt(2*i+1)<<8;push();W=m.w;H=m.h;map=u;ov=new Int32Array(W*H).fill(-1);selS.clear();hut=null;drawPal();drawHuts();redraw()};
$('export').onclick=()=>{const o=document.createElement('canvas');o.width=W*T;o.height=H*T;const c=o.getContext('2d');
 for(let i=0;i<W*H;i++){dt(c,map[i],(i%W)*T,((i/W)|0)*T,1);if(ov[i]>=0)dov(c,ov[i],(i%W)*T,((i/W)|0)*T,1)}const u=o.toDataURL('image/png');$('exImg').src=u;$('dl').href=u;$('ov').style.display='flex'};

/* ---- Map selection: Ctrl+click/drag toggles single tiles, Shift+drag selects a rectangle (Ctrl+Shift adds to it),
   dragging a selected tile moves the whole selection (the vacated cells become plain ground). */
let selS=new Set(),selOp=null;
const BUILTIN_DEL='Only custom structures (★) can be deleted – built-in structures stay';
function clearSel(){selS.clear();drawOv()}
function cellRaw(e){const r=cv.getBoundingClientRect();return{x:Math.floor((e.clientX-r.left)*cv.width/r.width/(T*zoom)),y:Math.floor((e.clientY-r.top)*cv.height/r.height/(T*zoom))}}
function cellIn(e){const p=cellRaw(e),x=Math.max(0,Math.min(W-1,p.x)),y=Math.max(0,Math.min(H-1,p.y));return{x,y,i:y*W+x}}
const rectCells=(a,b)=>{const o=[];for(let y=Math.min(a.y,b.y);y<=Math.max(a.y,b.y);y++)for(let x=Math.min(a.x,b.x);x<=Math.max(a.x,b.x);x++)o.push(y*W+x);return o};
function selDown(e,c){const ctrl=e.ctrlKey||e.metaKey;
 if(e.button===0&&e.shiftKey){selOp={k:'rect',a:c,b:c,add:ctrl};cv.setPointerCapture(e.pointerId);drawOv();return true}
 if(e.button===0&&ctrl){const add=!selS.has(c.i);selOp={k:'ctrl',add,last:c};add?selS.add(c.i):selS.delete(c.i);cv.setPointerCapture(e.pointerId);drawOv();return true}
 if(e.button===2&&selS.size){showCtx(e.clientX,e.clientY,[['Add to Structures',()=>askStructureName(false)],['Clear selection',clearSel]]);return true}
 if(e.button===0&&selS.size){if(selS.has(c.i)){selOp={k:'move',start:c,dx:0,dy:0};cv.setPointerCapture(e.pointerId);cv.style.cursor='grabbing'}else clearSel();return true}
 return false}
function selMove(e){const o=selOp;
 if(o.k==='move'){const p=cellRaw(e),dx=p.x-o.start.x,dy=p.y-o.start.y;if(dx!==o.dx||dy!==o.dy){o.dx=dx;o.dy=dy;drawOv()}return}
 const c=cellIn(e);$('pos').textContent=`x ${c.x}  y ${c.y}  tile #${map[c.i]&511}`;
 if(o.k==='rect'){if(c.i!==o.b.i){o.b=c;drawOv()}}
 else{line(o.last,c,i=>o.add?selS.add(i):selS.delete(i));o.last=c;drawOv()}}
function selUp(){const o=selOp;if(!o)return;selOp=null;
 if(o.k==='rect'){if(o.a.i===o.b.i&&hut!==null&&!o.add){drawOv();tryStamp(o.a,hut,true);return} // Shift+click with a structure = place anyway
  if(!o.add)selS.clear();for(const i of rectCells(o.a,o.b))selS.add(i);
  flash(`Selected ${Math.abs(o.b.x-o.a.x)+1}×${Math.abs(o.b.y-o.a.y)+1} tiles from x ${Math.min(o.a.x,o.b.x)} y ${Math.min(o.a.y,o.b.y)} to x ${Math.max(o.a.x,o.b.x)} y ${Math.max(o.a.y,o.b.y)} · drag it to move · right-click for more`,false)}
 else if(o.k==='move'){cv.style.cursor='move';if(o.dx||o.dy){moveSel(o.dx,o.dy);return}}
 drawOv()}
function moveSel(dx,dy){push();const g=ground(),src=[...selS].map(i=>[i,map[i],ov[i]]),n=new Set();let lost=0;
 for(const [i] of src){map[i]=g;ov[i]=-1}
 for(const [i,t,o] of src){const x=i%W+dx,y=((i/W)|0)+dy;if(x<0||y<0||x>=W||y>=H){lost++;continue}const j=y*W+x;map[j]=t;ov[j]=o;n.add(j)}
 selS=n;redraw();if(lost)flash(`${lost} tile${lost>1?'s':''} moved off the map edge and ${lost>1?'were':'was'} dropped`)}
function drawSel(){const o=selOp,s=T*zoom;let cells=selS,dx=0,dy=0;
 if(o&&o.k==='rect'){cells=new Set(o.add?selS:[]);for(const i of rectCells(o.a,o.b))cells.add(i)}
 if(o&&o.k==='move'){dx=o.dx;dy=o.dy}
 if(!cells.size)return;const has=(x,y)=>x>=0&&y>=0&&x<W&&y<H&&cells.has(y*W+x);
 if(dx||dy){tx.globalAlpha=.9;for(const i of cells){const x=i%W+dx,y=((i/W)|0)+dy;if(x<0||y<0||x>=W||y>=H)continue;dt(tx,map[i],x*s,y*s,zoom);if(ov[i]>=0)dov(tx,ov[i],x*s,y*s,zoom)}tx.globalAlpha=1}
 tx.fillStyle='rgba(255,214,80,.22)';tx.strokeStyle='#ffd650';tx.lineWidth=2;tx.beginPath();
 for(const i of cells){const cx_=i%W,cy=(i/W)|0,x=(cx_+dx)*s,y=(cy+dy)*s;tx.fillRect(x,y,s,s);
  if(!has(cx_-1,cy)){tx.moveTo(x+1,y);tx.lineTo(x+1,y+s)}if(!has(cx_+1,cy)){tx.moveTo(x+s-1,y);tx.lineTo(x+s-1,y+s)}
  if(!has(cx_,cy-1)){tx.moveTo(x,y+1);tx.lineTo(x+s,y+1)}if(!has(cx_,cy+1)){tx.moveTo(x,y+s-1);tx.lineTo(x+s,y+s-1)}}
 tx.stroke()}
/* ---- Custom structures: built from a map selection, kept per tileset in localStorage. Cells keep their ground tile and
   any overlay (cut-out structure) tile; unselected cells inside the bounding box stay empty (-1). */
const CKEY='cf-map-custom-structures',CUSTOM={},maskC=new Map();
const maskStr=m=>{let s='';for(let p=0;p<T*T;p++)s+=m[p]?'1':'0';return s};
function maskOf(s){let m=maskC.get(s);if(!m){m=new Uint8Array(T*T);for(let p=0;p<T*T;p++)m[p]=s.charCodeAt(p)===49?1:0;maskC.set(s,m)}return m}
function hydrate(d){return{k:'custom',n:d.n,w:d.w,h:d.h,t:d.t,o:d.o,om:d.o.map(e=>e?[e[0],maskOf(e[1])]:null)}}
const validCustom=(d,k)=>{const n=DATA.sets[k].n,ok=v=>Number.isInteger(v)&&v>=-1&&v<n;return!!d&&typeof d.n==='string'&&d.n.trim()&&Number.isInteger(d.w)&&Number.isInteger(d.h)&&d.w>0&&d.h>0&&Array.isArray(d.t)&&d.t.length===d.w*d.h
 &&d.t.every(ok)&&Array.isArray(d.o)&&d.o.length===d.t.length
 &&d.o.every(e=>e===null||(Array.isArray(e)&&ok(e[0])&&e[0]>=0&&typeof e[1]==='string'&&e[1].length===T*T&&/^[01]*$/.test(e[1])))};
function loadCustom(){try{const j=JSON.parse(localStorage.getItem(CKEY)||'{}');for(const k in j)if(DATA.sets[k]&&Array.isArray(j[k]))
  CUSTOM[k]=j[k].filter(d=>validCustom(d,k)).map(hydrate)}catch{}}
const customJSON=()=>{const j={};for(const k in CUSTOM)if(CUSTOM[k].length)j[k]=CUSTOM[k].map(s=>({n:s.n,w:s.w,h:s.h,t:s.t,o:s.o}));return j};
function saveCustom(){
 try{localStorage.setItem(CKEY,JSON.stringify(customJSON()));return true}catch{flash('Could not save custom structures – browser storage is full or blocked');return false}}
/* Export/import as a .json file: {format:'cf-map-custom-structures',version:1,sets:{<tileset>:[structure…]}}. A bare
   tileset→list object (the localStorage value) is accepted too. Imports are merged: identical structures already present are skipped,
   clashing names get a " (2)" suffix. */
const CFMT='cf-map-custom-structures';
function exportCustom(){const sets=customJSON(),n=Object.values(sets).reduce((a,l)=>a+l.length,0);
 if(!n){flash('There are no custom structures to export yet – select tiles, right-click and choose Add to Structures');return}
 const b=new Blob([JSON.stringify({format:CFMT,version:1,sets},null,1)],{type:'application/json'}),u=URL.createObjectURL(b),a=document.createElement('a');
 a.href=u;a.download='custom-structures.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1e4);
 flash(`Exported ${n} custom structure${n>1?'s':''} to custom-structures.json`,false)}
function importCustom(text){let j;try{j=JSON.parse(text)}catch{flash('Could not import – the file is not valid JSON');return}
 const sets=j&&j.format===CFMT?j.sets:j;
 if(!sets||typeof sets!=='object'||Array.isArray(sets)){flash('Could not import – this is not a custom structures file');return}
 const taken=new Set();for(const k in DATA.stamps)for(const s of DATA.stamps[k])taken.add(s.n.toLowerCase());for(const k in CUSTOM)for(const s of CUSTOM[k])taken.add(s.n.toLowerCase());
 const before={};for(const k in CUSTOM)before[k]=CUSTOM[k].slice();let added=0,renamed=0,bad=0,same=0;
 for(const k in sets){if(!DATA.sets[k]||!Array.isArray(sets[k])){bad+=Array.isArray(sets[k])?sets[k].length:1;continue}
  for(const d of sets[k]){if(!validCustom(d,k)){bad++;continue}
   const sig=JSON.stringify([d.w,d.h,d.t,d.o]);if((CUSTOM[k]||[]).some(s=>JSON.stringify([s.w,s.h,s.t,s.o])===sig)){same++;continue}
   const base=normName(d.n);let n=base,i=2;while(taken.has(n.toLowerCase()))n=`${base} (${i++})`;if(n!==base)renamed++;taken.add(n.toLowerCase());
   (CUSTOM[k]||(CUSTOM[k]=[])).push(hydrate({n,w:d.w,h:d.h,t:d.t,o:d.o}));added++}}
 if(!added){flash(same?`Nothing new to import – ${same} structure${same>1?'s are':' is'} already in your Structures${bad?` · ${bad} invalid skipped`:''}`:bad?`Could not import – no valid structures found (${bad} skipped)`:'The file contains no custom structures');return}
 if(!saveCustom()){for(const k in CUSTOM)CUSTOM[k]=before[k]||[];return}
 drawHuts();flash(`Imported ${added} custom structure${added>1?'s':''}${renamed?` · ${renamed} renamed to avoid duplicate names`:''}${same?` · ${same} already present`:''}${bad?` · ${bad} invalid skipped`:''}`,false)}
const normName=v=>v.replace(/\s+/g,' ').trim();
function nameError(v){if(!v)return'Enter a name for the structure';const l=v.toLowerCase(),taken=[...hutList()];for(const k in CUSTOM)if(k!==setKey)taken.push(...CUSTOM[k]);
 return taken.some(s=>s.n.toLowerCase()===l)?`A structure called “${v}” already exists – choose another name`:''}
/* Lays out selected cells (indices into a grid `gw` wide) in their bounding box; `cellOf` gives [tile, overlay|null]. */
function boxOf(cells,gw,cellOf){let x0=1e9,y0=1e9,x1=-1,y1=-1;for(const i of cells){const x=i%gw,y=(i/gw)|0;x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y)}
 const w=x1-x0+1,h=y1-y0+1,t=new Array(w*h).fill(-1),o=new Array(w*h).fill(null);
 for(const i of cells){const q=(((i/gw)|0)-y0)*w+(i%gw-x0),[tt,oo]=cellOf(i);t[q]=tt;o[q]=oo}return{w,h,t,o}}
const mapBox=()=>boxOf(selS,W,i=>{if(ov[i]<0)return[map[i],null];const e=OVL[ov[i]];return[map[i],[e.t,maskStr(e.m)]]});
const palBox=()=>boxOf(palS,COLS,i=>[i,null]);
function askStructureName(fromPal){const n=fromPal?palS.size:selS.size;if(!n)return;
 openDlg({title:'Add to Structures',desc:`Save the ${n} selected ${fromPal?'palette ':''}tile${n>1?'s':''} as a custom structure in the ${DATA.sets[setKey].label} tileset.`,input:true,ok:'Add',
  validate:v=>nameError(normName(v)),done:v=>addCustom(normName(v),fromPal?palBox():mapBox())})}
function addCustom(name,b){
 const s=hydrate({n:name,...b});(CUSTOM[setKey]||(CUSTOM[setKey]=[])).push(s);
 if(!saveCustom()){CUSTOM[setKey].pop();return}
 drawHuts();const r=hR[hutList().length-1];if(r)$('hutwrap').scrollTop=r[1];flash(`Added “${name}” to Structures`,false)}
function deleteCustom(s){const l=CUSTOM[setKey]||[],i=l.indexOf(s);if(i<0)return;l.splice(i,1);saveCustom();if(hut===s)hut=null;drawPal();drawHuts();flash(`Deleted structure “${s.n}”`,false)}
function confirmDelete(s){openDlg({title:'Delete structure',desc:`Delete the custom structure “${s.n}”? This can't be undone.`,ok:'Delete',danger:true,done:()=>deleteCustom(s)})}
/* ---- Tile palette selection, same gestures as on the map: Ctrl+click/drag toggles tiles, Shift+drag selects a rectangle
   (Ctrl+Shift adds to it), right-click opens "Add to Structures", dragging a selected tile drops the whole selection on the map
   (tiles keep their palette layout). Hidden structure-only tiles are never selected. */
let palS=new Set(),palOp=null;
const palOK=i=>i>=0&&i<nTiles()&&!hutSet.has(i);
const palRows=()=>Math.ceil(nTiles()/COLS);
function palCellIn(e){const r=pv.getBoundingClientRect(),x=Math.max(0,Math.min(COLS-1,Math.floor((e.clientX-r.left)*pv.width/r.width/PCELL))),y=Math.max(0,Math.min(palRows()-1,Math.floor((e.clientY-r.top)*pv.height/r.height/PCELL)));return{x,y,i:y*COLS+x}}
function palRect(a,b){const o=[];for(let y=Math.min(a.y,b.y);y<=Math.max(a.y,b.y);y++)for(let x=Math.min(a.x,b.x);x<=Math.max(a.x,b.x);x++){const i=y*COLS+x;if(palOK(i))o.push(i)}return o}
function palCells(){const o=palOp;if(!o||o.k!=='rect')return palS;const c=new Set(o.add?palS:[]);for(const i of palRect(o.a,o.b))c.add(i);return c}
function clearPalSel(){palS.clear();drawPal()}
const palTog=(i,add)=>{if(palOK(i))add?palS.add(i):palS.delete(i)};
function palDown(e,c){const ctrl=e.ctrlKey||e.metaKey;
 if(e.button===0&&e.shiftKey){palOp={k:'rect',a:c,b:c,add:ctrl};pv.setPointerCapture(e.pointerId);drawPal();return true}
 if(e.button===0&&ctrl){if(!palOK(c.i))return true;const add=!palS.has(c.i);palOp={k:'ctrl',add,last:c};palTog(c.i,add);pv.setPointerCapture(e.pointerId);drawPal();return true}
 if(e.button===2&&palS.size){showCtx(e.clientX,e.clientY,[['Add to Structures',()=>askStructureName(true)],['Clear selection',clearPalSel]]);return true}
 if(e.button===2)return true;
 if(e.button===0&&palS.size){if(palS.has(c.i)){startDrag(e,hydrate({n:'Selection',...palBox()}),null);return true}clearPalSel()}
 return false}
function palMove(e){const o=palOp,c=palCellIn(e);
 if(o.k==='rect'){if(c.i!==o.b.i){o.b=c;drawPal()}return}
 if(c.i!==o.last.i){const dx=Math.abs(c.x-o.last.x),dy=Math.abs(c.y-o.last.y),n=Math.max(dx,dy);
  for(let s=1;s<=n;s++){const x=Math.round(o.last.x+(c.x-o.last.x)*s/n),y=Math.round(o.last.y+(c.y-o.last.y)*s/n);palTog(y*COLS+x,o.add)}o.last=c;drawPal()}}
function palUp(){const o=palOp;if(!o)return;palOp=null;
 if(o.k==='rect'){if(!o.add)palS.clear();for(const i of palRect(o.a,o.b))palS.add(i);
  if(palS.size)flash(`Selected ${palS.size} palette tile${palS.size>1?'s':''} · right-click to add them to Structures · drag them onto the map to place`,false)}
 drawPal()}
function drawPalSel(){const cells=palCells();if(!cells.size)return;const has=(x,y)=>x>=0&&y>=0&&x<COLS&&cells.has(y*COLS+x);
 px.fillStyle='rgba(255,214,80,.28)';px.strokeStyle='#ffd650';px.lineWidth=2;px.beginPath();
 for(const i of cells){const cx_=i%COLS,cy=(i/COLS)|0,x=cx_*PCELL,y=cy*PCELL,s=PCELL;px.fillRect(x,y,s,s);
  if(!has(cx_-1,cy)){px.moveTo(x+1,y);px.lineTo(x+1,y+s)}if(!has(cx_+1,cy)){px.moveTo(x+s-1,y);px.lineTo(x+s-1,y+s)}
  if(!has(cx_,cy-1)){px.moveTo(x,y+1);px.lineTo(x+s,y+1)}if(!has(cx_,cy+1)){px.moveTo(x,y+s-1);px.lineTo(x+s,y+s-1)}}
 px.stroke()}
/* ---- Context menu + small dialog */
function showCtx(x,y,items){const m=$('ctx');m.innerHTML='';for(const [label,fn] of items){const b=document.createElement('button');b.type='button';b.setAttribute('role','menuitem');b.textContent=label;b.onclick=()=>{hideCtx();fn()};m.appendChild(b)}
 m.hidden=false;const r=m.getBoundingClientRect();m.style.left=Math.max(4,Math.min(x,innerWidth-r.width-4))+'px';m.style.top=Math.max(4,Math.min(y,innerHeight-r.height-4))+'px';m.querySelector('button').focus()}
function hideCtx(){$('ctx').hidden=true}
addEventListener('pointerdown',e=>{if(!$('ctx').hidden&&!$('ctx').contains(e.target))hideCtx()},true);
addEventListener('blur',hideCtx);addEventListener('wheel',e=>{if(!$('ctx').contains(e.target))hideCtx()},{passive:true});
let dlgCfg=null;const dlgOpen=()=>!$('dlg').hidden;
function openDlg(c){dlgCfg=c;$('dlgT').textContent=c.title;$('dlgD').textContent=c.desc;$('dlgE').textContent='';const i=$('dlgI');i.hidden=!c.input;i.value='';
 $('dlgO').textContent=c.ok;$('dlgO').classList.toggle('danger',!!c.danger);$('dlg').hidden=false;(c.input?i:$('dlgO')).focus()}
function closeDlg(){$('dlg').hidden=true;dlgCfg=null}
$('dlgF').onsubmit=e=>{e.preventDefault();const c=dlgCfg;if(!c)return;const v=$('dlgI').value;if(c.validate){const er=c.validate(v);if(er){$('dlgE').textContent=er;$('dlgI').focus();return}}closeDlg();c.done(v)};
$('dlgI').oninput=()=>{$('dlgE').textContent=''};
$('dlgC').onclick=closeDlg;$('dlg').addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();closeDlg()}});
$('dlg').addEventListener('pointerdown',e=>{if(e.target===$('dlg'))closeDlg()});

const dec=m=>m.u||(m.u=(()=>{const b=atob(m.d),u=new Uint16Array(m.w*m.h);for(let i=0;i<u.length;i++)u[i]=b.charCodeAt(2*i)|b.charCodeAt(2*i+1)<<8;return u})());
function rng(s){return()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function addC(M,k,t){let o=M.get(k);if(!o){o=new Map();M.set(k,o)}o.set(t,(o.get(t)||0)+1)}
function model(){if(models[setKey])return models[setKey];
 const m={c3:new Map(),c2:new Map(),H:new Map(),V:new Map(),Hr:new Map(),Vr:new Map(),D:new Map(),E:new Map(),g:new Map()},ok=v=>v<0||!hutSet.has(v);
 for(const q of DATA.maps.filter(q=>q.set===setKey)){const u=dec(q),w=q.w;
  for(let i=0;i<u.length;i++){const x=i%w,y=(i/w)|0,t=u[i];if(hutSet.has(t))continue;m.g.set(t,(m.g.get(t)||0)+1);
   const L=x>0?u[i-1]:-1,U=y>0?u[i-w]:-1,UL=x>0&&y>0?u[i-w-1]:-1,UR=x<w-1&&y>0?u[i-w+1]:-1;if(!ok(L)||!ok(U)||!ok(UL)||!ok(UR))continue;
   if(UL>=0)addC(m.D,UL,t);if(UR>=0)addC(m.E,UR,t);
   addC(m.c3,L+','+U+','+UL,t);if(L>=0){addC(m.H,L,t);addC(m.Hr,t,L)}if(U>=0){addC(m.V,U,t);addC(m.Vr,t,U)}if(L>=0&&U>=0)addC(m.c2,L+','+U,t)}}
 const sums=M=>{const s=new Map();for(const[k,o]of M){let z=0;for(const c of o.values())z+=c;s.set(k,z)}return s};
 m.tH=sums(m.H);m.tV=sums(m.V);m.tHr=sums(m.Hr);m.tVr=sums(m.Vr);
 return models[setKey]=m}
/* Hard rule: every tile must be a neighbour seen in the original maps for BOTH its left and upper neighbour (so land never meets
   water without the original shore tiles). Soft rule: tiles that also complete a 2x2 block seen in the originals are strongly preferred.
   One-cell lookahead + whole-row retries avoid dead ends. */
function genMap(w,h,r,temp,mix,m){const map=new Uint16Array(w*h);
 const at=(x,y)=>x<0||y<0?-1:map[y*w+x];
 const meet=(a,b)=>{if(!a||!b)return false;const[s,o]=a.size<b.size?[a,b]:[b,a];for(const t of s.keys())if(o.has(t))return true;return false};
 function viable(x,y,t){if(y<h-1&&!m.V.has(t))return false;if(x>=w-1)return true;const n=m.H.get(t);if(!n)return false;const u=y>0?m.V.get(at(x+1,y-1)):null;return y>0?(u?meet(n,u):true):true}
 function cell(x,y,strict){const L=at(x-1,y),U=at(x,y-1),a=L>=0?m.H.get(L):null,b=U>=0?m.V.get(U):null;
  if((L>=0&&!a)||(U>=0&&!b))return -1;
  const UL=at(x-1,y-1),UR=x<w-1?at(x+1,y-1):-1,dU=UL>=0?m.D.get(UL):null,eU=UR>=0?m.E.get(UR):null,o3=m.c3.get(L+','+U+','+UL),o2=L>=0&&U>=0?m.c2.get(L+','+U):null,pool=[],soft=[];let tot=0,tots=0;
  const add=(t,base)=>{if(strict&&!viable(x,y,t))return;let wt=base;if(o3&&o3.has(t))wt+=400*o3.get(t);else if(o2&&o2.has(t))wt+=20*o2.get(t);wt=Math.pow(wt,1/temp);soft.push([t,wt]);tots+=wt;
   if((UL<0||(dU&&dU.has(t)))&&(UR<0||(eU&&eU.has(t)))){pool.push([t,wt]);tot+=wt}};
  if(a&&b){const[s,o]=a.size<b.size?[a,b]:[b,a];for(const[t,c]of s){const d=o.get(t);if(d)add(t,Math.sqrt(c*d))}}
  else if(a||b)for(const[t,c]of(a||b))add(t,c);
  else for(const[t,c]of m.g)add(t,c);
  const P=pool.length?pool:soft,T2=pool.length?tot:tots;if(!P.length)return -1;let z=r()*T2;for(const[t,wt]of P)if((z-=wt)<0)return t;return P[P.length-1][0]}
 function loose(x,y){const L=at(x-1,y),U=at(x,y-1),a=L>=0&&m.H.get(L),b=U>=0&&m.V.get(U),o=a||b||m.g;const k=[...o.keys()];return k[Math.floor(r()*k.length)]}
 const fails=new Array(h).fill(0);let y=0,guard=0;
 while(y<h){const strict=fails[y]<40&&guard<h*120;let good=true;
  for(let x=0;x<w;x++){let t=cell(x,y,strict);if(t<0&&!strict)t=cell(x,y,false);if(t<0&&!strict)t=loose(x,y);if(t<0){good=false;break}map[y*w+x]=t}
  if(good){y++;continue}fails[y]++;guard++;if(fails[y]%5===0&&y>0)y--}
 heal(map,w,h,m,r);return map}
/* Seam healing: wherever two neighbouring tiles were never seen together in the original maps, the area around the seam is
   re-solved with constraint propagation (every tile must be a known neighbour on all four sides). The existing tiles are
   strongly preferred, so the landscape stays and only the transition changes -> land meets water through real shore tiles. */
function acModel(m){if(m.ac)return m.ac;const vocab=[...new Set([...m.g.keys(),...m.H.keys(),...m.V.keys(),...m.Hr.keys(),...m.Vr.keys()])],n=vocab.length,nw=Math.ceil(n/32),vi=new Map(vocab.map((t,i)=>[t,i]));
 const mk=()=>new Int32Array(n*nw),mR=mk(),mL=mk(),mD=mk(),mU=mk(),set=(A,a,b)=>{A[a*nw+(b>>5)]|=1<<(b&31)};
 for(const[a,o]of m.H)for(const b of o.keys()){set(mR,vi.get(a),vi.get(b));set(mL,vi.get(b),vi.get(a))}
 for(const[a,o]of m.V)for(const b of o.keys()){set(mD,vi.get(a),vi.get(b));set(mU,vi.get(b),vi.get(a))}
 return m.ac={vocab,n,nw,vi,mR,mL,mD,mU}}
function heal(map,w,h,m,r){const A=acModel(m),{vocab,n,nw,vi,mR,mL,mD,mU}=A,has=(M,a,b)=>{const s=M.get(a);return !!s&&s.has(b)};
 const pc=v=>{v=v-((v>>>1)&0x55555555);v=(v&0x33333333)+((v>>>2)&0x33333333);return(((v+(v>>>4))&0x0F0F0F0F)*0x01010101)>>>24};
 const conflicts=()=>{const c=[];for(let i=0;i<w*h;i++){const x=i%w,y=(i/w)|0;if(x<w-1&&!has(m.H,map[i],map[i+1]))c.push(i,i+1);if(y<h-1&&!has(m.V,map[i],map[i+w]))c.push(i,i+w)}return c};
 const full=new Int32Array(nw);for(let k=0;k<n;k++)full[k>>5]|=1<<(k&31);
 function solve(free){const cells=[],pos=new Int32Array(w*h).fill(-1);for(let i=0;i<w*h;i++)if(free[i]){pos[i]=cells.length;cells.push(i)}
  const N=cells.length,D0=new Int32Array(N*nw);
  for(let c=0;c<N;c++){const i=cells[c],x=i%w,y=(i/w)|0,o=c*nw;for(let k=0;k<nw;k++)D0[o+k]=full[k];
   const lim=(M,j)=>{const a=vi.get(map[j]),b=a*nw;for(let k=0;k<nw;k++)D0[o+k]&=M[b+k]};
   if(x>0&&!free[i-1])lim(mR,i-1);if(x<w-1&&!free[i+1])lim(mL,i+1);if(y>0&&!free[i-w])lim(mD,i-w);if(y<h-1&&!free[i+w])lim(mU,i+w)}
  const nbr=c=>{const i=cells[c],x=i%w,y=(i/w)|0,o=[];if(x>0&&free[i-1])o.push([pos[i-1],mL]);if(x<w-1&&free[i+1])o.push([pos[i+1],mR]);if(y>0&&free[i-w])o.push([pos[i-w],mU]);if(y<h-1&&free[i+w])o.push([pos[i+w],mD]);return o},NB=cells.map((_,c)=>nbr(c));
  for(let tries=0;tries<8;tries++){const D=D0.slice(),q=[],inq=new Uint8Array(N);let dead=false;
   for(let c=0;c<N&&!dead;c++){let z=0;for(let k=0;k<nw;k++)z|=D[c*nw+k];if(!z)dead=true}
   if(dead)return false;
   const prop=()=>{while(q.length){const c=q.pop();inq[c]=0;
     for(const[nc,M]of NB[c]){const sup=new Int32Array(nw);
      for(let k=0;k<nw;k++){let b=D[c*nw+k];while(b){const l=b&-b,idx=(k<<5)+31-Math.clz32(l);b^=l;const base=idx*nw;for(let j=0;j<nw;j++)sup[j]|=M[base+j]}}
      let ch=false,z=0;for(let k=0;k<nw;k++){const nv=D[nc*nw+k]&sup[k];if(nv!==D[nc*nw+k]){D[nc*nw+k]=nv;ch=true}z|=nv}
      if(!z)return false;if(ch&&!inq[nc]){q.push(nc);inq[nc]=1}}}return true};
   for(let c=0;c<N;c++){q.push(c);inq[c]=1}
   let ok=prop();
   while(ok){let bc=-1,bs=1e9;for(let c=0;c<N;c++){let s=0;for(let k=0;k<nw;k++)s+=pc(D[c*nw+k]);if(s>1&&s<bs){bs=s;bc=c}}
    if(bc<0)break;const tl=[],wt=[];let tot=0;
    for(let k=0;k<nw;k++){let b=D[bc*nw+k];while(b){const l=b&-b,idx=(k<<5)+31-Math.clz32(l);b^=l;const tile=vocab[idx];const wv=Math.pow(m.g.get(tile)||1,.5)*(tile===map[cells[bc]]?60:1);tl.push(idx);wt.push(wv);tot+=wv}}
    let z=r()*tot,pk=tl[tl.length-1];for(let j=0;j<tl.length;j++)if((z-=wt[j])<0){pk=tl[j];break}
    for(let k=0;k<nw;k++)D[bc*nw+k]=0;D[bc*nw+(pk>>5)]=1<<(pk&31);q.push(bc);inq[bc]=1;ok=prop()}
   if(ok){for(let c=0;c<N;c++){for(let k=0;k<nw;k++){const b=D[c*nw+k];if(b){map[cells[c]]=vocab[(k<<5)+31-Math.clz32(b&-b)];break}}}return true}}
  return false}
 const t0=Date.now();
 for(const rad of [2,3,5,8,12,18,26]){if(Date.now()-t0>3500)return;const c=conflicts();if(!c.length)return;
  const free=new Uint8Array(w*h);for(const i of c){const cx=i%w,cy=(i/w)|0;for(let dy=-rad;dy<=rad;dy++)for(let dx=-rad;dx<=rad;dx++){const x=cx+dx,y=cy+dy;if(x>=0&&x<w&&y>=0&&y<h)free[y*w+x]=1}}
  const lab=new Uint8Array(w*h);
  for(let s=0;s<w*h;s++){if(!free[s]||lab[s])continue;const st=[s],cm=new Uint8Array(w*h);lab[s]=1;
   while(st.length){const i=st.pop();cm[i]=1;const x=i%w,y=(i/w)|0;for(const j of[x>0?i-1:-1,x<w-1?i+1:-1,y>0?i-w:-1,y<h-1?i+w:-1])if(j>=0&&free[j]&&!lab[j]){lab[j]=1;st.push(j)}}
   if(Date.now()-t0>3500)return;solve(cm)}}}
function generate(){const w=clamp($('w').value),h=clamp($('h').value),m=model();if(!m.g.size)return;
 let sd=$('seed').value.trim();let seed=sd===''?Math.floor(Math.random()*1e9):(isFinite(+sd)?+sd:[...sd].reduce((a,c)=>a*31+c.charCodeAt(0)|0,7));$('seed').value=seed;
 const r=rng(seed),v=+$('var').value/100,temp=.6+v*1.2,mix=v>.5?(v-.5)*.3:0;
 push();W=w;H=h;map=genMap(w,h,r,temp,mix,m);ov=new Int32Array(w*h).fill(-1);selS.clear();
 const l=hutList().filter(s=>s.k==='hut'),cnt=+$('nh').value||0,placed=[];
 if(l.length&&w>=8&&h>=8)for(let k=0;k<cnt;k++)for(let at=0;at<400;at++){
  const s=l[Math.floor(r()*l.length)],x0=1+Math.floor(r()*(w-s.w-1)),y0=1+Math.floor(r()*(h-s.h-1));
  if(placed.some(p=>x0<p[0]+p[2]+1&&p[0]<x0+s.w+1&&y0<p[1]+p[3]+1&&p[1]<y0+s.h+1))continue;
  if(!hutOK(s,x0,y0))continue;
  placed.push([x0,y0,s.w,s.h]);placeAt(s,x0,y0,false);break}
 redraw();if(l.length&&placed.length<cnt)flash(`Only ${placed.length} of ${cnt} huts fit on clear ground in this map`)}
$('gen').onclick=generate;
function ground(){const m=model();let b=0,bc=-1;for(const [k,c] of m.g)if(c>bc){b=k;bc=c}return b}
$('clear').onclick=()=>{push();map=new Uint16Array(W*H).fill(ground());ov=new Int32Array(W*H).fill(-1);selS.clear();redraw()};
$('rnd').onclick=()=>{$('seed').value=Math.floor(Math.random()*1e9);generate()};
$('txt').oninput=()=>{const has=$('txt').value.length>0;$('insTxt').hidden=!has;if(!has&&placing){placing=false;drawOv();setHint()}};
$('insTxt').onclick=()=>{placing=true;tsize=1;mpos=null;drawOv();setHint()};
$('cExp').onclick=exportCustom;$('cImp').onclick=()=>{$('cFile').value='';$('cFile').click()};
$('cFile').onchange=async e=>{const f=e.target.files[0];if(f)importCustom(await f.text())};
$('close').onclick=()=>$('ov').style.display='none';
$('dl').addEventListener('click',()=>setDirty(false));
(async()=>{
 $('setSel').innerHTML=Object.entries(DATA.sets).map(([k,s])=>`<option value="${k}">${s.label}</option>`).join('');
 $('mapSel').innerHTML='<option value="">— choose —</option>'+DATA.maps.map((m,i)=>`<option value="${i}">Map ${m.n} · ${m.w}×${m.h} · ${DATA.sets[m.set].label}</option>`).join('');
 loadCustom();setHint();await loadSet('des');map=new Uint16Array(W*H).fill(0);ov=new Int32Array(W*H).fill(-1);sel=0;drawPal();drawHuts();redraw();
})();
