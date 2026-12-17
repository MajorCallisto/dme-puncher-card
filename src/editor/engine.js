// DME Puncher Card editor engine.
// Generated from the live artifact so the packaged app behaves identically.
// It is plain DOM + Canvas code: mountEditor() wires it to the markup rendered by src/components/Editor.tsx.
// Layout and breakpoints are Tailwind classes; the few class strings built here are scanned by Tailwind too.
/* eslint-disable */
import { esc, fmt, holeCircles, outlinePath, sfPath, sfWidth } from "./laser";
import { COMMAND_KEYS, commandForKey, isApple, keyLabel, toolForKey, toolKeyLabel } from "./keys";
import { CONVERTIBLE, clonePoints, composeGrid, flattenPath, isSmooth, layerRuns, makeCorner, makeSmooth, moveAnchor, moveHandle, pathD, removeAnchors, segments, shapeAnchors, untf } from "./vector";
import { MAX_FILE_BYTES, parsePatternFile, patternFileName, serialisePattern } from "../lib/pattern-file";
import { copySel, flipCells, lassoSel, moveCells, pasteClip, selCells, selHit, selOutline, selRect, shiftSel } from "./selection";
import { MODES, MODE_HINTS, MODE_LABELS, cloneNode, combineGrids, expandBlocker, expandCompound, findNode, isCompound, leaves, makeCompound, normaliseSelection, releaseCompound, shiftNode } from "./pathfinder";
import { boxFrom, canScaleFreely, polyTouchesBox, rangeIds, reorder, rotateTransform, scaleTransform, toEdge, toggleId, unionBoxes, unionIds } from "./multiselect";
/* Mounting. One editor is live at a time. mountEditor() wires the engine to the shell that is in the document and returns
   a teardown, which removes every listener, timer and animation frame the engine added, puts the shell back to the state
   React rendered it in, and clears the window globals. Mounting twice on the same shell returns the same teardown; mounting
   on a new shell (a client-side navigation back to the editor) tears the old one down first. All editor state lives inside
   this function, so each mount starts clean. */
let live = null; // { root, teardown } for the mounted editor
export const mountEditor = () => {
  const appRoot = document.getElementById("app");
  if (!appRoot) return () => {};
  if (live) { if (live.root === appRoot) return live.teardown; live.teardown(); }
  const shell = appRoot.closest(".dme-root") || document.body;
  /* Every addEventListener below takes this signal, so one abort() removes them all (window, document, media queries, fonts). */
  const ac = new AbortController(), sig = ac.signal;
  let dead = false;
  /* Timers, frames and idle callbacks are tracked so teardown can cancel them. These shadow the globals on purpose:
     everything inside the engine that schedules work goes through them. */
  const timers = new Set(), frames = new Set(), idles = new Set();
  const setTimeout = (fn, ms) => { const id = window.setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); return id; };
  const clearTimeout = (id) => { timers.delete(id); window.clearTimeout(id); };
  const requestAnimationFrame = (fn) => { const id = window.requestAnimationFrame((t) => { frames.delete(id); fn(t); }); frames.add(id); return id; };
  /* Start-up work that is not needed for the first paint of the card waits for the browser to be idle. */
  const whenIdle = (fn, timeout = 1500) => {
    if (!window.requestIdleCallback) { setTimeout(fn, 80); return; } // Safari
    const id = window.requestIdleCallback(() => { idles.delete(id); fn(); }, { timeout }); idles.add(id);
  };

/* ============ card spec & grid ============ */
/* Brother KH260 card, measured from 15 scanned factory cards (scale from the 4.5 mm column pitch).
   Each card = pattern rows + 2 fully punched rows at each end. Joined by overlapping the ends 4 rows
   and snapping through both pairs of loop holes; the punched rows let the other end read through. */
const SPEC={name:"Brother KH260",cols:24,rows:60,holePitchX:4.5,holePitchY:5,holeDiameter:3.4,feedDiameter:2.9,
  width:140.9,feedInset:13.17,patternOffset:5.43,endMargin:3.15,fullRows:2,
  loopDiameter:3.4,loopOutset:7.26,loopRowA:0.5,loopRowB:2.5,
  indentDepth:1.0,indentLength:20.25,indentTaper:1.4,cornerRadius:2.5,rowOffset:7,grid:false};
const SPEC_DEFAULT={...SPEC};
/* Shortcut text is written as Ctrl+, Alt+, Shift+ and shown with ⌘, ⌥, ⇧ on Apple platforms (./keys.ts). */
const APPLE=isApple(navigator.userAgentData?.platform||navigator.platform),keys=t=>keyLabel(t,APPLE);
const COLS=SPEC.cols; let ROWS=SPEC.rows; const MIN_ROWS=36, MAX_ROWS=200;
const physRows=()=>ROWS+SPEC.fullRows*2;
const cardH=()=>(physRows()-1)*SPEC.holePitchY+SPEC.endMargin*2;
const wrap=(i,n)=>((i%n)+n)%n;
const newGrid=()=>new Uint8Array(COLS*ROWS);
const get=(g,c,r)=>(c<0||r<0||c>=COLS||r>=ROWS)?0:g[r*COLS+c];

/* ============ state ============ */
const S={
  tool:"pencil", raster:newGrid(), layers:[], sels:[], tiling:{left:true,right:true,top:true,bottom:true},
  fill:true, stroke:false, sw:1, pen:[], composite:newGrid(), history:[],
  knit:{needles:114,rows:90,main:"#fdfbf5",contrast:"#00a9ef",repeats:false}, title:"Untitled pattern"
};
/* Selection. S.sels holds the selected layer ids (top-level layers, compounds, or layers inside a compound picked from the
   list). S.sel is the one selected plain layer when exactly one is selected, else null: the single-shape code (properties,
   anchor points, the scale and rotate handles of one shape) reads it, and setting it selects just that layer. Group
   operations (several layers, or a compound) go through selNodes(). S.selAnchor is the row a Shift+click range starts from. */
S.selAnchor=null;S.collapsed=new Set();S.multiTap=false;
const byId=id=>findNode(S.layers,id)?.node;
Object.defineProperty(S,"sel",{get(){if(S.sels.length!==1)return null;const n=byId(S.sels[0]);return n&&!isCompound(n)?n.id:null},set(v){S.sels=v?[v]:[];S.selAnchor=v||null}});
const hasSel=()=>S.sels.length>0;
const isSelected=id=>S.sels.includes(id);
/* The selected layers for a group operation: existing, in stack order, nothing counted twice (see normaliseSelection). */
const selNodes=()=>normaliseSelection(S.layers,S.sels).map(byId).filter(Boolean);
let uidN=0; const uid=()=>"L"+Date.now().toString(36)+(uidN++).toString(36);
const rad=d=>d*Math.PI/180;
const base=(name,o={})=>({id:uid(),name,visible:true,fill:S.fill,stroke:S.stroke,strokeWidth:S.sw,transform:{x:0,y:0,scaleX:1,scaleY:1,rotation:0},...o});
const tf=(t,p)=>{const c=Math.cos(rad(t.rotation)),s=Math.sin(rad(t.rotation));const x=p.x*t.scaleX,y=p.y*t.scaleY;return{x:t.x+x*c-y*s,y:t.y+x*s+y*c}};

function outline(l){
  switch(l.kind){
    case"path":return[flattenPath(l.points,l.closed)]; // curves subdivided (./vector.ts), for bounds and hit tests
    case"rect":return[[{x:0,y:0},{x:l.w,y:0},{x:l.w,y:l.h},{x:0,y:l.h}]];
    case"ellipse":{const p=[];for(let i=0;i<48;i++){const a=i/48*Math.PI*2;p.push({x:Math.cos(a)*l.rx,y:Math.sin(a)*l.ry})}return[p]}
    case"polygon":case"star":return[shapeAnchors(l).points]; // the same corners Convert to path gives
    case"text":{const w=l.text.length*l.size*.62;return[[{x:0,y:0},{x:w,y:0},{x:w,y:l.size},{x:0,y:l.size}]]}
    case"svg":{const h=l.viewBox.h/l.viewBox.w*l.w;return[[{x:0,y:0},{x:l.w,y:0},{x:l.w,y:h},{x:0,y:h}]]}
  }
}
function bounds(l){if(isCompound(l))return unionBoxes(leaves([l]).map(bounds))||{x:0,y:0,w:0,h:0};let a=Infinity,b=Infinity,c=-Infinity,d=-Infinity;for(const poly of outline(l))for(const p of poly){const q=tf(l.transform,p);a=Math.min(a,q.x);b=Math.min(b,q.y);c=Math.max(c,q.x);d=Math.max(d,q.y)}return isFinite(a)?{x:a,y:b,w:c-a,h:d-b}:{x:0,y:0,w:0,h:0}}

/* ============ rasterizer ============ */
const RS=12; const rc=document.createElement("canvas"); rc.width=COLS*RS; rc.height=ROWS*RS; const rctx=rc.getContext("2d",{willReadFrequently:true});
/* Type is punched only once its font is in. Drawing it earlier would use a stand-in font (different holes, and a slow
   system font lookup right at start-up) and then change when the real one arrived. A text layer whose web font has not
   loaded yet is left out of the card for that moment; when the font loads, or turns out not to be available, the card is
   composed again with it. System fonts (Serif, Mono) count as ready at once. */
const fontSeen=new Map(); // font shorthand -> true once it can be used
const fontReady=l=>{const f=`${l.bold?700:400} 16px ${l.font}`;
  if(!document.fonts||fontSeen.get(f))return true;
  let ok=true;try{ok=document.fonts.check(f)}catch{}
  if(ok){fontSeen.set(f,true);return true}
  if(!fontSeen.has(f)){fontSeen.set(f,false);const done=()=>{fontSeen.set(f,true);if(!dead)compose()};document.fonts.load(f).then(done,done)}
  return false};
/* A path's anchors into a Path2D: straight segments as lines, segments with handles as real cubic curves. */
const tracePath=(p,pts,closed)=>{p.moveTo(pts[0].x,pts[0].y);for(const s of segments(pts,closed))if(s.curve)p.bezierCurveTo(s.c1.x,s.c1.y,s.c2.x,s.c2.y,s.b.x,s.b.y);else p.lineTo(s.b.x,s.b.y);if(closed)p.closePath()};
function drawLayer(ctx,l){
  const paint=p=>{if(l.fill)ctx.fill(p,"nonzero");if(l.stroke){ctx.lineWidth=l.strokeWidth;ctx.stroke(p)}};
  switch(l.kind){
    case"path":{if(l.points.length<2)return;const p=new Path2D();tracePath(p,l.points,l.closed);if(l.closed)paint(p);else{ctx.lineWidth=Math.max(l.strokeWidth,.5);ctx.stroke(p)}return}
    case"rect":{const p=new Path2D();p.rect(0,0,l.w,l.h);paint(p);return}
    case"ellipse":{const p=new Path2D();p.ellipse(0,0,Math.max(l.rx,.01),Math.max(l.ry,.01),0,0,Math.PI*2);paint(p);return}
    case"polygon":case"star":{const p=new Path2D();const pts=outline(l)[0];pts.forEach((q,i)=>i?p.lineTo(q.x,q.y):p.moveTo(q.x,q.y));p.closePath();paint(p);return}
    case"text":{if(!fontReady(l))return;ctx.save();ctx.scale(1,-1);ctx.font=`${l.bold?700:400} ${l.size}px ${l.font}`;ctx.textBaseline="alphabetic";if(l.fill)ctx.fillText(l.text,0,0);if(l.stroke){ctx.lineWidth=l.strokeWidth;ctx.strokeText(l.text,0,0)}ctx.restore();return}
    case"svg":{const sc=l.w/l.viewBox.w,h=l.viewBox.h*sc;ctx.save();ctx.translate(0,h);ctx.scale(sc,-sc);ctx.translate(-l.viewBox.x,-l.viewBox.y);ctx.lineWidth=l.strokeWidth/sc;for(const d of l.paths){const p=new Path2D(d);if(l.fill)ctx.fill(p,"nonzero");if(l.stroke)ctx.stroke(p)}ctx.restore();return}
  }
}
/* The cells a set of layers covers: drawn together at RS px per cell, a cell is covered when its centre is. A Pathfinder
   compound in the run is worked out on its own (compoundCells) and added in. */
function rasterRun(layers){
  const plain=layers.filter(l=>!isCompound(l)),g=plain.length?drawRun(plain):newGrid();
  for(const l of layers)if(isCompound(l)){const c=compoundCells(l);for(let i=0;i<g.length;i++)if(c[i])g[i]=1}
  return g}
const tileOffsets=()=>{const dxs=[0];if(S.tiling.left)dxs.push(COLS);if(S.tiling.right)dxs.push(-COLS);
  const dys=[0];if(S.tiling.bottom)dys.push(ROWS);if(S.tiling.top)dys.push(-ROWS);return dxs.flatMap(dx=>dys.map(dy=>[dx,dy]))};
/* A compound's cells: for each repeat copy (tiling), its children's cells combined by its mode (./pathfinder.ts), and the
   copies added together. Combining per copy keeps a copy of one child from cutting into the next repeat of another, so the
   card shows exactly the repeated result shape, the same as its Expanded outline would give. */
function compoundCells(c){const g=newGrid();for(const[dx,dy]of tileOffsets()){const v=nodeCells(c,dx,dy);for(let i=0;i<g.length;i++)if(v[i])g[i]=1}return g}
function nodeCells(n,dx,dy){if(!isCompound(n))return leafCells(n,dx,dy);return combineGrids(n.mode,n.children.filter(k=>k.visible).map(k=>nodeCells(k,dx,dy)),COLS*ROWS)}
/* One plain layer, shifted by (dx, dy) cells, drawn and read back over its own box only, so a compound costs little more
   than its children's size. Type and uploaded SVG are read over the whole card (their boxes are estimates). */
function leafCells(l,dx,dy){const g=newGrid(),ctx=rctx;let c0=0,c1=COLS,r0=0,r1=ROWS;
  if(l.kind!=="text"&&l.kind!=="svg"){const b=bounds(l),t=l.transform,pad=1+(l.stroke||l.kind==="path"?Math.max(l.strokeWidth,.5)*Math.max(Math.abs(t.scaleX),Math.abs(t.scaleY),1):0);
    c0=Math.max(0,Math.floor(b.x+dx-pad));c1=Math.min(COLS,Math.ceil(b.x+b.w+dx+pad));r0=Math.max(0,Math.floor(b.y+dy-pad));r1=Math.min(ROWS,Math.ceil(b.y+b.h+dy+pad))}
  if(c0>=c1||r0>=r1)return g;
  const px=c0*RS,py=(ROWS-r1)*RS,pw=(c1-c0)*RS,ph=(r1-r0)*RS;
  ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(px,py,pw,ph);ctx.fillStyle="#000";ctx.strokeStyle="#000";ctx.lineJoin="round";ctx.lineCap="round";
  ctx.save();ctx.setTransform(RS,0,0,-RS,0,ROWS*RS);ctx.translate(l.transform.x+dx,l.transform.y+dy);ctx.rotate(rad(l.transform.rotation));ctx.scale(l.transform.scaleX,l.transform.scaleY);drawLayer(ctx,l);ctx.restore();
  const img=ctx.getImageData(px,py,pw,ph).data;
  for(let r=r0;r<r1;r++)for(let c=c0;c<c1;c++){const x=(c-c0)*RS+RS/2|0,y=(ROWS-1-r)*RS+RS/2-py|0;g[r*COLS+c]=img[(y*pw+x)*4+3]>127?1:0}
  return g}
function drawRun(layers){
  const g=newGrid(); const ctx=rctx; ctx.setTransform(1,0,0,1,0,0); ctx.clearRect(0,0,rc.width,rc.height);
  ctx.fillStyle="#000";ctx.strokeStyle="#000";ctx.lineJoin="round";ctx.lineCap="round";
  const dxs=[0];if(S.tiling.left)dxs.push(COLS);if(S.tiling.right)dxs.push(-COLS);
  const dys=[0];if(S.tiling.bottom)dys.push(ROWS);if(S.tiling.top)dys.push(-ROWS);
  for(const l of layers){for(const dx of dxs)for(const dy of dys){ctx.save();ctx.setTransform(RS,0,0,-RS,0,ROWS*RS);ctx.translate(l.transform.x+dx,l.transform.y+dy);ctx.rotate(rad(l.transform.rotation));ctx.scale(l.transform.scaleX,l.transform.scaleY);drawLayer(ctx,l);ctx.restore()}}
  const img=ctx.getImageData(0,0,rc.width,rc.height).data;
  for(let r=0;r<ROWS;r++)for(let c=0;c<COLS;c++){const px=c*RS+RS/2|0,py=(ROWS-1-r)*RS+RS/2|0;g[r*COLS+c]=img[(py*rc.width+px)*4+3]>127?1:0}
  return g;
}
/* The one place holes are worked out. The hand-painted raster goes first, then the visible layers bottom to top: a normal
   layer punches the cells it covers, an inverted layer clears them (pencil holes and holes from layers below alike), and a
   layer above an inverted one can punch again (composeGrid in ./vector.ts). Neighbouring layers of the same kind are drawn
   in one pass, so a card with no inverted layers costs what it always did. The card view, knit preview, laser file and
   share images all read S.composite, so they all agree. */
const rasterize=()=>composeGrid(S.raster,layerRuns(S.layers).map(r=>({grid:rasterRun(r.layers),inverted:r.inverted})));
function compose(){saveSoon();S.composite=rasterize();render();}
function pushHistory(){S.history.push({rows:ROWS,raster:new Uint8Array(S.raster),layers:JSON.parse(JSON.stringify(S.layers))});if(S.history.length>40)S.history.shift()}

/* ============ card svg: the real KH260 card, drawn from SPEC ============ */
/* Pattern edits happen in "card units": x in stitches, y in rows (row 1 = 0). The group transform maps them onto the card at the
   true 4.5 × 5 mm pitch. Everything else (outline, feed and loop holes, punched end rows, printed marks) is drawn in mm. */
const PXMM=5,PADX=34,PADT=34,PADB=26;
const CX=()=>SPEC.holePitchX*PXMM, CY=()=>SPEC.holePitchY*PXMM;
let W=0,H=0;
const X=mm=>PADX+mm*PXMM, Y=mm=>PADT+mm*PXMM;
const card=document.getElementById("card");
const NS="http://www.w3.org/2000/svg"; const el=(n,a={})=>{const e=document.createElementNS(NS,n);for(const k in a)e.setAttribute(k,a[k]);return e};
let gHoles,gVec,gUI,gRings;
let gGhost,gRim,maskG;
S.factory=false;
/* Display row d (0-based, from the bottom of the pattern area) for logical row r, and back. Design view: row 1 at the bottom.
   Factory view: row 1 sits rowOffset rows up, exactly as in the cut file. */
const dispRow=r=>S.factory?((r+SPEC.rowOffset)%ROWS):r;
const logRow=d=>S.factory?(((d-SPEC.rowOffset)%ROWS)+ROWS)%ROWS:d;
const groupOrigin=()=>({x:X(holeX(0)-SPEC.holePitchX/2),y:Y(physY(SPEC.fullRows)+SPEC.holePitchY/2)});
function buildCard(){
  const sp=SPEC,Wmm=sp.width,Hmm=cardH(),total=physRows();
  W=Wmm*PXMM+PADX*2;H=Hmm*PXMM+PADT+PADB;
  card.setAttribute("viewBox",`0 0 ${W} ${H}`);card.setAttribute("width",W*(S.zoom||1));card.setAttribute("height",H*(S.zoom||1));
  card.innerHTML="";if(typeof holeEls!=="undefined")holeEls.clear();
  const o=groupOrigin(),gt=`translate(${o.x} ${o.y}) scale(${CX()} ${-CY()})`;
  // the mask: paper everywhere except the punched holes
  const defs=el("defs");defs.innerHTML=`<linearGradient id="paper" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffdf8"/><stop offset="1" stop-color="#f7f1e2"/></linearGradient><filter id="soft" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="0.4"/></filter><clipPath id="selclip"><rect x="0" y="0" width="${COLS}" height="${ROWS}"/></clipPath><mask id="holemask" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect x="0" y="0" width="${W}" height="${H}" fill="#fff"/><g id="maskStatic"></g><g id="maskG" transform="${gt}"></g></mask>`;card.append(defs);
  maskG=defs.querySelector("#maskG");const ms=defs.querySelector("#maskStatic");
  const hole=(xmm,ymm,d,rimCls)=>{ms.append(el("circle",{cx:X(xmm),cy:Y(ymm),r:d/2*PXMM,fill:"#000"}));rims.append(el("circle",{cx:X(xmm),cy:Y(ymm),r:d/2*PXMM+.4,class:rimCls||"rim"}))};
  const rims=el("g");
  for(let i=0;i<total;i++){hole(feedXL(),physY(i),sp.feedDiameter);hole(feedXR(),physY(i),sp.feedDiameter)}
  for(const[base,dir]of[[0,1],[total-1,-1]])for(const k of[sp.loopRowA,sp.loopRowB]){hole(feedXL()-sp.loopOutset,physY(base+dir*k),sp.loopDiameter);hole(feedXR()+sp.loopOutset,physY(base+dir*k),sp.loopDiameter)}
  for(let f=0;f<sp.fullRows;f++)for(let c=0;c<COLS;c++){hole(holeX(c),physY(f),sp.holeDiameter);hole(holeX(c),physY(total-1-f),sp.holeDiameter)}
  // stitch numbers above the card (not printed on a real card; there to help you count)
  for(let c=0;c<COLS;c++){const n=c+1,heavy=n===1||n%6===0;const t=el("text",{x:X(holeX(c)),y:PADT-12,"text-anchor":"middle","font-size":11,class:heavy?"":"faint"});t.textContent=n;card.append(t)}
  // the card itself
  card.append(el("path",{d:outlinePath(sp,Wmm,Hmm),transform:`translate(${PADX} ${PADT}) scale(${PXMM})`,class:"backing"}));
  // the mask is read in the user space of the element that uses it, so it goes on an untransformed group
  const paper=el("g",{mask:"url(#holemask)"});paper.append(el("path",{d:outlinePath(sp,Wmm,Hmm),transform:`translate(${PADX} ${PADT}) scale(${PXMM})`,fill:"url(#paper)",class:"cardpaper"}));card.append(paper);
  card.append(rims);
  // printed marks, as on the factory card: guide lines through stitches 1, 9, 17; the row-1 line; start marks; row numbers; the tab
  const ink=el("g",{mask:"url(#holemask)",class:"ink"});
  for(const c of[0,8,16])ink.append(el("line",{x1:X(holeX(c)),y1:Y(physY(total-1)),x2:X(holeX(c)),y2:Y(physY(0)),"stroke-width":.9}));
  const r1=SPEC.fullRows+dispRow(0),yLine=Y(physY(r1)+sp.holePitchY/2);
  ink.append(el("line",{x1:X(holeX(0)-1.8),y1:yLine,x2:X(holeX(COLS-1)+1.8),y2:yLine,"stroke-width":1.6}));
  for(const c of[0,8,16]){const ax=X(holeX(c)-sp.holePitchX/2),ay=Y(physY(r1)-sp.holePitchY/2);ink.append(el("path",{d:`M${ax-5},${ay-4} l7,4 l-7,4 z`,class:"inkfill"}))}
  ink.append(el("rect",{x:X(holeX(0)-1.4),y:Y(Hmm-1.2),width:2.8*PXMM,height:1.2*PXMM,class:"inkfill"}));
  card.append(ink);
  for(let d=0;d<ROWS;d++){const n=logRow(d)+1,heavy=n%5===0||n===1;const t=el("text",{x:X(feedXR()+sp.feedDiameter/2+.6),y:Y(physY(SPEC.fullRows+d))+4.5,"font-size":12,class:"rownum"+(heavy?" heavy":"")});t.textContent=n;card.append(t)}
  // name tab on the right edge, like the factory "No 1" tab
  const tx=X(Wmm-sp.indentDepth-4.8),tw=4.4*PXMM,ty1=Y(physY(r1+9)),ty2=Y(physY(r1+1));
  card.append(el("path",{d:`M${tx},${ty1} h${tw} V${ty2} l${-tw/2},${tw*.55} l${-tw/2},${-tw*.55} Z`,class:"tab"}));
  const tt=el("text",{transform:`translate(${tx+tw/2+4} ${(ty1+ty2)/2}) rotate(-90)`,"text-anchor":"middle","font-size":11,class:"tabtext",id:"tabText"});tt.textContent=(S.title||"").slice(0,22);card.append(tt);
  // the editable pattern area
  const g=el("g",{transform:gt});
  const grid=el("g",{class:"editgrid"});
  for(let c=0;c<=COLS;c++)grid.append(el("line",{x1:c,y1:0,x2:c,y2:ROWS,class:c%6?"":"major"}));
  for(let r=0;r<=ROWS;r++)grid.append(el("line",{x1:0,y1:r,x2:COLS,y2:r,class:r%5?"":"major"}));
  g.append(grid);
  gHoles=maskG;gRim=el("g");gRings=el("g");gVec=el("g");gUI=el("g");gGhost=el("g");g.append(gRim,gRings,gVec,gUI,gGhost);card.append(g);
  document.getElementById("layoutDesign")?.classList.toggle("on",!S.factory);document.getElementById("layoutFactory")?.classList.toggle("on",S.factory);
}
const holeEls=new Map();
const render=()=>{
  // holes: add/remove so each new hole animates in
  const want=new Set();
  for(let r=0;r<ROWS;r++)for(let c=0;c<COLS;c++){if(!S.composite[r*COLS+c])continue;const k=c+","+r;want.add(k);
    const fromRaster=S.raster[r*COLS+c]===1;let h=holeEls.get(k);
    if(!h){const d=dispRow(r)+.5,rx=SPEC.holeDiameter/2/SPEC.holePitchX,ry=SPEC.holeDiameter/2/SPEC.holePitchY;const m=el("ellipse",{cx:c+.5,cy:d,rx,ry,class:"hole"});const rim=el("ellipse",{cx:c+.5,cy:d,rx:rx*1.06,ry:ry*1.06,class:"rim"+(fromRaster?"":" vec")});gHoles.append(m);gRim.append(rim);h={m,rim};holeEls.set(k,h)}
    else h.rim.setAttribute("class","rim"+(fromRaster?"":" vec"))}
  for(const[k,h]of holeEls){if(!want.has(k)){h.m.remove();h.rim.remove();holeEls.delete(k)}}
  // vectors
  gVec.innerHTML="";gUI.innerHTML="";const tabT=document.getElementById("tabText");if(tabT)tabT.textContent=(S.title||"").slice(0,22);
  if(!S.factory){
  // outlines: paths with their real curves; inverted layers get their own (dotted) line so they read as "clears holes"
  // the shapes inside a Pathfinder compound are drawn as fainter outlines (class cmp): the holes show the combined result
  const vecOut=(l,inv,sel,cmp)=>{if(!l.visible)return;
    if(isCompound(l)){for(const k of l.children)vecOut(k,inv,sel||isSelected(k.id),true);return}
    const cls="vecline"+(inv||l.inverted?" inv":"")+(sel||isSelected(l.id)?" sel":"")+(cmp?" cmp":"");
    if(l.kind==="path"){if(l.points.length)gVec.append(el("path",{d:pathD(l.points,l.closed,p=>tf(l.transform,p)),class:cls}));return}
    for(const poly of outline(l)){const pts=poly.map(p=>tf(l.transform,p));const d=pts.map((p,i)=>(i?"L":"M")+p.x+","+p.y).join(" ")+"Z";gVec.append(el("path",{d,class:cls}))}};
  for(const l of S.layers)vecOut(l,!!(isCompound(l)&&l.inverted),isSelected(l.id),false);
  gUI.innerHTML="";
  const sel=byId(S.sel);
  if(S.anchorLayer!==S.sel){S.anchors=[];S.anchorLayer=S.sel} // anchor selections belong to one layer
  if(sel&&isAnchorTool(S.tool))drawAnchors(sel);
  else if(hasSel()&&!isAnchorTool(S.tool)){const b=selBox();
    // several layers (or a compound): a thin box round each, and the combined box with the same handles a single shape has
    if(!sel)for(const n of selNodes()){const q=bounds(n);gUI.append(el("rect",{x:q.x,y:q.y,width:q.w,height:q.h,class:"selitem"}))}
    if(b){gUI.append(el("rect",{x:b.x,y:b.y,width:b.w,height:b.h,fill:"none",stroke:"#ffa300","stroke-width":1.2,"vector-effect":"non-scaling-stroke","stroke-dasharray":"3 3"}));
    gUI.append(el("rect",{x:b.x+b.w-.4,y:b.y+b.h-.4,width:.8,height:.8,class:"handle"}));
    gUI.append(el("line",{x1:b.x+b.w/2,y1:b.y+b.h,x2:b.x+b.w/2,y2:b.y+b.h+2,stroke:"#ffa300","stroke-width":1.2,"vector-effect":"non-scaling-stroke"}));
    gUI.append(el("circle",{cx:b.x+b.w/2,cy:b.y+b.h+2,r:.45,class:"handle"}))}}
  document.getElementById("marqbar").classList.toggle("on",!!S.marq&&isSelTool(S.tool));
  drawSel();
  if(drag&&drag.kind==="lasso"&&drag.pts.length>1)gUI.append(el("polyline",{points:drag.pts.map(p=>p.x+","+p.y).join(" "),class:"lasso"}));
  if(drag&&drag.kind==="smarq"&&drag.moved){const r=boxFrom(drag.start,drag.last);gUI.append(el("rect",{x:r.x,y:r.y,width:r.w,height:r.h,class:"lasso"}))}
  if(drag&&drag.kind==="amarq"){const a=drag.start,b=drag.last;gUI.append(el("rect",{x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(b.x-a.x),height:Math.abs(b.y-a.y),class:"lasso"}))}
  }
  // the pen's path so far, with its curves, and a rubber band to the pointer (unless a point is being dragged smooth)
  if(S.pen.length){const pts=[...S.pen,...(hover&&!(drag&&drag.kind==="pen")?[snap(hover)]:[])];gUI.append(el("path",{d:pathD(pts,false),fill:"none",stroke:"#ffa300","stroke-width":1.5,"vector-effect":"non-scaling-stroke"}));
    const last=S.pen[S.pen.length-1];for(const h of["in","out"])if(last[h]){gUI.append(el("line",{x1:last.x,y1:last.y,x2:last[h].x,y2:last[h].y,class:"hline"}));gUI.append(el("ellipse",{cx:last[h].x,cy:last[h].y,rx:.2,ry:.18,class:"hdot"}))}
    for(const p of S.pen)gUI.append(el("circle",{cx:p.x,cy:p.y,r:.25,fill:"#ffa300"}))}
  if(drag&&drag.kind==="shape"){const a=drag.start,b=drag.last;gUI.append(el("rect",{x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(b.x-a.x),height:Math.abs(b.y-a.y),fill:"rgba(0,119,200,.15)",stroke:"#0077c8","stroke-width":1.2,"vector-effect":"non-scaling-stroke"}))}
  // stats, layers, knit
  let n=0;for(let i=0;i<S.composite.length;i++)n+=S.composite[i];
  document.getElementById("stHoles").textContent=n;document.getElementById("stLayers").textContent=S.layers.length;
  renderLayers();if(!drag&&!S.booting)drawKnitNow();a11yRender();syncPenbar();syncSelbar();
};
function ripple(c,r){const g=el("circle",{cx:c+.5,cy:dispRow(r)+.5,r:.5,class:"ring"});gRings.append(g);setTimeout(()=>g.remove(),700)}

/* ============ pointer tools ============ */
let drag=null,hover=null;
/* A selection (S.marq) is a box of cells in display rows, plus a mask for a lasso: see ./selection.ts. The marquee and
   the lasso share it, and everything below works on either. */
S.marq=null;S.clip=null;
const SEL_TOOLS=["marquee","lasso"],isSelTool=t=>SEL_TOOLS.includes(t);
const marqRect=()=>selRect(S.marq);
const marqCells=()=>selCells(S.marq);
/* A selection moved past an edge carries on round the card, so its cells are wrapped onto the grid before indexing.
   Selections are in display rows; logRow maps them to the raster's rows (the same in design layout, the only one with selections). */
const at=(x,y)=>logRow(wrap(y,ROWS))*COLS+wrap(x,COLS);
const selSize=()=>{const r=marqRect(),n=marqCells().length;return S.marq.mask?`${n} cell${n===1?"":"s"}`:`${r.w} by ${r.h}`};
function marqOp(op){const r=marqRect();if(!r&&op!=="paste")return;pushHistory();
  if(op==="none"){S.marq=null;a11ySay("Deselected")}
  if(op==="fill")for(const[x,y]of marqCells())S.raster[at(x,y)]=1;
  if(op==="clear")for(const[x,y]of marqCells())S.raster[at(x,y)]=0;
  if(op==="invert")for(const[x,y]of marqCells())S.raster[at(x,y)]^=1;
  if(op==="fliph"||op==="flipv")S.marq=flipCells(S.raster,S.marq,op==="fliph"?"h":"v",at);
  if(op==="copy"){S.clip=copySel(S.composite,S.marq,at);toast("Selection copied");S.history.pop();return}
  if(op==="paste"){if(!S.clip){toast("Nothing copied yet");S.history.pop();return}S.marq=pasteClip(S.raster,S.clip,r?r.x:0,r?r.y:0,at);a11ySay("Pasted")}
  compose();drawKnitNow()}
/* Moves the selected holes and the selection with them (arrow keys). Drag-moves go through moveFrom instead. */
function marqShift(dx,dy){if(!S.marq)return;moveCells(S.raster,S.marq,dx,dy,at);S.marq=shiftSel(S.marq,dx,dy,COLS,ROWS);compose()}
/* A drag-move is always worked out from where it started, so passing over other holes never picks them up. */
const moveFrom=(d,dx,dy)=>{S.raster=new Uint8Array(d.base);moveCells(S.raster,d.sel0,dx,dy,at);S.marq=shiftSel(d.sel0,dx,dy,COLS,ROWS);compose()};
const cancelMove=()=>{if(!drag||drag.kind!=="marqmove")return false;const d=drag;drag=null;card.classList.remove("moving");S.raster=d.base;S.marq=d.sel0;if(S.history[S.history.length-1]===d.hist)S.history.pop();compose();drawKnitNow();a11ySay("Cancelled");return true};
const moved=(dx,dy)=>[dx&&`${Math.abs(dx)} ${dx<0?"left":"right"}`,dy&&`${Math.abs(dy)} ${dy<0?"down":"up"}`].filter(Boolean).join(", ");
/* The selection outline. A selection that runs past an edge is drawn as pieces, each clipped to the card where it lands. */
function drawSel(){const r=marqRect();if(!r)return;
  const g=el("g",{"clip-path":"url(#selclip)"});const d=S.marq.mask?selOutline(S.marq):null;
  for(const ox of[0,-COLS])for(const oy of[0,-ROWS]){if(r.x+ox>=COLS||r.x+r.w+ox<=0||r.y+oy>=ROWS||r.y+r.h+oy<=0)continue;
    g.append(d?el("path",{d,transform:`translate(${ox} ${oy})`,class:"marq","fill-rule":"evenodd"}):el("rect",{x:r.x+ox,y:r.y+oy,width:r.w,height:r.h,class:"marq"}))}
  gUI.append(g)}
document.querySelectorAll("[data-m]").forEach(b=>b.onclick=()=>marqOp(b.dataset.m));
const toCard=e=>{const rect=card.getBoundingClientRect();const px=(e.clientX-rect.left)*(W/rect.width),py=(e.clientY-rect.top)*(H/rect.height);const o=groupOrigin();return{x:(px-o.x)/CX(),y:(o.y-py)/CY()}};
const snap=p=>({x:Math.round(p.x*2)/2,y:Math.round(p.y*2)/2});
const overSel=p=>{const cx=Math.floor(p.x),cy=Math.floor(p.y);return !!S.marq&&cx>=0&&cy>=0&&cx<COLS&&cy<ROWS&&selHit(S.marq,cx,cy,COLS,ROWS)};
const inB=(p,b)=>p.x>=b.x&&p.x<=b.x+b.w&&p.y>=b.y&&p.y<=b.y+b.h;
const hit=p=>{for(let i=S.layers.length-1;i>=0;i--){const b=bounds(S.layers[i]);if(inB(p,b))return S.layers[i]}};
/* Direct select reaches inside compounds: the topmost plain layer under the point. */
const leafAt=(n,p)=>{if(!isCompound(n))return n;for(let i=n.children.length-1;i>=0;i--){const k=n.children[i];if(k.visible&&inB(p,bounds(k)))return leafAt(k,p)}return null};
const hitLeaf=p=>{const h=hit(p);return h?leafAt(h,p):undefined};
/* ============ several shapes at once ============ */
/* The combined box of the selection, and whether a point is on one of the selected layers (so a drag there moves them all,
   including a layer picked inside a compound from the list). */
const selBox=()=>unionBoxes(selNodes().map(bounds));
const overSelLayer=p=>selNodes().some(n=>inB(p,bounds(n)));
/* The plain layers a group operation transforms, with their transforms as they were when it started. */
const snapLeaves=()=>leaves(selNodes()).map(l=>({l,t0:{...l.transform}}));
/* The marquee on the select tool: every visible top-level layer whose outline touches the box (./multiselect.ts). */
const leafPolys=l=>l.kind==="path"?[flattenPath(l.points,l.closed).map(p=>tf(l.transform,p))]:outline(l).map(poly=>poly.map(p=>tf(l.transform,p)));
const touchesBox=(n,r)=>n.visible&&leaves([n]).some(l=>l.visible&&polyTouchesBox(leafPolys(l),l.kind!=="path"||!!l.closed,r));
const selectedSay=()=>{const n=selNodes().length;a11ySay(n?`${n} shape${n===1?"":"s"} selected`:"Deselected")};
function setSel(ids,anchor){S.sels=normaliseSelection(S.layers,ids);if(anchor!==undefined)S.selAnchor=anchor;render()}
function selectAll(){if(isSelTool(S.tool)){S.marq={x0:0,y0:0,x1:COLS,y1:ROWS};render();a11ySay("Whole card selected");return}
  if(!S.layers.length)return;if(S.factory)setLayout(false);if(!["select","direct"].includes(S.tool))setTool("select");setSel(S.layers.map(l=>l.id),null);selectedSay()}
function clearSel(){if(!hasSel())return;S.sels=[];S.selAnchor=null;S.anchors=[];render();a11ySay("Deselected")}
/* Moving the whole selection by dx, dy (arrow keys): a run of nudges is one undo step, as for the marquee and anchors. */
function nudgeSel(dx,dy){const ns=selNodes();if(!ns.length)return;
  if(!nudgeHist||S.history[S.history.length-1]!==nudgeHist){pushHistory();nudgeHist=S.history[S.history.length-1]}
  for(const n of ns)shiftNode(n,dx,dy);compose()}
function removeSel(){const ns=selNodes();if(!ns.length)return;pushHistory();for(const n of ns){const f=findNode(S.layers,n.id);if(f)f.list.splice(f.index,1)}
  pruneEmpty();S.sels=[];compose();a11ySay(ns.length===1?`${ns[0].name} deleted`:`${ns.length} shapes deleted`)}
/* A compound left with nothing in it goes too. */
const pruneEmpty=()=>{const walk=list=>{for(let i=list.length-1;i>=0;i--){const n=list[i];if(isCompound(n)){walk(n.children);if(!n.children.length)list.splice(i,1)}}};walk(S.layers)};
function duplicateSel(){const ns=selNodes();if(!ns.length)return;pushHistory();const made=[];
  for(const n of [...ns].reverse()){const f=findNode(S.layers,n.id),c=cloneNode(n,uid);c.name=n.name+" copy";shiftNode(c,1,-1);f.list.splice(f.index+1,0,c);made.push(c.id)}
  S.sels=made.reverse();setTool("select");compose();a11ySay(made.length===1?"Duplicated":`${made.length} shapes duplicated`)}
/* Up or down the stack (one step, or to the front or back), each layer within its own list: the top of the card or its compound. */
function restack(dir,edge){const ns=selNodes();if(!ns.length)return;pushHistory();const before=JSON.stringify(S.layers);
  const lists=new Map();for(const n of ns){const f=findNode(S.layers,n.id);if(!lists.has(f.list))lists.set(f.list,[]);lists.get(f.list).push(n.id)}
  for(const[list,ids]of lists){const next=edge?toEdge(list,ids,dir):reorder(list,ids,dir);list.splice(0,list.length,...next)}
  if(JSON.stringify(S.layers)===before){S.history.pop();a11ySay(dir>0?"Already at the front":"Already at the back");return}
  compose();a11ySay(edge?(dir>0?"Brought to the front":"Sent to the back"):(dir>0?"Brought forward":"Sent backward"))}
/* Invert for several layers at once: on for all unless every one is already inverted. Inside a compound it is the compound's. */
function invertSel(){const ns=selNodes().filter(n=>!findNode(S.layers,n.id).parent);if(!ns.length){toast("Invert belongs to the compound");return}
  pushHistory();const on=!ns.every(n=>n.inverted);for(const n of ns){if(on)n.inverted=true;else delete n.inverted}compose();a11ySay(on?"Inverted, clears holes":"Normal, punches holes")}
/* Pathfinder: a mode button makes the selected layers a compound; with one compound selected it changes that compound's mode. */
function pathfinder(mode){const ns=selNodes();
  if(ns.length===1&&isCompound(ns[0])){if(ns[0].mode===mode)return;pushHistory();ns[0].mode=mode;compose();a11ySay(`${ns[0].name}: ${MODE_LABELS[mode]}`);return}
  if(ns.length<2){toast("Select two or more shapes");return}
  pushHistory();const res=makeCompound(S.layers,ns.map(n=>n.id),mode,uid());
  if(!res.ok){S.history.pop();toast(res.error);return}
  S.sels=[res.compound.id];S.collapsed.delete(res.compound.id);if(S.tool!=="select")setTool("select");compose();a11ySay(`${MODE_LABELS[mode]}: compound of ${res.compound.children.length} shapes`)}
function releaseSel(){const cs=selNodes().filter(isCompound);if(!cs.length)return;pushHistory();const ids=[];
  for(const c of cs){const kids=releaseCompound(S.layers,c.id);if(kids)ids.push(...kids.map(k=>k.id))}
  S.sels=ids;compose();a11ySay(`Released ${ids.length} shapes`)}
function expandSel(){const cs=selNodes().filter(isCompound);if(cs.length!==1)return;const c=cs[0],why=expandBlocker(c);if(why){toast(why);return}
  let out=null;try{out=expandCompound(c,uid,{strokeWidth:c.children[0]?.strokeWidth??1})}catch{toast("Couldn’t expand that shape");return}
  if(!out){toast("Nothing to expand: the result is empty");return}
  pushHistory();const f=findNode(S.layers,c.id);f.list.splice(f.index,1,out);S.sels=[out.id];compose();toast("Expanded");a11ySay(`${c.name} expanded into ${isCompound(out)?out.children.length+" paths":"a path"}`)}
/* ============ anchor points: Direct Selection (A) and Convert Anchor Point (Shift+C) ============ */
/* Path points live in the layer's own space; the pointer is in card space, so it goes through untf() on the way in and
   tf() on the way out. S.anchors holds the selected point indexes of the selected layer. A rectangle, ellipse, polygon or
   star shows the points it would have as a path, and becomes that path the first time one of them is changed. */
const ANCHOR_TOOLS=["direct","convert"],isAnchorTool=t=>ANCHOR_TOOLS.includes(t);
S.anchors=[];S.anchorLayer=null;
const anchorsOf=l=>l.kind==="path"?l.points:CONVERTIBLE.includes(l.kind)?shapeAnchors(l).points:null;
/* Turns a shape into a path in place: same id, name, transform, fill, outline, visibility and inverted state. */
const asPath=l=>{if(l.kind==="path"||!CONVERTIBLE.includes(l.kind))return l;const sp=shapeAnchors(l);
  for(const k of["w","h","rx","ry","sides","radius","points","outer","inner"])delete l[k];l.kind="path";l.points=sp.points;l.closed=sp.closed;toast("Converted to a path");return l};
function convertToPath(id){const l=byId(id);if(!l||!CONVERTIBLE.includes(l.kind))return;pushHistory();asPath(l);compose();a11ySay(`${l.name} is now a path`)}
const showHandles=i=>S.tool==="convert"||S.anchors.includes(i);
/* The selected anchor or handle under the pointer: {i, h} with h "in", "out" or null for the anchor itself. */
const anchorHit=(l,p)=>{const pts=anchorsOf(l);if(!pts)return null;const T=q=>tf(l.transform,q),near=q=>Math.hypot(q.x-p.x,q.y-p.y)<.5;
  for(let i=pts.length-1;i>=0;i--)if(showHandles(i))for(const h of["out","in"])if(pts[i][h]&&near(T(pts[i][h])))return{i,h};
  for(let i=pts.length-1;i>=0;i--)if(near(T(pts[i])))return{i,h:null};return null};
function drawAnchors(l){const pts=anchorsOf(l);if(!pts)return;const T=q=>tf(l.transform,q);
  pts.forEach((a,i)=>{if(!showHandles(i))return;const A=T(a);for(const h of["in","out"])if(a[h]){const H=T(a[h]);gUI.append(el("line",{x1:A.x,y1:A.y,x2:H.x,y2:H.y,class:"hline"}));gUI.append(el("ellipse",{cx:H.x,cy:H.y,rx:.2,ry:.18,class:"hdot"}))}});
  // squares at true size on screen: a cell is 4.5 wide by 5 tall, so .44 by .4 cell units
  pts.forEach((a,i)=>{const A=T(a);gUI.append(el("rect",{x:A.x-.22,y:A.y-.2,width:.44,height:.4,class:"anchor"+(S.anchors.includes(i)?" on":"")}))})}
/* A pointer delta (card space) as a delta in the layer's space. */
const localDelta=(l,dx,dy)=>{const a=untf(l.transform,{x:0,y:0}),b=untf(l.transform,{x:dx,y:dy});return{x:b.x-a.x,y:b.y-a.y}};
function nudgeAnchors(dx,dy){const l=byId(S.sel);if(!l||!anchorsOf(l))return;
  if(!nudgeHist||S.history[S.history.length-1]!==nudgeHist){pushHistory();nudgeHist=S.history[S.history.length-1]}
  asPath(l);const d=localDelta(l,dx,dy);l.points=l.points.map((q,i)=>S.anchors.includes(i)?moveAnchor(q,d.x,d.y):q);compose()}
function deleteAnchors(){const l=byId(S.sel);const pts=l&&anchorsOf(l);if(!pts)return;
  const keep=removeAnchors(pts,S.anchors);if(!keep){toast("A path needs at least two points");return}
  const n=S.anchors.length;pushHistory();asPath(l);l.points=keep;S.anchors=[];compose();a11ySay(n===1?"Point deleted":`${n} points deleted`)}
function paint(c,d,v){if(c<0||d<0||c>=COLS||d>=ROWS)return;const r=logRow(d);const i=r*COLS+c;if(S.raster[i]===v)return;S.raster[i]=v;if(v)ripple(c,r)}
function addLayer(l){pushHistory();S.layers.push(l);S.sel=l.id;setTool("select");compose();}
card.addEventListener("pointerdown",e=>{
  const p=toCard(e);card.setPointerCapture(e.pointerId);
  if(S.tool==="pencil"||S.tool==="eraser"){pushHistory();paint(Math.floor(p.x),Math.floor(p.y),S.tool==="pencil"?1:0);drag={kind:"paint",last:p};compose();return}
  if(isSelTool(S.tool)){const cx=Math.floor(p.x),cy=Math.floor(p.y);
    // inside the selection: move it (one undo step for the whole drag; Escape puts it back)
    if(overSel(p)){pushHistory();drag={kind:"marqmove",start:{x:cx,y:cy},dx:0,dy:0,base:new Uint8Array(S.raster),sel0:S.marq,hist:S.history[S.history.length-1]};card.style.cursor="move";card.classList.add("moving");return}
    if(S.tool==="lasso"){S.marq=null;drag={kind:"lasso",pts:[p]};render();return}
    S.marq={x0:Math.max(0,Math.min(COLS,cx)),y0:Math.max(0,Math.min(ROWS,cy)),x1:Math.max(0,Math.min(COLS,cx)),y1:Math.max(0,Math.min(ROWS,cy))};drag={kind:"marq"};render();return}
  // pen: a click places a corner point; dragging before letting go pulls out handles and makes it smooth
  if(S.tool==="pen"){if(e.detail===2){penFinish(true);return}S.pen.push(snap(p));drag={kind:"pen"};render();return}
  if(isAnchorTool(S.tool)){let l=byId(S.sel),ah=l&&anchorHit(l,p);
    // a click on another layer selects it (and may land on one of its points straight away)
    if(!ah){const h=hitLeaf(p);if(h&&h.id!==S.sel){S.sel=h.id;S.anchors=[];S.anchorLayer=h.id;l=h;ah=anchorHit(h,p);if(!anchorsOf(h))toast("Type and SVG layers have no anchor points")}}
    if(ah){pushHistory();const hist=S.history[S.history.length-1];
      // a handle: a smooth point keeps its handles in line unless Alt is held (or the convert tool is in use)
      if(ah.h){drag={kind:"handle",id:l.id,i:ah.i,h:ah.h,linked:S.tool==="direct"&&!e.altKey&&isSmooth(anchorsOf(l)[ah.i]),hist,moved:false};return}
      if(S.tool==="convert"){drag={kind:"convert",id:l.id,i:ah.i,start:p,hist,moved:false};return}
      if(e.shiftKey)S.anchors=S.anchors.includes(ah.i)?S.anchors.filter(x=>x!==ah.i):[...S.anchors,ah.i];else if(!S.anchors.includes(ah.i))S.anchors=[ah.i];
      drag={kind:"anchors",id:l.id,start:p,p0:clonePoints(anchorsOf(l)),hist,moved:false};render();return}
    // anywhere else: drag a box round points; a click selects the layer under it, or nothing
    drag={kind:"amarq",start:p,last:p,shift:e.shiftKey,onSel:!!S.sel&&hitLeaf(p)?.id===S.sel};render();return}
  if(S.tool==="text"){addLayer({...base("Type"),kind:"text",text:"KNIT",size:7,font:"'Barlow Condensed','Arial Narrow',sans-serif",bold:true,transform:{x:snap(p).x,y:snap(p).y,scaleX:1,scaleY:1,rotation:0}});return}
  if(S.tool==="select"){const sel=byId(S.sel),add=e.shiftKey||e.ctrlKey||e.metaKey||S.multiTap;
    if(sel&&!add){const b=bounds(sel);const near=q=>Math.hypot(q.x-p.x,q.y-p.y)<.9;
      if(near({x:b.x+b.w,y:b.y+b.h})){pushHistory();drag={kind:"scale",start:p,id:sel.id,t0:{...sel.transform},b0:b};return}
      if(near({x:b.x+b.w/2,y:b.y+b.h+2})){pushHistory();drag={kind:"rotate",start:p,id:sel.id,t0:{...sel.transform},b0:b};return}}
    // several layers (or a compound): the combined box's handles scale and turn them together
    else if(hasSel()&&!add){const b=selBox(),near=q=>b&&Math.hypot(q.x-p.x,q.y-p.y)<.9;
      if(near({x:b.x+b.w,y:b.y+b.h})){pushHistory();drag={kind:"gscale",start:p,b0:b,items:snapLeaves(),hist:S.history[S.history.length-1]};return}
      if(near({x:b.x+b.w/2,y:b.y+b.h+2})){pushHistory();drag={kind:"grotate",start:p,b0:b,items:snapLeaves(),hist:S.history[S.history.length-1]};return}}
    const h=hit(p);
    // Shift, Ctrl or ⌘ (or Select multiple on a phone): a click adds or takes away a shape; a drag on empty card adds a box's worth
    if(add){if(h){S.sels=toggleId(S.sels,h.id);S.selAnchor=h.id;render();selectedSay();return}
      drag={kind:"smarq",start:p,last:p,add:true,moved:false};render();return}
    // on a selected layer: drag the whole selection. On another layer: select it alone and drag it. On empty card: a marquee
    if(overSelLayer(p)||h){if(!overSelLayer(p))S.sel=h.id;pushHistory();drag={kind:"gmove",start:p,items:snapLeaves(),hist:S.history[S.history.length-1],moved:false};render();return}
    drag={kind:"smarq",start:p,last:p,add:false,moved:false};render();return}
  drag={kind:"shape",start:snap(p),last:snap(p)};
},{signal:sig});
function ghost(p){gGhost.innerHTML="";if(!p||!(S.tool==="pencil"||S.tool==="eraser"))return;const c=Math.floor(p.x),r=Math.floor(p.y);if(c<0||r<0||c>=COLS||r>=ROWS)return;gGhost.append(el("circle",{cx:c+.5,cy:r+.5,r:.4,class:"ghost"+(S.tool==="eraser"?" erase":"")}))}
card.addEventListener("pointermove",e=>{
  const p=toCard(e);hover=p;ghost(p);
  if(!drag){if(S.pen.length)render();if(isSelTool(S.tool)&&!pan)card.style.cursor=overSel(p)?"move":"crosshair";return}
  if(drag.kind==="paint"){const st=Math.ceil(Math.hypot(p.x-drag.last.x,p.y-drag.last.y)*2)+1;for(let i=0;i<=st;i++){const t=i/st;paint(Math.floor(drag.last.x+(p.x-drag.last.x)*t),Math.floor(drag.last.y+(p.y-drag.last.y)*t),S.tool==="pencil"?1:0)}drag.last=p;compose();return}
  if(drag.kind==="marq"){S.marq.x1=Math.max(0,Math.min(COLS,Math.ceil(p.x)));S.marq.y1=Math.max(0,Math.min(ROWS,Math.ceil(p.y)));if(S.marq.x1===S.marq.x0)S.marq.x1=S.marq.x0+1;if(S.marq.y1===S.marq.y0)S.marq.y1=S.marq.y0+1;render();return}
  if(drag.kind==="marqmove"){const dx=Math.floor(p.x)-drag.start.x,dy=Math.floor(p.y)-drag.start.y;if(dx!==drag.dx||dy!==drag.dy){drag.dx=dx;drag.dy=dy;moveFrom(drag,dx,dy)}return}
  if(drag.kind==="lasso"){const q=drag.pts[drag.pts.length-1];if(Math.hypot(p.x-q.x,p.y-q.y)>.15){drag.pts.push(p);render()}return}
  if(drag.kind==="pen"){const a=S.pen[S.pen.length-1];if(!a||(!a.out&&Math.hypot(p.x-a.x,p.y-a.y)<.3))return;S.pen[S.pen.length-1]=makeSmooth(a,p);render();return}
  if(drag.kind==="amarq"){drag.last=p;render();return}
  if(drag.kind==="smarq"){drag.last=p;if(Math.hypot(p.x-drag.start.x,p.y-drag.start.y)>.2)drag.moved=true;render();return}
  if(drag.kind==="gmove"){const d=snap({x:p.x-drag.start.x,y:p.y-drag.start.y});if(!drag.moved&&!d.x&&!d.y)return;drag.moved=true;for(const it of drag.items){it.l.transform.x=it.t0.x+d.x;it.l.transform.y=it.t0.y+d.y}compose();return}
  if(drag.kind==="gscale"){const b=drag.b0;let fx=Math.max(.05,(p.x-b.x)/Math.max(b.w,.01)),fy=Math.max(.05,(p.y-b.y)/Math.max(b.h,.01));
    // shapes turned to an odd angle can only scale evenly (unequal scaling would shear them)
    if(e.shiftKey||!canScaleFreely(drag.items.map(it=>it.t0)))fx=fy=Math.max(fx,fy);
    for(const it of drag.items)it.l.transform=scaleTransform(it.t0,{x:b.x,y:b.y},fx,fy);drag.moved=true;compose();return}
  if(drag.kind==="grotate"){const cx=drag.b0.x+drag.b0.w/2,cy=drag.b0.y+drag.b0.h/2;const a0=Math.atan2(drag.start.y-cy,drag.start.x-cx),a1=Math.atan2(p.y-cy,p.x-cx);let deg=(a1-a0)*180/Math.PI;if(e.shiftKey)deg=Math.round(deg/15)*15;
    for(const it of drag.items)it.l.transform=rotateTransform(it.t0,{x:cx,y:cy},deg);drag.moved=true;compose();return}
  const l=byId(drag.id);
  if(!l&&drag.kind!=="shape")return;
  // anchors move together, by whole half cells like shapes do, worked out from where the drag started
  if(drag.kind==="anchors"){const d=snap({x:p.x-drag.start.x,y:p.y-drag.start.y});if(!drag.moved&&!d.x&&!d.y)return;
    asPath(l);const m=localDelta(l,d.x,d.y);l.points=drag.p0.map((q,i)=>S.anchors.includes(i)?moveAnchor(q,m.x,m.y):q);drag.moved=true;compose();return}
  if(drag.kind==="handle"){asPath(l);l.points[drag.i]=moveHandle(l.points[drag.i],drag.h,untf(l.transform,p),drag.linked);drag.moved=true;compose();return}
  if(drag.kind==="convert"){if(!drag.moved&&Math.hypot(p.x-drag.start.x,p.y-drag.start.y)<.3)return;asPath(l);l.points[drag.i]=makeSmooth(l.points[drag.i],untf(l.transform,p));drag.moved=true;compose();return}
  if(drag.kind==="move"){const d=snap({x:p.x-drag.start.x,y:p.y-drag.start.y});l.transform.x=drag.t0.x+d.x;l.transform.y=drag.t0.y+d.y;compose();return}
  if(drag.kind==="scale"){const fx=Math.max(.05,(p.x-drag.b0.x)/Math.max(drag.b0.w,.01)),fy=Math.max(.05,(p.y-drag.b0.y)/Math.max(drag.b0.h,.01));const f=e.shiftKey?Math.max(fx,fy):null;l.transform.scaleX=drag.t0.scaleX*(f??fx);l.transform.scaleY=drag.t0.scaleY*(f??fy);compose();return}
  if(drag.kind==="rotate"){const cx=drag.b0.x+drag.b0.w/2,cy=drag.b0.y+drag.b0.h/2;const a0=Math.atan2(drag.start.y-cy,drag.start.x-cx),a1=Math.atan2(p.y-cy,p.x-cx);let deg=drag.t0.rotation+(a1-a0)*180/Math.PI;if(e.shiftKey)deg=Math.round(deg/15)*15;l.transform.rotation=deg;compose();return}
  if(drag.kind==="shape"){drag.last=snap(p);render()}
},{signal:sig});
const endDrag=()=>{
  if(!drag)return;
  const wasDrag=drag;
  if(drag.kind==="shape"){const a=drag.start,b=drag.last,x=Math.min(a.x,b.x),y=Math.min(a.y,b.y),w=Math.abs(b.x-a.x),h=Math.abs(b.y-a.y);drag=null;
    if(S.tool==="line")addLayer({...base("Line",{fill:false,stroke:true}),kind:"path",points:[a,b],closed:false});
    else if(w>.4&&h>.4){const t={x,y,scaleX:1,scaleY:1,rotation:0},tc={...t,x:x+w/2,y:y+h/2};
      if(S.tool==="rect")addLayer({...base("Rectangle"),kind:"rect",w,h,transform:t});
      if(S.tool==="ellipse")addLayer({...base("Ellipse"),kind:"ellipse",rx:w/2,ry:h/2,transform:tc});
      if(S.tool==="polygon")addLayer({...base("Hexagon"),kind:"polygon",sides:6,radius:Math.min(w,h)/2,transform:tc});
      if(S.tool==="star")addLayer({...base("Star"),kind:"star",points:5,outer:Math.min(w,h)/2,inner:Math.min(w,h)/4.5,transform:tc})}
    render();drawKnitNow();return}
  drag=null;
  if(wasDrag.kind==="marq"){const r=marqRect();if(r&&(!r.w||!r.h))S.marq=null;a11ySay(S.marq?`${selSize()} selected`:"Deselected")}
  if(wasDrag.kind==="lasso"){S.marq=lassoSel(wasDrag.pts,COLS,ROWS);a11ySay(S.marq?`${selSize()} selected`:"Deselected")}
  if(wasDrag.kind==="marqmove"){card.classList.remove("moving");if(!wasDrag.dx&&!wasDrag.dy){if(S.history[S.history.length-1]===wasDrag.hist)S.history.pop()}else a11ySay(`Moved ${moved(wasDrag.dx,wasDrag.dy)}`)}
  // anchor edits are one undo step per drag; a click that changed nothing leaves no step behind
  if(["anchors","handle","convert"].includes(wasDrag.kind)){const unstep=()=>{if(S.history[S.history.length-1]===wasDrag.hist)S.history.pop()};
    if(wasDrag.kind==="convert"&&!wasDrag.moved){const l=byId(wasDrag.id),a=l&&anchorsOf(l)?.[wasDrag.i];
      // Convert Anchor Point, click: a point with handles becomes a corner
      if(a&&(a.in||a.out)){asPath(l);l.points[wasDrag.i]=makeCorner(l.points[wasDrag.i]);compose();a11ySay("Corner point")}else unstep()}
    else if(!wasDrag.moved)unstep()}
  if(["gmove","gscale","grotate"].includes(wasDrag.kind)&&!wasDrag.moved&&S.history[S.history.length-1]===wasDrag.hist)S.history.pop(); // a click that moved nothing
  if(wasDrag.kind==="gmove"&&wasDrag.moved&&selNodes().length>1)a11ySay(`${selNodes().length} shapes moved`);
  if(wasDrag.kind==="smarq"){if(wasDrag.moved){const r=boxFrom(wasDrag.start,wasDrag.last),got=S.layers.filter(n=>touchesBox(n,r)).map(n=>n.id);
      S.sels=normaliseSelection(S.layers,wasDrag.add?unionIds(S.sels,got):got);S.selAnchor=got[got.length-1]??S.selAnchor;selectedSay()}
    else if(!wasDrag.add)clearSel()}
  if(wasDrag.kind==="amarq"){const l=byId(S.sel),a=wasDrag.start,b=wasDrag.last;
    if(Math.abs(b.x-a.x)<.2&&Math.abs(b.y-a.y)<.2){if(!wasDrag.onSel){S.sel=hitLeaf(a)?.id??null}if(!wasDrag.shift)S.anchors=[]}
    else if(l&&anchorsOf(l)){const x0=Math.min(a.x,b.x),x1=Math.max(a.x,b.x),y0=Math.min(a.y,b.y),y1=Math.max(a.y,b.y);
      const inside=anchorsOf(l).map((q,i)=>[i,tf(l.transform,q)]).filter(([,q])=>q.x>=x0&&q.x<=x1&&q.y>=y0&&q.y<=y1).map(([i])=>i);
      S.anchors=wasDrag.shift?[...new Set([...S.anchors,...inside])]:inside;if(inside.length)a11ySay(`${S.anchors.length} point${S.anchors.length===1?"":"s"} selected`)}}
  render();if(!["shape","marq","lasso","amarq","smarq","pen"].includes(wasDrag.kind))drawKnitNow();
};
card.addEventListener("pointerup",endDrag,{signal:sig});card.addEventListener("pointercancel",endDrag,{signal:sig}); // a touch can be cancelled by the system
card.addEventListener("pointerleave",()=>{hover=null;ghost(null)},{signal:sig});
let nudgeHist=null; // the history entry the current run of arrow-key nudges started
function penFinish(closed){if(S.pen.length<2){S.pen=[];render();return}const pts=S.pen;S.pen=[];addLayer({...base("Pen path",{fill:closed&&S.fill,stroke:S.stroke||!closed}),kind:"path",points:pts,closed})}
/* Hide panels (F): on a desktop or tablet everything but the card and this button goes, and the card is refitted to the
   room it leaves once the panels have slid away; Escape also brings them back. On a phone the button opens the panels sheet. */
const toggleFocus=()=>{if(PHONE.matches){sheetIsOpen()?closeSheet():openSheet();return}appRoot.classList.toggle("focus");syncFocusBtn();setTimeout(fitZoom,460);saveSoon()};
const syncFocusBtn=()=>{const b=document.getElementById("focusBtn"),ph=PHONE.matches,on=appRoot.classList.contains("focus"),t=ph?"Panels":on?"Show panels":"Hide panels";
  b.setAttribute("aria-label",t);b.title=ph?t:`${t} (F)`;if(ph)b.removeAttribute("aria-pressed");else b.setAttribute("aria-pressed",String(on))};
document.getElementById("focusBtn").onclick=toggleFocus;
window.addEventListener("keydown",e=>{
  // Ctrl+S and Ctrl+O (⌘ on a Mac) save and open pattern files, even from a text field, instead of the browser's own
  if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&(e.key==="s"||e.key==="o"||e.key==="S"||e.key==="O")){e.preventDefault();if(dialogOpen())return;if(e.key.toLowerCase()==="s")savePatternFile();else patternInput.click();return}
  if(e.target.tagName==="INPUT"||e.target.tagName==="SELECT"||e.target.tagName==="TEXTAREA")return;
  if(dialogOpen())return; // the laser and share dialogs are modal: shortcuts for the card behind them wait
  if(e.key==="f"&&!(e.metaKey||e.ctrlKey||e.altKey)){toggleFocus();return}
  if(e.key==="Escape"&&!PHONE.matches&&appRoot.classList.contains("focus")&&!drag&&!S.pen.length){toggleFocus();return}
  if(e.key==="Escape"&&drag){if(cancelMove()){e.preventDefault();return}if(drag.kind==="lasso"){drag=null;render();a11ySay("Cancelled");return}}
  if(S.tool==="pen"){if(e.key==="Enter")penFinish(!e.shiftKey);if(e.key==="Escape"){S.pen=[];render()}}
  // Escape with shapes selected (and nothing else under way) deselects them
  else if(e.key==="Escape"&&!drag&&hasSel()&&!S.marq&&!overlays.length){clearSel();return}
  const mod=e.metaKey||e.ctrlKey,k=e.key.toLowerCase();
  // Ctrl+A select all, Ctrl+Shift+A deselect, Ctrl+] / Ctrl+[ forward and backward, with Shift to the front and back (./keys.ts)
  const cmd=commandForKey({key:e.key,code:e.code,mod,shift:e.shiftKey,alt:e.altKey});
  if(cmd&&!drag){e.preventDefault();if(cmd==="selectAll")selectAll();else if(cmd==="deselect"){if(S.marq&&isSelTool(S.tool))marqOp("none");else clearSel()}
    else restack(cmd==="forward"||cmd==="front"?1:-1,cmd==="front"||cmd==="back");return}
  // M picks the selection tool chosen last; M again (or Shift+M) switches between marquee and lasso
  if(k==="m"&&!mod&&!e.altKey){const last=S.groupLast.marquee;if(!drag)setTool(isSelTool(S.tool)||e.shiftKey?SEL_TOOLS[(SEL_TOOLS.indexOf(last)+1)%SEL_TOOLS.length]:last);return}
  if(!mod&&!e.altKey&&toolForKey(e.key)&&!drag)setTool(toolForKey(e.key));
  if((e.key==="Delete"||e.key==="Backspace")){if(isAnchorTool(S.tool)&&S.sel&&S.anchors.length){e.preventDefault();deleteAnchors()}else if(S.marq)marqOp("clear");else if(hasSel()){e.preventDefault();removeSel()}}
  if(mod&&k==="c"){if(S.marq){e.preventDefault();marqOp("copy")}else if(hasSel()){e.preventDefault();copyLayer(false)}}
  if(mod&&k==="x"&&hasSel()&&!S.marq){e.preventDefault();copyLayer(true)}
  if(mod&&k==="v"){if(isSelTool(S.tool)&&S.clip){e.preventDefault();marqOp("paste")}else if(S.layerClip){e.preventDefault();pasteLayers()}else if(S.clip){e.preventDefault();marqOp("paste")}}
  if(mod&&k==="d"&&hasSel()){e.preventDefault();duplicateSel()}
  if(S.marq&&!hasSel()&&["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key)){e.preventDefault();if(drag)return;
    // a run of nudges is one undo step: history is only added when something else has been done since the last nudge
    if(!nudgeHist||S.history[S.history.length-1]!==nudgeHist){pushHistory();nudgeHist=S.history[S.history.length-1]}
    const dx=e.key==="ArrowLeft"?-1:e.key==="ArrowRight"?1:0,dy=e.key==="ArrowUp"?1:e.key==="ArrowDown"?-1:0;marqShift(dx,dy);drawKnitNow();a11ySay(`Moved ${moved(dx,dy)}`)}
  if(e.key==="l"&&!mod){setLayout(!S.factory);return}
  if(e.key==="+"||e.key==="=")setZoom(S.zoom*1.2);if(e.key==="-")setZoom(S.zoom/1.2);if(e.key==="0")fitZoom();
  if((e.metaKey||e.ctrlKey)&&e.key==="z"){e.preventDefault();undo()}
  // arrow keys nudge the selected anchor points (Direct Selection) or else the selected layer; a run of nudges is one undo step
  if(S.sel&&isAnchorTool(S.tool)&&S.anchors.length&&["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key)){e.preventDefault();if(drag)return;const d=e.shiftKey?5:.5;
    nudgeAnchors(e.key==="ArrowLeft"?-d:e.key==="ArrowRight"?d:0,e.key==="ArrowUp"?d:e.key==="ArrowDown"?-d:0);return}
  // arrow keys move the selected shapes, one or several (Shift: five stitches or rows); a run of nudges is one undo step
  if(hasSel()&&!S.marq&&["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key)){e.preventDefault();if(drag)return;const d=e.shiftKey?5:.5;
    nudgeSel(e.key==="ArrowLeft"?-d:e.key==="ArrowRight"?d:0,e.key==="ArrowUp"?d:e.key==="ArrowDown"?-d:0)}
},{signal:sig});

/* ============ copy / paste vector layers ============ */
S.layerClip=null;S.pasteN=0;
try{const j=JSON.parse(localStorage.getItem("pcs-layer-clip")||"null");if(Array.isArray(j))S.layerClip=j}catch{}
/* Copy and cut take every selected shape (a compound with what is in it); paste puts them on top and selects them. */
function copyLayer(cut){const ns=selNodes();if(!ns.length)return;S.layerClip=ns.map(n=>JSON.parse(JSON.stringify(n)));S.pasteN=0;try{localStorage.setItem("pcs-layer-clip",JSON.stringify(S.layerClip))}catch{}
  if(cut){removeSel();toast("Cut")}else toast(ns.length===1?"Copied shape":`Copied ${ns.length} shapes`)}
function pasteLayers(){if(!S.layerClip)return;pushHistory();S.pasteN++;const made=[];
  for(const src of S.layerClip){const c=cloneNode(src,uid);c.name=src.name.replace(/( copy)+$/,"")+" copy";shiftNode(c,S.pasteN,-S.pasteN);S.layers.push(c);made.push(c.id)}
  S.sels=made;setTool("select");compose();toast("Pasted")}
const duplicateLayer=duplicateSel;

/* ============ tools rail ============ */
const ICON={
  hand:'<path d="M8 13V6a1.5 1.5 0 013 0v6m0-7a1.5 1.5 0 013 0v7m0-5a1.5 1.5 0 013 0v8a6 6 0 01-6 6h-1a6 6 0 01-5-3l-3-5a1.5 1.5 0 012.5-1.5L8 13"/>',help:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 015 0c0 1.5-2.5 2-2.5 3.5M12 17h.01"/>',
  select:'<path d="M5 3l14 8-6 2-3 6z" fill="currentColor"/>',direct:'<path d="M5 3l14 8-6 2-3 6z"/><path d="M15.5 16.5h4v4h-4z" fill="currentColor" stroke-width="1.2"/>',
  convert:'<path d="M4 20l8-14 8 14"/><path d="M10.5 3.5h3v3h-3z" fill="currentColor" stroke-width="1.2"/>',pencil:'<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M13 7l3 3"/>',eraser:'<path d="M3 16l9-9 6 6-7 7H7z"/><path d="M7 20h13"/>',
  pen:'<path d="M12 19l7-7-3-3-7 7v3z"/><path d="M5 5l4 4"/><circle cx="5" cy="5" r="1.5"/>',line:'<path d="M4 20L20 4"/>',rect:'<rect x="4" y="5" width="16" height="14"/>',
  ellipse:'<ellipse cx="12" cy="12" rx="8" ry="6"/>',polygon:'<path d="M12 3l8 5v8l-8 5-8-5V8z"/>',star:'<path d="M12 3l2.6 6 6.4.6-4.8 4.3 1.5 6.3L12 17l-5.7 3.2 1.5-6.3L3 9.6l6.4-.6z"/>',
  text:'<path d="M5 6h14M12 6v13M9 19h6"/>',marquee:'<path d="M4 4h4M10 4h4M16 4h4M4 20h4M10 20h4M16 20h4M4 8v4M4 14v4M20 8v4M20 14v4" stroke-dasharray="0"/>',upload:'<path d="M12 16V4m0 0L8 8m4-4l4 4M4 16v4h16v-4"/>',
  lasso:'<path d="M8.5 17.4C5.3 16.4 3 14 3 11.3 3 7.3 7 4 12 4s9 3.3 9 7.3-4 7.3-9 7.3c-1.2 0-2.4-.2-3.5-.5"/><path d="M8.5 17.4c-1 1.5-.7 3 .6 4"/>'
};
const TOOLS=[["hand","Hand","Drag to move around the card. Space+drag or the middle mouse button pans with any tool."],["select","Select","Click a shape to select it; Shift+click adds or removes one, and dragging a box on empty card selects every shape it touches (Ctrl+A selects all, Esc deselects). Drag to move; the corner handle scales (hold Shift for uniform); the stem handle rotates (Shift snaps to 15°). Arrow keys nudge. Ctrl+C / Ctrl+X / Ctrl+V copy, cut and paste shapes; Ctrl+D duplicates."],["direct","Direct select","Click a shape to show its anchor points. Drag a point to move it; Shift+click adds points to the selection, or drag a box round them. Drag a handle to reshape a curve; Alt+drag moves one handle on its own. Arrow keys nudge, Delete removes a point. A rectangle, ellipse, polygon or star becomes a path when you first change one of its points."],["marquee","Marquee","Drag a box round holes. Drag inside to move; Esc cancels. Ctrl+C / Ctrl+V copy and paste."],["lasso","Lasso","Draw round holes. Drag inside to move; Esc cancels. Ctrl+C / Ctrl+V copy and paste."],["pencil","Pencil","Paint holes by hand. Drag to draw."],["eraser","Eraser","Erase hand-painted holes."],
  ["pen","Pen","Click to place a corner point; drag as you place one to make it smooth. Double-click or Enter closes the shape, Shift+Enter leaves it open, Esc cancels."],["convert","Convert point","Click a smooth point to make it a corner. Drag from a corner point to pull out smooth handles. Drag a handle to move it on its own."],["line","Line","Drag a straight line."],["rect","Rect","Drag a box."],["ellipse","Ellipse","Drag a box; the ellipse fits inside."],["polygon","Poly","Drag a box; set the sides in the layer panel."],["star","Star","Drag a box; set the points and inner radius in the layer panel."],["text","Type","Click to place type, then edit it in the layer panel."]];
/* Phone: the rail is a grid along the bottom, so tools are 44px targets and the hover labels go. */
const TOOL_CLS="tool phone:h-11 phone:w-auto phone:min-w-11 phone:rounded-xl phone:[&_small]:hidden phone:[&_svg]:size-[21px]";
const rail=document.getElementById("rail");
/* Single-key shortcuts are in ./keys.ts (TOOL_KEYS); M picks the marquee or lasso, whichever was used last. */
const keyOf=id=>isSelTool(id)?"M":keys(toolKeyLabel(id)||"");
const dressTool=(b,id)=>{const[,label,hint]=TOOLS.find(x=>x[0]===id);b.dataset.tool=id;b.setAttribute("aria-label",label);b.innerHTML=`<svg viewBox="0 0 24 24">${ICON[id]}</svg><small>${label}</small>`;b.title=(isSelTool(id)?label:keys(hint))+` (${keyOf(id)})`};
/* Tools that share a rail button, Illustrator style: Select and Direct select, Marquee and Lasso, Pen and Convert point.
   The button shows whichever of its tools was chosen last; its flyout (the corner triangle, a long press or a right-click)
   offers all of them, as a menu of radio items. */
const GROUPS=[["select","direct"],["marquee","lasso"],["pen","convert"]],GROUP_NAMES={select:"Selection arrows",marquee:"Selection tools",pen:"Pen tools"};
const groupOf=id=>GROUPS.find(g=>g.includes(id));
S.groupLast={};for(const g of GROUPS)S.groupLast[g[0]]=g[0];
const flys=[]; // {g, btn, trig, fly} for each group
const flyItems=f=>[...f.fly.querySelectorAll("[data-sel]")];
/* Beside the rail on a desktop or a phone on its side; above it when the rail runs along the bottom. */
const openFly=f=>{if(!f.fly.hidden)return;closeFlys();const r=f.btn.getBoundingClientRect();f.fly.hidden=false;const fw=f.fly.offsetWidth,fh=f.fly.offsetHeight;
  const below=PHONE.matches&&!LOW.matches,x=below?r.left:r.right+8,y=below?r.top-8-fh:r.top;
  f.fly.style.left=Math.max(8,Math.min(innerWidth-fw-8,x))+"px";f.fly.style.top=Math.max(8,Math.min(innerHeight-fh-8,y))+"px";
  f.trig.setAttribute("aria-expanded","true");const last=S.groupLast[f.g[0]];flyItems(f).forEach(b=>b.setAttribute("aria-checked",String(b.dataset.sel===last)));
  (flyItems(f).find(b=>b.dataset.sel===last)||flyItems(f)[0]).focus({preventScroll:true})};
const closeFly=(f,back)=>{if(f.fly.hidden)return;const had=f.fly.contains(document.activeElement);f.fly.hidden=true;f.trig.setAttribute("aria-expanded","false");if(back&&had)(back===true?f.btn:back).focus({preventScroll:true})};
const closeFlys=()=>flys.forEach(f=>closeFly(f,false));
function toolGroup(g,b){
  const name=GROUP_NAMES[g[0]],flyId=g[0]==="marquee"?"selFly":g[0]+"Fly";
  b.classList.add("phone:flex-1");const grp=document.createElement("div");grp.className="toolgrp";
  const trig=document.createElement("button");trig.className="flytrig";trig.setAttribute("aria-label",name);trig.setAttribute("aria-haspopup","menu");trig.setAttribute("aria-expanded","false");trig.setAttribute("aria-controls",flyId);trig.title=name;trig.innerHTML='<svg viewBox="0 0 6 6" aria-hidden="true"><path d="M6 0v6H0z"/></svg>';
  grp.append(b,trig);rail.append(grp);
  const fly=document.createElement("div");fly.id=flyId;fly.className="flyout";fly.setAttribute("role","menu");fly.setAttribute("aria-label",name);fly.hidden=true;
  const f={g,btn:b,trig,fly};flys.push(f);
  for(const id of g){const[,label]=TOOLS.find(x=>x[0]===id);const it=document.createElement("button");it.dataset.sel=id;it.setAttribute("role","menuitemradio");it.setAttribute("aria-checked","false");it.tabIndex=-1;it.innerHTML=`<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[id]}</svg><span>${label}</span><kbd aria-hidden="true">${keyOf(id)}</kbd>`;it.onclick=()=>{closeFly(f,true);setTool(id)};fly.append(it)}
  appRoot.append(fly);
  trig.onclick=()=>fly.hidden?openFly(f):closeFly(f,trig);
  let pressT=null,pressed=false;const unpress=()=>{clearTimeout(pressT);pressT=null};
  b.addEventListener("pointerdown",e=>{pressed=false;if(e.button)return;unpress();pressT=setTimeout(()=>{pressT=null;pressed=true;openFly(f)},450)},{signal:sig});
  for(const t of["pointerup","pointerleave","pointercancel"])b.addEventListener(t,unpress,{signal:sig});
  b.addEventListener("contextmenu",e=>{e.preventDefault();unpress();openFly(f)},{signal:sig});
  b.onclick=()=>{if(pressed){pressed=false;return}setTool(b.dataset.tool)};
  // the menu keeps its keys to itself, so the card's shortcuts (M, L, arrows) do not fire behind it
  fly.addEventListener("keydown",e=>{const its=flyItems(f),i=its.indexOf(document.activeElement);e.stopPropagation();
    if(e.key==="ArrowDown"||e.key==="ArrowRight"){e.preventDefault();its[(i+1)%its.length].focus()}
    else if(e.key==="ArrowUp"||e.key==="ArrowLeft"){e.preventDefault();its[(i-1+its.length)%its.length].focus()}
    else if(e.key==="Home"||e.key==="End"){e.preventDefault();its[e.key==="Home"?0:its.length-1].focus()}
    else if(e.key==="Escape"||e.key==="Tab"){e.preventDefault();closeFly(f,trig)}},{signal:sig});
}
for(const[id]of TOOLS){const g=groupOf(id);if(g&&g[0]!==id)continue;const b=document.createElement("button");b.className=TOOL_CLS;dressTool(b,id);
  if(g)toolGroup(g,b);else{b.onclick=()=>setTool(id);rail.append(b)}}
document.addEventListener("pointerdown",e=>{for(const f of flys)if(!f.fly.hidden&&!f.fly.contains(e.target)&&!f.trig.contains(e.target)&&!f.btn.contains(e.target))closeFly(f,false)},{capture:true,signal:sig});
window.addEventListener("resize",closeFlys,{signal:sig});
const railRule=document.createElement("hr");railRule.className="phone:hidden";rail.append(railRule);
const up=document.createElement("button");up.className=TOOL_CLS+" yellow";up.setAttribute("aria-label","Upload SVG");up.innerHTML=`<svg viewBox="0 0 24 24">${ICON.upload}</svg><small>SVG</small>`;up.title="Upload a vector file";up.onclick=()=>document.getElementById("svgfile").click();rail.append(up);
const hb=document.createElement("button");hb.className=TOOL_CLS;hb.setAttribute("aria-label","Show tips");hb.innerHTML=`<svg viewBox="0 0 24 24">${ICON.help}</svg><small>Show tips</small>`;hb.onclick=()=>setHint(true);rail.append(hb);
const setHint=on=>{document.getElementById("hint").classList.toggle("off",!on);hb.classList.toggle("hidden",on);try{localStorage.setItem("pcs-hint",on?"1":"0")}catch{}};
document.getElementById("hintClose").onclick=()=>setHint(false);
try{setHint(localStorage.getItem("pcs-hint")!=="0")}catch{setHint(true)}
const setTool=t=>{if(S.factory&&!["pencil","eraser","hand"].includes(t)){setLayout(false);toast("Back to design layout to use that tool")}S.tool=t;S.pen=[];if(!isSelTool(t))S.marq=null;if(!isAnchorTool(t))S.anchors=[];const g=groupOf(t);if(g){S.groupLast[g[0]]=t;const f=flys.find(x=>x.g===g);if(f.btn.dataset.tool!==t)dressTool(f.btn,t)}closeFlys();document.querySelectorAll(".tool[data-tool]").forEach(b=>{const on=b.dataset.tool===t;b.classList.toggle("on",on);b.setAttribute("aria-pressed",on)});const T=TOOLS.find(x=>x[0]===t);document.getElementById("hintText").innerHTML=`<b class="font-medium text-brand-blue">${T[1]}</b> &nbsp; ${keys(T[2])}`;card.style.cursor=t==="hand"?"grab":t==="select"||isAnchorTool(t)?"default":t==="pencil"||t==="eraser"?"none":"crosshair";stage.classList.toggle("hand",t==="hand");ghost(hover);render()};

/* ============ panning ============ */
let pan=null,spaceDown=false;
window.addEventListener("keydown",e=>{if(e.code==="Space"&&!e.target.closest("input,select,textarea,button,a,summary,[role=tab]")){spaceDown=true;e.preventDefault()}},{signal:sig});
window.addEventListener("keyup",e=>{if(e.code==="Space")spaceDown=false},{signal:sig});
document.querySelector(".stage").addEventListener("pointerdown",e=>{const st=e.currentTarget;if(e.target.closest(".hint,.zoom,.ctxbar"))return;if(e.button===1||spaceDown||S.tool==="hand"||!card.contains(e.target)){pan={x:e.clientX,y:e.clientY,sl:st.scrollLeft,st:st.scrollTop,cur:card.style.cursor};card.style.cursor="grabbing";st.classList.add("panning");gGhost.innerHTML="";st.setPointerCapture(e.pointerId);e.preventDefault();e.stopPropagation()}},{capture:true,signal:sig});
document.querySelector(".stage").addEventListener("pointermove",e=>{if(!pan)return;const st=e.currentTarget;st.scrollLeft=pan.sl-(e.clientX-pan.x);st.scrollTop=pan.st-(e.clientY-pan.y);e.stopPropagation()},{capture:true,signal:sig});
const endPan=e=>{if(!pan)return;card.style.cursor=pan.cur;pan=null;e.currentTarget.classList.remove("panning")};
document.querySelector(".stage").addEventListener("pointerup",endPan,{capture:true,signal:sig});document.querySelector(".stage").addEventListener("pointercancel",endPan,{capture:true,signal:sig});

/* ============ layout ============ */
function setLayout(f){if(S.factory===f)return;S.factory=f;S.marq=null;if(f&&!["pencil","eraser","hand"].includes(S.tool)){S.tool="pencil";document.querySelectorAll(".tool[data-tool]").forEach(b=>b.classList.toggle("on",b.dataset.tool==="pencil"))}buildCard();render();toast(f?"Factory layout: as cut. Pencil and eraser only.":"Design layout")}
document.getElementById("layoutDesign").onclick=()=>setLayout(false);document.getElementById("layoutFactory").onclick=()=>setLayout(true);

/* ============ zoom ============ */
S.zoom=1;const stage=document.querySelector(".stage");
/* 5% is low enough for a 200 row card to fit a phone held sideways. */
const setZoom=z=>{const b=document.getElementById("board");const fx=(stage.scrollLeft+stage.clientWidth/2)/Math.max(1,b.scrollWidth),fy=(stage.scrollTop+stage.clientHeight/2)/Math.max(1,b.scrollHeight);S.zoom=Math.max(.05,Math.min(4,z));card.setAttribute("width",W*S.zoom);card.setAttribute("height",H*S.zoom);stage.scrollLeft=fx*b.scrollWidth-stage.clientWidth/2;stage.scrollTop=fy*b.scrollHeight-stage.clientHeight/2;document.getElementById("zPct").value=Math.round(S.zoom*100)+"%"};
document.getElementById("zPct").addEventListener("change",e=>{const v=parseFloat(e.target.value);if(v>0)setZoom(v/100);else setZoom(S.zoom)},{signal:sig});
/* The `tablet`, `phone` and `phone-landscape` screens in tailwind.config.ts. Keep these queries in step with them. */
const TABLET=matchMedia("(max-width:1100px)"),PHONE=matchMedia("(max-width:900px)"),LOW=matchMedia("(max-height:520px)");
/* On a tablet or phone the tips, zoom bar and (on a phone) the header and tool rail float over the stage. The card is fitted
   to the space they leave, measured from where those elements really are, so none of them sits on top of it. */
const cardSpace=()=>{
  if(!TABLET.matches)return null;
  const box=n=>n.getBoundingClientRect(),vw=stage.clientWidth,vh=stage.clientHeight;
  const head=box(document.querySelector("#app>header")),hint=box(document.getElementById("hint")),zoom=box(document.getElementById("zoom")),tools=box(rail);
  if(!PHONE.matches){const st=box(stage);return{l:st.left+12,t:Math.max(st.top,hint.height?hint.bottom:0)+10,r:st.right-12,b:zoom.top-10}}
  if(LOW.matches)return{l:tools.right+10,t:head.bottom-4,r:Math.min(vw-10,zoom.left-10),b:vh-8}; // tools down the left, zoom bar bottom right
  return{l:12,t:Math.max(head.bottom-8,hint.height?hint.bottom+10:0),r:vw-12,b:Math.min(zoom.top,tools.top)-10};
};
const fitZoom=()=>{const s=cardSpace();setZoom(s?Math.min((s.b-s.t)/H,(s.r-s.l)/W):(stage.clientHeight-120)/H);centreCard()};
const centreCard=()=>{requestAnimationFrame(()=>{const s=cardSpace();
  // layout offsets, not the on-screen box: the card's entrance animation moves that box while it plays
  if(s){const w=card.parentElement,st=stage.getBoundingClientRect();stage.scrollLeft=w.offsetLeft+w.offsetWidth/2-((s.l+s.r)/2-st.left);stage.scrollTop=w.offsetTop+w.offsetHeight/2-((s.t+s.b)/2-st.top);return}
  const b=document.getElementById("board");stage.scrollLeft=(b.scrollWidth-stage.clientWidth)/2;stage.scrollTop=Math.max(0,(b.scrollHeight-stage.clientHeight)/2-120)})};
document.getElementById("zIn").onclick=()=>setZoom(S.zoom*1.2);document.getElementById("zOut").onclick=()=>setZoom(S.zoom/1.2);document.getElementById("zFit").onclick=fitZoom;
stage.addEventListener("wheel",e=>{if(!(e.ctrlKey||e.metaKey))return;e.preventDefault();setZoom(S.zoom*(e.deltaY<0?1.1:1/1.1))},{passive:false,signal:sig});

/* ============ svg upload ============ */
document.getElementById("svgfile").addEventListener("change",async e=>{
  const f=e.target.files[0];if(!f)return;const text=await f.text();e.target.value="";
  const doc=new DOMParser().parseFromString(text,"image/svg+xml"),root=doc.documentElement;
  const vb=(root.getAttribute("viewBox")||"").split(/[\s,]+/).map(Number);let viewBox={x:0,y:0,w:100,h:100};
  if(vb.length===4&&vb.every(n=>!isNaN(n)))viewBox={x:vb[0],y:vb[1],w:vb[2],h:vb[3]};else viewBox={x:0,y:0,w:parseFloat(root.getAttribute("width")||100),h:parseFloat(root.getAttribute("height")||100)};
  const paths=[];doc.querySelectorAll("path").forEach(p=>{const d=p.getAttribute("d");if(d)paths.push(d)});
  doc.querySelectorAll("rect").forEach(r=>{const x=+r.getAttribute("x")||0,y=+r.getAttribute("y")||0,w=+r.getAttribute("width")||0,h=+r.getAttribute("height")||0;paths.push(`M${x},${y}h${w}v${h}h${-w}Z`)});
  doc.querySelectorAll("circle,ellipse").forEach(c=>{const cx=+c.getAttribute("cx")||0,cy=+c.getAttribute("cy")||0,rx=+(c.getAttribute("rx")||c.getAttribute("r")||0),ry=+(c.getAttribute("ry")||c.getAttribute("r")||0);paths.push(`M${cx-rx},${cy}a${rx},${ry} 0 1,0 ${rx*2},0a${rx},${ry} 0 1,0 ${-rx*2},0Z`)});
  doc.querySelectorAll("polygon,polyline").forEach(p=>{const pts=(p.getAttribute("points")||"").trim();if(pts)paths.push("M"+pts.replace(/\s+/g," L")+(p.tagName==="polygon"?"Z":""))});
  if(!paths.length){toast("No paths found in that SVG");return}
  addLayer({...base(f.name.replace(/\.svg$/i,"")),kind:"svg",paths,viewBox,w:12,transform:{x:6,y:22,scaleX:1,scaleY:1,rotation:0}});
},{signal:sig});

/* ============ layers panel ============ */
const INVERT_ICON='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7.5"/><path d="M12 4.5a7.5 7.5 0 010 15z" fill="currentColor"/></svg>';
const CARET_ICON='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
/* The list, top of the stack first. A compound is a row with its mode and a button that shows or hides the layers in it,
   which follow indented. Click selects a row; Ctrl or ⌘+click (or Select multiple on a phone) adds or takes it away;
   Shift+click selects every row from the one clicked last. The list and the card share one selection. */
const renderLayers=()=>{
  const list=document.getElementById("layerList");
  // the list is rebuilt on every change: note which row control had focus, so keyboard users stay on it
  const a=document.activeElement,row=a&&list.contains(a)?a.closest(".layer"):null,back=row&&{id:row.dataset.id,act:a.dataset.act};
  list.innerHTML="";
  if(!S.layers.length){list.innerHTML='<div class="layer empty">No vector layers yet. Hand-painted holes sit underneath every layer.</div>'}
  const order=[];
  const pick=(e,id)=>{if(e.shiftKey)S.sels=rangeIds(order,S.selAnchor,id);else if(e.ctrlKey||e.metaKey||S.multiTap){S.sels=toggleId(S.sels,id);S.selAnchor=id}else S.sel=id;
    if(S.tool!=="select"&&!isAnchorTool(S.tool)&&S.sels.length>1)setTool("select");render();if(S.sels.length>1)selectedSay()};
  const addRow=(l,lvl,parent)=>{const cmp=isCompound(l),d=document.createElement("div");order.push(l.id);
    d.className="layer"+(isSelected(l.id)?" sel":"")+(l.inverted&&!parent?" inv":"")+(cmp?" cmp":"")+(lvl?" child":"");d.dataset.id=l.id;if(lvl)d.style.setProperty("--lvl",lvl);
    const open=cmp&&!S.collapsed.has(l.id);
    d.innerHTML=(cmp?`<button class="ic tog" data-act="tog" aria-expanded="${open}" aria-label="${open?"Hide":"Show"} the shapes in this compound" title="${open?"Hide":"Show"} the shapes in it">${CARET_ICON}</button>`:"")+
      `<label class="contents phone:grid phone:size-11 phone:flex-none phone:place-items-center"><input type="checkbox" data-act="vis" ${l.visible?"checked":""} title="Visible" aria-label="Visible"></label><button class="nm" data-act="nm" aria-pressed="${isSelected(l.id)}"></button>`+
      (cmp?`<span class="mode" title="${MODE_HINTS[l.mode]}">${MODE_LABELS[l.mode]}</span>`:"")+
      (parent?"":`<button class="ic" data-act="inv" aria-label="Invert" aria-pressed="${!!l.inverted}" title="Invert: this ${cmp?"compound":"layer"} clears holes instead of punching them">${INVERT_ICON}</button>`)+
      `<button class="ic" data-act="up" title="Up" aria-label="Move up">↑</button><button class="ic" data-act="down" title="Down" aria-label="Move down">↓</button><button class="ic" data-act="del" title="Delete" aria-label="Delete">×</button>`;
    d.querySelector(".nm").textContent=l.name;
    d.querySelector("input").onchange=e=>{l.visible=e.target.checked;compose()};
    const on=(act,fn)=>{const b=d.querySelector(`[data-act=${act}]`);if(b)b.onclick=fn};
    on("nm",e=>pick(e,l.id));on("inv",()=>toggleInvert(l.id));on("up",()=>moveLayer(l.id,1));on("down",()=>moveLayer(l.id,-1));on("del",()=>removeLayer(l.id));
    on("tog",()=>{if(S.collapsed.has(l.id))S.collapsed.delete(l.id);else S.collapsed.add(l.id);renderLayers()});
    list.append(d);
    if(open)[...l.children].reverse().forEach(k=>addRow(k,lvl+1,l))};
  [...S.layers].reverse().forEach(l=>addRow(l,0,null));
  if(back)list.querySelector(`.layer[data-id="${CSS.escape(back.id)}"] [data-act=${back.act}]`)?.focus({preventScroll:true});
  syncPathfinder();renderProps();
};
/* ============ Pathfinder panel ============ */
/* Mode buttons work on two or more selected layers (making a compound), or on one selected compound (changing its mode).
   Release and Expand work on selected compounds. See ./pathfinder.ts and docs/decisions for the model. */
document.getElementById("pathfinder").querySelectorAll("[data-pf]").forEach(b=>{const m=b.dataset.pf;b.setAttribute("aria-label",MODE_LABELS[m]);b.title=`${MODE_LABELS[m]}: ${MODE_HINTS[m]}`;b.onclick=()=>pathfinder(m)});
document.getElementById("pfRelease").onclick=releaseSel;document.getElementById("pfExpand").onclick=expandSel;
function syncPathfinder(){const ns=selNodes(),one=ns.length===1&&isCompound(ns[0]),can=ns.length>=2||one,cs=ns.filter(isCompound);
  document.getElementById("pathfinder").querySelectorAll("[data-pf]").forEach(b=>{b.disabled=!can;b.setAttribute("aria-pressed",String(one&&ns[0].mode===b.dataset.pf))});
  const rel=document.getElementById("pfRelease"),exp=document.getElementById("pfExpand"),why=cs.length===1&&ns.length===1?expandBlocker(cs[0]):"Select one compound";
  rel.disabled=!cs.length;exp.disabled=!!why;exp.title=why||"Bake the compound into plain paths with the same outline";
  document.getElementById("pfNote").textContent=one?`${ns[0].name}: ${MODE_LABELS[ns[0].mode]}. ${MODE_HINTS[ns[0].mode]}`:can?`${ns.length} shapes selected. Choose how to combine them.`:"Select two or more shapes (Shift+click, or drag a box with the Select tool) to combine them."}
/* Inverted layers clear the holes they cover (pencil holes and holes from layers below) instead of punching them. */
function toggleInvert(id){const f=findNode(S.layers,id),l=f?.node;if(!l)return;if(f.parent){toast("Invert belongs to the compound");return}pushHistory();if(l.inverted)delete l.inverted;else l.inverted=true;compose();a11ySay(`${l.name}: ${l.inverted?"inverted, clears holes":"normal, punches holes"}`)}
/* A row's up and down buttons: that layer one step, within its own list, as one undo step. */
function moveLayer(id,dir){const f=findNode(S.layers,id);if(!f)return;const j=f.index+dir;if(j<0||j>=f.list.length)return;pushHistory();[f.list[f.index],f.list[j]]=[f.list[j],f.list[f.index]];compose()}
function removeLayer(id){const f=findNode(S.layers,id);if(!f)return;pushHistory();f.list.splice(f.index,1);pruneEmpty();S.sels=S.sels.filter(x=>byId(x));compose()}
function num(label,val,on,step=.5,full=false){const w=document.createElement("label");w.className="f"+(full?" full":"");w.innerHTML=`${label}<input type="number" step="${step}">`;const i=w.querySelector("input");i.value=+(+val).toFixed(2);i.onchange=()=>on(parseFloat(i.value)||0);return w}
function renderProps(){
  const box=document.getElementById("props");const l=byId(S.sel);
  // Typing in a field calls compose(), which re-renders; rebuilding the panel then would destroy the field and drop focus.
  const a=document.activeElement;if(l&&box.dataset.sel===l.id&&a&&box.contains(a)&&a.matches("input:not([type=checkbox]),select,textarea"))return;
  box.innerHTML="";box.dataset.sel=l?l.id:"";if(!l){renderGroupProps(box);return}const inCmp=!!findNode(S.layers,l.id)?.parent;
  const p=document.createElement("div");p.className="props";
  const nm=document.createElement("label");nm.className="f full";nm.innerHTML="Name<input>";nm.querySelector("input").value=l.name;nm.querySelector("input").onchange=e=>{l.name=e.target.value;renderLayers()};p.append(nm);
  const st=document.createElement("div");st.className="full row";st.innerHTML=`<button class="chip ${l.fill?"on":""}">Fill</button><button class="chip ${l.stroke?"on":""}">Outline</button><button class="chip ${l.inverted&&!inCmp?"on":""}" aria-pressed="${!!l.inverted&&!inCmp}" ${inCmp?'disabled title="Invert belongs to the compound this shape is in"':'title="This layer clears holes instead of punching them"'}>Invert</button>`;const cb=st.querySelectorAll("button");cb[0].onclick=()=>{l.fill=!l.fill;compose()};cb[1].onclick=()=>{l.stroke=!l.stroke;compose()};cb[2].onclick=()=>{toggleInvert(l.id);box.querySelector(".props .row .chip:nth-child(3)")?.focus({preventScroll:true})};p.append(st);
  p.append(num("Outline width",l.strokeWidth,v=>{l.strokeWidth=v;compose()}));
  if(l.kind==="rect"){p.append(num("Width",l.w,v=>{l.w=v;compose()}),num("Height",l.h,v=>{l.h=v;compose()}))}
  if(l.kind==="ellipse"){p.append(num("Radius X",l.rx,v=>{l.rx=v;compose()}),num("Radius Y",l.ry,v=>{l.ry=v;compose()}))}
  if(l.kind==="polygon"){p.append(num("Sides",l.sides,v=>{l.sides=Math.max(3,Math.round(v));compose()},1),num("Radius",l.radius,v=>{l.radius=v;compose()}))}
  if(l.kind==="star"){p.append(num("Points",l.points,v=>{l.points=Math.max(3,Math.round(v));compose()},1),num("Outer",l.outer,v=>{l.outer=v;compose()}),num("Inner",l.inner,v=>{l.inner=v;compose()}))}
  if(l.kind==="path"){const c=document.createElement("label");c.className="c full";c.innerHTML=`<input type="checkbox" ${l.closed?"checked":""}>Closed path`;c.querySelector("input").onchange=e=>{l.closed=e.target.checked;compose()};p.append(c)}
  if(l.kind==="svg"){p.append(num("Width (stitches)",l.w,v=>{l.w=v;compose()}))}
  if(l.kind==="text"){const t=document.createElement("label");t.className="f full";t.innerHTML="Text<input>";t.querySelector("input").value=l.text;t.querySelector("input").oninput=e=>{l.text=e.target.value;compose()};p.append(t);
    p.append(num("Size (rows)",l.size,v=>{l.size=v;compose()},1));
    const f=document.createElement("label");f.className="f";f.innerHTML=`Font<select><option value="'Barlow Condensed','Arial Narrow',sans-serif">Condensed</option><option value="Inter,Arial,sans-serif">Sans</option><option value="Georgia,serif">Serif</option><option value="'Courier New',monospace">Mono</option></select>`;f.querySelector("select").value=l.font;f.querySelector("select").onchange=e=>{l.font=e.target.value;compose()};p.append(f);
    const b=document.createElement("label");b.className="c full";b.innerHTML=`<input type="checkbox" ${l.bold?"checked":""}>Bold`;b.querySelector("input").onchange=e=>{l.bold=e.target.checked;compose()};p.append(b)}
  const T=l.transform;
  p.append(num("X (stitches)",T.x,v=>{T.x=v;compose()}),num("Y (rows)",T.y,v=>{T.y=v;compose()}),num("Scale X",T.scaleX,v=>{T.scaleX=v;compose()},.1),num("Scale Y",T.scaleY,v=>{T.scaleY=v;compose()},.1),num("Rotation °",T.rotation,v=>{T.rotation=v;compose()},5));
  const fl=document.createElement("div");fl.className="full row";fl.innerHTML=`<button class="chip">Flip H</button><button class="chip">Flip V</button><button class="chip">Reset</button><button class="chip">Duplicate</button><button class="chip">Copy</button><button class="chip">Paste</button>`;const fb=fl.querySelectorAll("button");
  fb[0].onclick=()=>{T.scaleX=-T.scaleX;compose()};fb[1].onclick=()=>{T.scaleY=-T.scaleY;compose()};fb[2].onclick=()=>{T.rotation=0;T.scaleX=Math.abs(T.scaleX);T.scaleY=Math.abs(T.scaleY);compose()};
  fb[3].onclick=duplicateLayer;fb[4].onclick=()=>copyLayer(false);fb[5].onclick=pasteLayers;
  // shapes can become editable paths (Direct select and Convert point then work on their anchors)
  if(CONVERTIBLE.includes(l.kind)){const cv=document.createElement("button");cv.className="chip";cv.textContent="Convert to path";cv.title="Turn this shape into a path with editable anchor points";cv.onclick=()=>convertToPath(l.id);fl.append(cv)}
  p.append(fl);
  box.append(p);
}

/* Properties for several layers, or for one compound. */
function renderGroupProps(box){const ns=selNodes();if(!ns.length)return;const p=document.createElement("div");p.className="props";
  const chips=(defs)=>{const r=document.createElement("div");r.className="full row";for(const[t,fn,title,off]of defs){const b=document.createElement("button");b.className="chip";b.textContent=t;if(title)b.title=title;if(off)b.disabled=true;b.onclick=fn;r.append(b)}return r};
  const top=ns.filter(n=>!findNode(S.layers,n.id).parent),inv=top.length&&top.every(n=>n.inverted);
  const invChip=()=>{const b=document.createElement("button");b.className="chip"+(inv?" on":"");b.textContent="Invert";b.setAttribute("aria-pressed",String(!!inv));b.title="These clear holes instead of punching them";b.disabled=!top.length;b.onclick=invertSel;return b};
  if(ns.length===1&&isCompound(ns[0])){const c=ns[0];
    const nm=document.createElement("label");nm.className="f full";nm.innerHTML="Name<input>";nm.querySelector("input").value=c.name;nm.querySelector("input").onchange=e=>{c.name=e.target.value;renderLayers()};p.append(nm);
    const info=document.createElement("p");info.className="note full m-0";info.textContent=`Compound of ${c.children.length} shape${c.children.length===1?"":"s"}, ${MODE_LABELS[c.mode]}: ${MODE_HINTS[c.mode]} Pick a shape in the list to edit it.`;p.append(info);
    const r=chips([["Release",releaseSel,"Put the shapes back as separate layers"],["Expand",expandSel,expandBlocker(c)||"Bake into plain paths",!!expandBlocker(c)],["Duplicate",duplicateSel],["Copy",()=>copyLayer(false)]]);r.prepend(invChip());p.append(r)}
  else{const info=document.createElement("p");info.className="note full m-0";info.textContent=`${ns.length} shapes selected. Drag to move them together; the corner handle scales and the stem turns them.`;p.append(info);
    const r=chips([["Forward",()=>restack(1,false),keys("Bring forward (Ctrl+])")],["Backward",()=>restack(-1,false),keys("Send backward (Ctrl+[)")],["Duplicate",duplicateSel,keys("Ctrl+D")],["Copy",()=>copyLayer(false),keys("Ctrl+C")],["Delete",removeSel,"Delete"]]);r.prepend(invChip());p.append(r)}
  box.append(p)}

/* ============ knit preview ============ */
const kc=document.getElementById("knit"),kctx=kc.getContext("2d");
let knitTimer=null;
function shade(hex,amt){const n=parseInt(hex.slice(1),16);let r=n>>16,g=n>>8&255,b=n&255;const f=v=>Math.max(0,Math.min(255,Math.round(v+(amt>0?(255-v)*amt:v*amt))));return `rgb(${f(r)},${f(g)},${f(b)})`}
const TECH={
  fairisle:"Needles under punched squares knit the contrast yarn; the rest knit the main yarn. Whichever yarn isn’t knitting floats across the back.",
  tuck:"One yarn. Needles under blank squares hold their loop instead of knitting it off, and the rows above gather into a raised honeycomb. Punched squares knit normally.",
  slip:"One yarn. Needles under blank squares sit the row out; the yarn floats behind them and the stitch below stretches taller. Punched squares knit. The fabric comes out narrower and firmer.",
  weave:"The main yarn knits every stitch. A second, thicker yarn is laid across the needles: it’s caught under punched squares and floats over blank ones, on the purl side.",
  lace:"Main is the thick yarn and Contrast the fine thread. Needles under punched squares knit both together; blank squares knit the thread on its own, so those areas are see-through, with the thick yarn floating behind. Check the polarity against the KH260 manual before relying on it."
};
S.knit.tech="fairisle";S.fz=1;
/* On a phone the preview is only on screen while the Fabric group of the bottom sheet is open. Drawing it is the costliest
   thing the editor does, so while it is out of sight a change just marks it stale; it is drawn when it comes into view
   (showPanels, the share dialog, or the window growing past the phone breakpoint). */
let knitStale=false;
const knitHidden=()=>PHONE.matches&&!(sheetIsOpen()&&side.dataset.sheet==="fabric");
const drawKnitNow=force=>{
  if(force!==true&&knitHidden()){knitStale=true;return}
  knitStale=false;
  const o=S.knit,dpr=2,Wk=820*dpr,sw=Wk/o.needles,sh=sw*(o.tech==="slip"?.74:.82);kc.width=Wk;kc.height=Math.round(sh*o.rows);
  const pal={};for(const c of[o.main,o.contrast])pal[c]={base:shade(c,-.16),mid:c,hi:shade(c,.45),deep:shade(c,-.3),sheer:shade(c,.5)};
  const M=pal[o.main],C=pal[o.contrast];
  kctx.fillStyle=M.base;kctx.fillRect(0,0,kc.width,kc.height);
  const off=Math.floor(o.needles/2)-Math.floor(COLS/2);
  const on=(n,row)=>get(S.composite,wrap(n-off,COLS),wrap(row,ROWS))===1;
  // top row first, so each row's loops tuck under the row above it
  for(let row=o.rows-1;row>=0;row--){const y=kc.height-(row+1)*sh;
    for(let n=0;n<o.needles;n++){const x=n*sw,sel=on(n,row);
      switch(o.tech){
        case"fairisle":stitch(kctx,x,y,sw,sh,sel?C:M);break;
        case"tuck":if(sel)stitch(kctx,x,y,sw,sh,M);else tuckCell(kctx,x,y,sw,sh,M,on(n,row+1));break;
        case"slip":if(sel)stitch(kctx,x,y,sw,sh,M);else slipCell(kctx,x,y,sw,sh,M);break;
        case"weave":stitch(kctx,x,y,sw,sh,M);break;
        case"lace":if(sel)stitch(kctx,x,y,sw,sh,M);else laceCell(kctx,x,y,sw,sh,C,M);break;
      }}}
  if(o.tech==="weave"){kctx.lineCap="round";for(let row=0;row<o.rows;row++){const y=kc.height-(row+1)*sh+sh*.5;let n=0;
    while(n<o.needles){if(on(n,row)){kctx.fillStyle=C.deep;kctx.beginPath();kctx.ellipse(n*sw+sw/2,y,sw*.22,sh*.16,0,0,Math.PI*2);kctx.fill();n++;continue}
      let m=n;while(m<o.needles&&!on(m,row))m++;kctx.strokeStyle=C.mid;kctx.lineWidth=Math.max(2,sw*.32);kctx.beginPath();kctx.moveTo(n*sw+sw*.1,y+sh*.1);kctx.quadraticCurveTo((n+m)/2*sw,y-sh*.25,m*sw-sw*.1,y+sh*.1);kctx.stroke();
      kctx.strokeStyle=C.hi;kctx.lineWidth=Math.max(1,sw*.1);kctx.beginPath();kctx.moveTo(n*sw+sw*.1,y+sh*.02);kctx.quadraticCurveTo((n+m)/2*sw,y-sh*.33,m*sw-sw*.1,y+sh*.02);kctx.stroke();n=m}}}
  if(o.repeats){kctx.strokeStyle="rgba(0,0,0,.35)";kctx.lineWidth=dpr;kctx.setLineDash([6,6]);for(let n=off%COLS;n<=o.needles;n+=COLS){kctx.beginPath();kctx.moveTo(n*sw,0);kctx.lineTo(n*sw,kc.height);kctx.stroke()}for(let r=0;r<=o.rows;r+=ROWS){const y=kc.height-r*sh;kctx.beginPath();kctx.moveTo(0,y);kctx.lineTo(kc.width,y);kctx.stroke()}kctx.setLineDash([])}
  const f=document.getElementById("fabric");f.classList.remove("knit");void f.offsetWidth;f.classList.add("knit");
  document.getElementById("techNote").textContent=TECH[o.tech];applyFz(true);saveSoon();
};
/* One stocking stitch: a V of two plump leaning loops in one yarn, shaded by itself. The loop tops rise into the row above. */
function stitch(ctx,x,y,w,h,p){
  const rise=h*.28;
  ctx.fillStyle=p.base;ctx.fillRect(x,y,w+.5,h+.5);
  const lobe=(sx,dir)=>{ctx.beginPath();ctx.moveTo(sx,y-rise);ctx.bezierCurveTo(sx-dir*w*.04,y+h*.4,sx+dir*w*.1,y+h*.86,x+w*.5+dir*w*.02,y+h*1.02);ctx.bezierCurveTo(x+w*.5+dir*w*.22,y+h*.7,sx+dir*w*.34,y+h*.15,sx+dir*w*.5,y-rise);ctx.closePath()};
  ctx.fillStyle=p.mid;lobe(x+w*.02,1);ctx.fill();lobe(x+w*.98,-1);ctx.fill();
  ctx.lineCap="round";ctx.lineWidth=Math.max(1,w*.12);ctx.strokeStyle=p.hi;ctx.globalAlpha=.7;
  ctx.beginPath();ctx.moveTo(x+w*.2,y-rise*.5);ctx.quadraticCurveTo(x+w*.2,y+h*.45,x+w*.4,y+h*.78);ctx.stroke();
  ctx.beginPath();ctx.moveTo(x+w*.8,y-rise*.5);ctx.quadraticCurveTo(x+w*.8,y+h*.45,x+w*.6,y+h*.78);ctx.stroke();
  ctx.globalAlpha=1;
}
/* Tuck: the held loop bulges sideways and the row above drapes over it. */
function tuckCell(ctx,x,y,w,h,p,aboveSel){
  ctx.fillStyle=p.deep;ctx.fillRect(x,y,w+.5,h+.5);
  ctx.fillStyle=p.deep;ctx.globalAlpha=.6;ctx.beginPath();ctx.ellipse(x+w*.5,y+h*.72,w*.62,h*.46,0,0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;ctx.fillStyle=p.mid;ctx.beginPath();ctx.ellipse(x+w*.5,y+h*.6,w*.6,h*.46,0,0,Math.PI*2);ctx.fill();
  ctx.fillStyle=p.hi;ctx.globalAlpha=.55;ctx.beginPath();ctx.ellipse(x+w*.42,y+h*.45,w*.3,h*.2,-.4,0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;
  if(aboveSel){ctx.strokeStyle=p.deep;ctx.lineWidth=Math.max(1,w*.1);ctx.beginPath();ctx.moveTo(x+w*.05,y+h*.12);ctx.quadraticCurveTo(x+w*.5,y+h*.35,x+w*.95,y+h*.12);ctx.stroke()}
}
/* Slip: a long stretched stitch from the row below, with the float behind. */
function slipCell(ctx,x,y,w,h,p){
  ctx.fillStyle=p.base;ctx.fillRect(x,y,w+.5,h+.5);
  ctx.strokeStyle=p.deep;ctx.globalAlpha=.5;ctx.lineWidth=Math.max(1,w*.07);ctx.beginPath();ctx.moveTo(x,y+h*.55);ctx.lineTo(x+w,y+h*.55);ctx.stroke();ctx.globalAlpha=1;
  ctx.fillStyle=p.mid;ctx.beginPath();ctx.moveTo(x+w*.12,y-h*.35);ctx.bezierCurveTo(x+w*.2,y+h*.4,x+w*.38,y+h*.9,x+w*.5,y+h*1.05);ctx.bezierCurveTo(x+w*.62,y+h*.9,x+w*.8,y+h*.4,x+w*.88,y-h*.35);ctx.lineTo(x+w*.66,y-h*.35);ctx.bezierCurveTo(x+w*.6,y+h*.2,x+w*.54,y+h*.5,x+w*.5,y+h*.62);ctx.bezierCurveTo(x+w*.46,y+h*.5,x+w*.4,y+h*.2,x+w*.34,y-h*.35);ctx.closePath();ctx.fill();
  ctx.strokeStyle=p.hi;ctx.globalAlpha=.6;ctx.lineWidth=Math.max(1,w*.1);ctx.lineCap="round";ctx.beginPath();ctx.moveTo(x+w*.22,y-h*.2);ctx.quadraticCurveTo(x+w*.3,y+h*.4,x+w*.44,y+h*.85);ctx.stroke();ctx.globalAlpha=1;
}
/* Thread lace: only the fine thread (Contrast) knits here. The cell is see-through: a dark backdrop shows through a thin,
   open V of fine thread, and the thick main yarn floats loosely behind it. Solid cells are ordinary main-yarn stitches. */
function laceCell(ctx,x,y,w,h,t,m){
  const rise=h*.28;
  ctx.fillStyle="#20242b";ctx.fillRect(x,y,w+.5,h+.5);
  ctx.globalAlpha=.28;ctx.strokeStyle=m.mid;ctx.lineWidth=Math.max(1,h*.16);ctx.beginPath();ctx.moveTo(x,y+h*.62);ctx.lineTo(x+w,y+h*.58);ctx.stroke();ctx.globalAlpha=1;
  const v=(lw,col)=>{ctx.strokeStyle=col;ctx.lineWidth=lw;ctx.lineCap="round";ctx.beginPath();
    ctx.moveTo(x+w*.12,y-rise);ctx.bezierCurveTo(x+w*.2,y+h*.45,x+w*.38,y+h*.8,x+w*.5,y+h*.98);
    ctx.bezierCurveTo(x+w*.62,y+h*.8,x+w*.8,y+h*.45,x+w*.88,y-rise);ctx.stroke()};
  v(Math.max(1,w*.11),t.deep);v(Math.max(1,w*.07),t.mid);v(Math.max(.5,w*.025),t.hi);
}
function applyFz(keep){const fs=document.getElementById("fscroll");const cw=fs.clientWidth,ch=fs.clientHeight;
  const cx=keep?(fs.scrollLeft+cw/2)/Math.max(1,fs.scrollWidth):.5,cy=keep?(fs.scrollTop+ch/2)/Math.max(1,fs.scrollHeight):.5;
  const w=cw*S.fz,h=w*kc.height/Math.max(1,kc.width);
  kc.style.width=w+"px";kc.style.height=h+"px";kc.style.marginLeft=Math.max(0,(cw-w)/2)+"px";kc.style.marginTop=Math.max(0,(ch-h)/2)+"px";
  fs.scrollLeft=cx*fs.scrollWidth-cw/2;fs.scrollTop=cy*fs.scrollHeight-ch/2;document.getElementById("fzPct").value=Math.round(S.fz*100)+"%"}
/* Fit: the whole swatch inside the window, centred. */
function fitFz(){const fs=document.getElementById("fscroll");const ratio=kc.height/Math.max(1,kc.width);S.fz=Math.min(1,fs.clientHeight/(fs.clientWidth*ratio));applyFz(false);saveSoon()}
function setFz(z){S.fz=Math.max(.1,Math.min(8,z));applyFz(true);saveSoon()}
document.getElementById("fzIn").onclick=()=>setFz(S.fz*1.25);document.getElementById("fzOut").onclick=()=>setFz(S.fz/1.25);document.getElementById("fzFit").onclick=fitFz;
document.getElementById("fzPct").addEventListener("change",e=>{const v=parseFloat(e.target.value);if(v>0)setFz(v/100);else applyFz()},{signal:sig});
document.querySelectorAll("#tech [data-t]").forEach(b=>b.onclick=()=>{S.knit.tech=b.dataset.t;document.querySelectorAll("#tech [data-t]").forEach(x=>x.classList.toggle("on",x===b));drawKnitNow()});
(()=>{const fs=document.getElementById("fscroll");let pp=null;fs.addEventListener("pointerdown",e=>{pp={x:e.clientX,y:e.clientY,l:fs.scrollLeft,t:fs.scrollTop};fs.classList.add("panning");fs.setPointerCapture(e.pointerId)},{signal:sig});fs.addEventListener("pointermove",e=>{if(!pp)return;fs.scrollLeft=pp.l-(e.clientX-pp.x);fs.scrollTop=pp.t-(e.clientY-pp.y)},{signal:sig});const end=()=>{pp=null;fs.classList.remove("panning")};fs.addEventListener("pointerup",end,{signal:sig});fs.addEventListener("pointercancel",end,{signal:sig});fs.addEventListener("wheel",e=>{if(e.ctrlKey||e.metaKey){e.preventDefault();setFz(S.fz*(e.deltaY<0?1.1:1/1.1))}},{passive:false,signal:sig})})();
const syncKnit=()=>{S.knit.needles=+document.getElementById("needles").value||114;S.knit.rows=+document.getElementById("krows").value||90;S.knit.main=document.getElementById("mainc").value;S.knit.contrast=document.getElementById("contc").value;S.knit.repeats=document.getElementById("repeats").checked;drawKnitNow()};
["needles","krows","repeats"].forEach(id=>document.getElementById(id).addEventListener("input",syncKnit,{signal:sig}));
["mainc","contc"].forEach(id=>document.getElementById(id).addEventListener("change",syncKnit,{signal:sig}));
document.getElementById("swapc").onclick=()=>{const a=document.getElementById("mainc"),b=document.getElementById("contc");[a.value,b.value]=[b.value,a.value];syncKnit()};
const YARNS=[["#fdfbf5","#00a9ef"],["#fdfbf5","#004c9b"],["#fdfbf5","#ffa300"],["#ffee00","#004c9b"],["#5bc2f4","#ffffff"],["#002d72","#ffdc00"]];
YARNS.forEach(([m,c])=>{const b=document.createElement("button");b.className="sw";b.style.background=`linear-gradient(135deg,${m} 50%,${c} 50%)`;b.title=`${m} on ${c}`;b.onclick=()=>{document.getElementById("mainc").value=m;document.getElementById("contc").value=c;S.knit.main=m;S.knit.contrast=c;drawKnitNow()};document.getElementById("swatches").append(b)});

/* ============ shape & tiling controls ============ */
document.getElementById("fillChip").onclick=e=>{S.fill=!S.fill;e.target.classList.toggle("on",S.fill);saveSoon()};
document.getElementById("strokeChip").onclick=e=>{S.stroke=!S.stroke;e.target.classList.toggle("on",S.stroke);saveSoon()};
document.getElementById("sw").oninput=e=>{S.sw=+e.target.value||1;saveSoon()};
document.querySelectorAll("[data-side]").forEach(b=>b.onclick=()=>{const s=b.dataset.side;S.tiling[s]=!S.tiling[s];b.classList.toggle("on",S.tiling[s]);compose()});
document.getElementById("title").oninput=e=>{S.title=e.target.value;saveSoon()};
document.getElementById("undoBtn").onclick=undo;
function undo(){const h=S.history.pop();if(!h)return;if(h.rows&&h.rows!==ROWS)applyRows(h.rows);S.raster=h.raster;S.layers=h.layers;S.sel=null;S.marq=null;S.anchors=[];
  // undoing an Open also puts back what the file replaced besides the card: title, repeat sides, preview and spec
  if(h.doc){const d=h.doc;S.title=d.title;document.getElementById("title").value=d.title;S.tiling=d.tiling;document.querySelectorAll("[data-side]").forEach(b=>b.classList.toggle("on",!!S.tiling[b.dataset.side]));applyPrefs({knit:d.knit});Object.assign(SPEC,d.spec);saveSpec();buildSpec();buildCard();cardNote()}
  compose();toast("Undone")}
document.getElementById("flattenBtn").onclick=()=>{pushHistory();S.raster=new Uint8Array(S.composite);S.layers=[];S.sel=null;compose();toast("Layers flattened into holes")};
document.getElementById("clearBtn").onclick=()=>{pushHistory();S.raster=newGrid();S.layers=[];S.sel=null;compose();toast("Card cleared")};

/* ============ laser export ============ */
/* fmt, esc, outlinePath and the stroke font (sfPath, sfWidth) are pure and live in ./laser.ts, imported at the top of this file. */
/* x: from the left edge. Physical row i counts from the BOTTOM edge (0 = bottom feed row); y is SVG (from the top). */
const feedXL=()=>SPEC.feedInset, feedXR=()=>SPEC.width-SPEC.feedInset;
const holeX=c=>SPEC.feedInset+SPEC.patternOffset+c*SPEC.holePitchX, physY=i=>cardH()-SPEC.endMargin-i*SPEC.holePitchY;
/* As on Brother cards, pattern row 1 sits rowOffset rows above the bottom punched rows; the last rows wrap round below it. */
const prow=r=>SPEC.fullRows+((r+SPEC.rowOffset)%ROWS+ROWS)%ROWS;
function laserSvg(opts){
  const sp=SPEC,Wm=sp.width,Hm=cardH(),total=physRows(),o=[];
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(Wm)}mm" height="${fmt(Hm)}mm" viewBox="0 0 ${fmt(Wm)} ${fmt(Hm)}">`,`<title>${esc(S.title)} — ${esc(sp.name)}</title>`);
  o.push(`<g id="cut" fill="none" stroke="#ff0000" stroke-width="0.1">`,`<path d="${outlinePath(sp,Wm,Hm)}"/>`);
  // feed holes: one per physical row, both sides
  if(opts.sprockets)for(let i=0;i<total;i++)for(const x of[feedXL(),feedXR()])o.push(`<circle cx="${fmt(x)}" cy="${fmt(physY(i))}" r="${fmt(sp.feedDiameter/2)}"/>`);
  // loop holes: two at each end, outside the feed track, between rows
  for(const [base,dir] of[[0,1],[total-1,-1]])for(const k of[sp.loopRowA,sp.loopRowB])for(const x of[feedXL()-sp.loopOutset,feedXR()+sp.loopOutset])
    o.push(`<circle cx="${fmt(x)}" cy="${fmt(physY(base+dir*k))}" r="${fmt(sp.loopDiameter/2)}"/>`);
  const r=sp.holeDiameter/2,punch=(c,i)=>o.push(`<circle cx="${fmt(holeX(c))}" cy="${fmt(physY(i))}" r="${fmt(r)}"/>`);
  // fully punched rows at both ends (the overlap)
  for(let k=0;k<sp.fullRows;k++)for(let c=0;c<COLS;c++){punch(c,k);punch(c,total-1-k)}
  if(!opts.blank)o.push(...holeCircles(S.composite,COLS,ROWS,(c,row)=>[holeX(c),physY(prow(row))],r)); // ./laser.ts
  o.push(`</g>`);
  if(opts.markings){const fs=Math.min(sp.holePitchY*.52,2.6),cap=fs*.72;o.push(`<g id="engrave">`);
    const yTop=physY(sp.fullRows+ROWS-1)-sp.holePitchY/2,yBot=physY(sp.fullRows)+sp.holePitchY/2,yRow1=physY(prow(0))+sp.holePitchY/2;
    o.push(`<g fill="none" stroke="#000000" stroke-width="0.15">`);
    // as on Brother cards: guide lines through stitches 1, 9 and 17, and a line under row 1
    for(const c of[0,8,16])o.push(`<line x1="${fmt(holeX(c))}" y1="${fmt(physY(total-1))}" x2="${fmt(holeX(c))}" y2="${fmt(physY(0))}"/>`);
    o.push(`<line x1="${fmt(holeX(0)-sp.holePitchX*.4)}" y1="${fmt(yRow1)}" x2="${fmt(holeX(COLS-1)+sp.holePitchX*.4)}" y2="${fmt(yRow1)}" stroke-width="0.3"/>`);
    if(sp.grid){const gx0=holeX(0)-sp.holePitchX/2,gx1=holeX(COLS-1)+sp.holePitchX/2;
      for(let c=0;c<=COLS;c++){const x=gx0+c*sp.holePitchX;o.push(`<line x1="${fmt(x)}" y1="${fmt(yTop)}" x2="${fmt(x)}" y2="${fmt(yBot)}" stroke-width="${c%6?0.05:0.12}"/>`)}
      for(let rr=0;rr<=ROWS;rr++){const y=yBot-rr*sp.holePitchY;o.push(`<line x1="${fmt(gx0)}" y1="${fmt(y)}" x2="${fmt(gx1)}" y2="${fmt(y)}" stroke-width="${rr%5?0.05:0.12}"/>`)}}
    o.push(`</g>`);
    // row numbers just outside the right feed track, as single-line strokes (black layer, Line mode)
    const nx=feedXR()+sp.feedDiameter/2+0.5;let nd="";
    for(let row=0;row<ROWS;row++){const y=physY(prow(row))+cap/2;nd+=sfPath(String(row+1),nx,y,cap)}
    o.push(`<path id="row-numbers" fill="none" stroke="#000000" stroke-width="0.15" d="${nd}"/>`);
    // filled marks go on their own colour (blue, LightBurn layer 01) so they can be Fill-engraved while the black lines are scored
    o.push(`<g id="engrave-fill" fill="#0000ff" stroke="none">`);
    // start marks: arrows beside row 1 at stitches 1, 9, 17, and a block on the bottom edge under stitch 1
    for(const c of[0,8,16]){const ax=holeX(c)-sp.holePitchX/2,ay=physY(prow(0))-sp.holePitchY/2;o.push(`<path d="M${fmt(ax-0.9)},${fmt(ay-0.7)} l1.4,0.7 l-1.4,0.7 z"/>`)}
    o.push(`<rect x="${fmt(holeX(0)-1.4)}" y="${fmt(Hm-1.2)}" width="2.8" height="1.2"/>`,`</g>`);
    // label, vertical in the left margin
    const lx=feedXL()/2+sp.indentDepth/2,ly=Hm/2,label=`${S.title} · ${sp.name} · ${ROWS} rows`,lw=sfWidth(label,cap/6);
    o.push(`<path id="label" fill="none" stroke="#000000" stroke-width="0.15" d="${sfPath(label,lx+cap/2,ly+lw/2,cap,-90)}"/>`);
    o.push(`</g>`)}
  o.push(`</svg>`);return o.join("\n");
}
/* ============ overlays: one focus handler for the laser dialog, the share dialog and the phone's bottom sheet ============ */
/* Opening moves focus inside and remembers what had it. While an overlay is open, Tab and Shift+Tab stay inside the top one
   wherever focus happens to be, and Escape closes it. Closing hands focus back to the opener, or to the panels button when
   the opener is no longer on screen. */
const overlays=[];
const canFocus=n=>!n.disabled&&n.getClientRects().length>0&&getComputedStyle(n).visibility!=="hidden";
const focusablesIn=box=>[...box.querySelectorAll("button,input,select,textarea,summary,a[href],[tabindex]:not([tabindex='-1'])")].filter(canFocus);
const overlay=(box,close,first)=>{const o={box,close,opener:null,
  opened:()=>{if(overlays.includes(o))return;o.opener=document.activeElement;overlays.push(o);const t=first();(t&&canFocus(t)?t:focusablesIn(box)[0])?.focus({preventScroll:true})},
  closed:(restore=true)=>{const i=overlays.indexOf(o);if(i<0)return;overlays.splice(i,1);const t=o.opener;o.opener=null;if(!restore)return;
    (t&&t.isConnected&&t!==document.body&&canFocus(t)?t:document.getElementById("focusBtn")).focus({preventScroll:true})}};
  return o};
const dialogOpen=()=>overlays.some(o=>o.box.classList.contains("modal"));
window.addEventListener("keydown",e=>{const o=overlays[overlays.length-1];if(!o)return;
  if(e.key==="Escape"){e.preventDefault();o.close();return}
  if(e.key!=="Tab")return;
  const f=focusablesIn(o.box);if(!f.length){e.preventDefault();return}
  const first=f[0],last=f[f.length-1],a=document.activeElement;
  if(!o.box.contains(a)){e.preventDefault();(e.shiftKey?last:first).focus()}
  else if(e.shiftKey&&a===first){e.preventDefault();last.focus()}
  else if(!e.shiftKey&&a===last){e.preventDefault();first.focus()}},{capture:true,signal:sig});

const modal=document.getElementById("modal");let lastSvg="";
const SPEC_FIELDS=[["width","Card width"],["holePitchX","Column pitch"],["holePitchY","Row pitch"],["holeDiameter","Pattern hole Ø"],["feedDiameter","Feed hole Ø"],["feedInset","Edge → feed hole"],["patternOffset","Feed hole → stitch 1"],["endMargin","End → first row"],["fullRows","Punched rows each end"],["loopDiameter","Loop hole Ø"],["loopOutset","Feed → loop hole"],["indentDepth","Indent depth"],["indentLength","Indent length"],["indentTaper","Indent step"],["cornerRadius","Corner radius"]];
function buildSpec(){const g=document.getElementById("specgrid");g.innerHTML="";for(const[k,l]of SPEC_FIELDS){const w=document.createElement("label");w.className="f";w.innerHTML=`${l}<input type="number" step="0.05">`;const i=w.querySelector("input");i.value=SPEC[k];i.onchange=()=>{const v=parseFloat(i.value);if(!(v>0)&&k!=="fullRows"){i.value=SPEC[k];return}if(k==="width"&&document.getElementById("specScale")?.checked){const f=v/SPEC.width;for(const kk of["holePitchX","holePitchY","holeDiameter","feedDiameter","feedInset","patternOffset","endMargin","loopDiameter","loopOutset","indentDepth","indentLength","indentTaper","cornerRadius"])SPEC[kk]=+(SPEC[kk]*f).toFixed(3);buildSpec()}SPEC[k]=k==="fullRows"?Math.round(v):v;saveSpec();showLaser()};g.append(w)}
  for(const[k,l]of[["grid","Engrave a full grid (factory cards have guide lines only)"]]){const c=document.createElement("label");c.className="c";c.innerHTML=`<input type="checkbox">${l}`;const i=c.querySelector("input");i.checked=!!SPEC[k];i.onchange=()=>{SPEC[k]=i.checked;saveSpec();showLaser()};g.append(c)}}
function saveSpec(){try{localStorage.setItem("pcs-spec-kh260",JSON.stringify(SPEC))}catch{}}
try{const j=JSON.parse(localStorage.getItem("pcs-spec-kh260")||"null");if(j&&typeof j==="object")Object.assign(SPEC,j)}catch{}
document.getElementById("specReset").onclick=()=>{Object.assign(SPEC,SPEC_DEFAULT);saveSpec();buildSpec();showLaser()};
buildSpec();
function cardNote(){document.getElementById("cardNote").textContent=`Card ${SPEC.width} × ${cardH().toFixed(1)} mm: ${ROWS} pattern rows plus ${SPEC.fullRows} punched rows at each end. Open the laser dialog to edit the spec.`}
function cutSheet(){const sp=SPEC;document.getElementById("cutSheet").innerHTML=`<b>Cut sheet</b><br>Card ${sp.width} × ${cardH().toFixed(1)} mm, stepped in ${sp.indentDepth} mm each side for ${sp.indentLength} mm at both ends, corners R${sp.cornerRadius}.<br>${physRows()} rows at ${sp.holePitchY} mm: ${ROWS} pattern rows plus ${sp.fullRows} fully punched rows at each end. First row ${sp.endMargin} mm from the end.<br>Pattern holes Ø${sp.holeDiameter} at ${sp.holePitchX} mm; stitch 1 is ${(sp.feedInset+sp.patternOffset).toFixed(2)} mm from the left edge.<br>Feed holes Ø${sp.feedDiameter} on every row, ${sp.feedInset} mm in from each edge.<br>Loop holes Ø${sp.loopDiameter}, two per corner, ${sp.loopOutset} mm outside the feed holes, between rows ${sp.loopRowA+.5} and ${sp.loopRowB+.5} from each end.<br>To join: overlap the ends by ${sp.fullRows*2} rows so both pairs of loop holes line up, and snap.`}
const showLaser=()=>{cardNote();cutSheet();const opts={markings:document.getElementById("optMark").checked,sprockets:document.getElementById("optSprock").checked,blank:document.getElementById("optBlank").checked};lastSvg=laserSvg(opts);document.getElementById("laserView").innerHTML=lastSvg;document.getElementById("modalTitle").textContent=S.title;modal.classList.add("open");laserDlg.opened()}; // also redraws while open: opened() does nothing then
const closeLaser=()=>{modal.classList.remove("open");laserDlg.closed()};
const laserDlg=overlay(modal,closeLaser,()=>document.getElementById("closeModal"));
document.getElementById("laserBtn").onclick=showLaser;
document.getElementById("optMark").onchange=showLaser;document.getElementById("optSprock").onchange=showLaser;document.getElementById("optBlank").onchange=showLaser;
document.getElementById("closeModal").onclick=closeLaser;
modal.addEventListener("click",e=>{if(e.target===modal)closeLaser()},{signal:sig});
document.getElementById("copyBtn").onclick=async()=>{try{await navigator.clipboard.writeText(lastSvg);toast("SVG copied")}catch{toast("Copy was refused by the browser")}};
const slug=()=>S.title.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/(^-|-$)/g,"")||"pattern";
function anchorDownload(name,data,type){const b=data instanceof Blob?data:new Blob([data],{type});const a=document.createElement("a");a.href=URL.createObjectURL(b);a.download=name;document.body.append(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(a.href),2000)} // not tracked: the URL is released even if the editor has gone
(async()=>{const server=window.DME_SERVER,dl=await (window.claude?.use?.("downloads")??null);if(dead||(!dl&&!server))return;const b=document.getElementById("dlBtn");b.classList.remove("hidden");b.onclick=async()=>{const name=`${document.getElementById("optBlank").checked?"blank-test-card":slug()}-kh260-punchcard.svg`;try{if(dl)await dl.save({filename:name,data:lastSvg});else anchorDownload(name,lastSvg,"image/svg+xml");toast("Saved")}catch{toast("Download declined")}}})();
function toast(m){const t=document.getElementById("toast");t.textContent=m;t.classList.add("show");clearTimeout(t._t);t._t=setTimeout(()=>t.classList.remove("show"),1800)}

/* ============ share: story-sized PNGs (1080 × 1920) ============ */
const SHARE_W=1080,SHARE_H=1920;
const TECH_NAME={fairisle:"Fair isle",tuck:"Tuck",slip:"Slip",weave:"Weave",lace:"Thread lace"};
const VARIANTS=[
  {id:"sticker",name:"Sticker",clear:true,ink:"#ffffff"},
  {id:"sticker-dark",name:"Sticker, dark type",clear:true,ink:"#000000"},
  {id:"card",name:"Card",clear:true,ink:"#ffffff"},
  {id:"swatch",name:"Swatch",clear:true,ink:"#ffffff"},
  {id:"dusk",name:"Dusk",clear:false,ink:"#ffffff"},
  {id:"daylight",name:"Daylight",clear:false,ink:"#000000"}
];
function rr(ctx,x,y,w,h,r){ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath()}
/* A miniature of the KH260 card (same proportions as the laser output), holes truly cut out (transparent in the PNG). */
function miniCard(w){
  const sp=SPEC,k=w/sp.width,h=Math.round(cardH()*k),total=physRows();
  const c=document.createElement("canvas");c.width=Math.ceil(w);c.height=h;const x=c.getContext("2d");
  const g=x.createLinearGradient(0,0,0,h);g.addColorStop(0,"#fffdf6");g.addColorStop(1,"#f6efdd");x.fillStyle=g;
  x.save();x.scale(k,k);x.fill(new Path2D(outlinePath(sp,sp.width,cardH())));
  x.strokeStyle="rgba(0,76,155,.35)";x.lineWidth=.18;for(const cc of[0,8,16]){x.beginPath();x.moveTo(holeX(cc),physY(total-1));x.lineTo(holeX(cc),physY(0));x.stroke()}
  x.lineWidth=.35;const y1=physY(prow(0))+sp.holePitchY/2;x.beginPath();x.moveTo(holeX(0)-2,y1);x.lineTo(holeX(COLS-1)+2,y1);x.stroke();
  x.globalCompositeOperation="destination-out";
  const dot=(cx,cy,d)=>{x.beginPath();x.arc(cx,cy,d/2,0,Math.PI*2);x.fill()};
  for(let i=0;i<total;i++){dot(feedXL(),physY(i),sp.feedDiameter);dot(feedXR(),physY(i),sp.feedDiameter)}
  for(const[base,dir]of[[0,1],[total-1,-1]])for(const kk of[sp.loopRowA,sp.loopRowB]){dot(feedXL()-sp.loopOutset,physY(base+dir*kk),sp.loopDiameter);dot(feedXR()+sp.loopOutset,physY(base+dir*kk),sp.loopDiameter)}
  for(let f=0;f<sp.fullRows;f++)for(let cc=0;cc<COLS;cc++){dot(holeX(cc),physY(f),sp.holeDiameter);dot(holeX(cc),physY(total-1-f),sp.holeDiameter)}
  for(let r=0;r<ROWS;r++)for(let cc=0;cc<COLS;cc++)if(S.composite[r*COLS+cc])dot(holeX(cc),physY(prow(r)),sp.holeDiameter);
  x.restore();return c;
}
/* A crop of the live fabric preview, filling w × h. */
function swatchTo(ctx,x,y,w,h,r){
  const sw=kc.width,sh=kc.height,a=w/h;let cw=sw,ch=sw/a;if(ch>sh){ch=sh;cw=sh*a}
  ctx.save();rr(ctx,x,y,w,h,r);ctx.clip();ctx.drawImage(kc,(sw-cw)/2,(sh-ch)/2,cw,ch,x,y,w,h);ctx.restore();
}
function shadowed(ctx,fn,blur=60,alpha=.28){ctx.save();ctx.shadowColor=`rgba(0,20,60,${alpha})`;ctx.shadowBlur=blur;ctx.shadowOffsetY=blur*.4;fn();ctx.restore()}
// The DME wayfinding mark beside the name: always a gold ring (#ffdc00) with a blue disc (#004c9b), whatever the type colour.
// Disc radius = ring radius / phi squared (0.382).
const wordmark=(ctx,x,y,ink,size=44)=>{ctx.save();const R=size*.34,mx=x+size*.34,my=y-size*.34;ctx.fillStyle="#ffdc00";ctx.beginPath();ctx.arc(mx,my,R,0,Math.PI*2);ctx.fill();ctx.fillStyle="#004c9b";ctx.beginPath();ctx.arc(mx,my,R*.382,0,Math.PI*2);ctx.fill();ctx.fillStyle=ink;ctx.font=`600 ${size}px Inter, Arial, sans-serif`;ctx.textBaseline="alphabetic";ctx.fillText("DME Puncher Card",x+size*.86,y);ctx.restore()};
function statsRow(ctx,cx,y,ink){
  let holes=0;for(const v of S.composite)holes+=v;
  const cols=[["Holes",String(holes)],["Technique",TECH_NAME[S.knit.tech]||"Fair isle"],["Repeat",`24 × ${ROWS}`]];
  const gap=300,x0=cx-gap;ctx.save();ctx.textAlign="center";ctx.fillStyle=ink;
  cols.forEach(([l,v],i)=>{const x=x0+i*gap;ctx.font="500 30px Inter, Arial, sans-serif";ctx.globalAlpha=.8;ctx.fillText(l,x,y);ctx.globalAlpha=1;ctx.font="600 64px 'Barlow Condensed','Arial Narrow',sans-serif";ctx.fillText(v,x,y+70)});
  ctx.restore();
}
function titleText(ctx,cx,y,ink,size=72){ctx.save();ctx.textAlign="center";ctx.fillStyle=ink;ctx.font=`600 ${size}px Inter, Arial, sans-serif`;let t=S.title||"Untitled pattern";while(ctx.measureText(t).width>940&&t.length>4)t=t.slice(0,-2)+"…";ctx.fillText(t,cx,y);ctx.restore()}
function softText(ctx,ink){if(ink==="#ffffff"){ctx.shadowColor="rgba(0,0,0,.35)";ctx.shadowBlur=18}}
function renderShare(v){
  const c=document.createElement("canvas");c.width=SHARE_W;c.height=SHARE_H;const x=c.getContext("2d");const cx=SHARE_W/2,ink=v.ink;
  if(v.id==="dusk"){const g=x.createLinearGradient(0,0,SHARE_W,SHARE_H);g.addColorStop(0,"#002d72");g.addColorStop(.55,"#004c9b");g.addColorStop(1,"#0077c8");x.fillStyle=g;x.fillRect(0,0,SHARE_W,SHARE_H);
    x.strokeStyle="rgba(91,194,244,.18)";x.lineWidth=2;for(let r=30;r<1500;r+=34){x.beginPath();x.arc(820,700,r,0,Math.PI*2);x.stroke()}}
  if(v.id==="daylight"){const g=x.createLinearGradient(0,0,0,SHARE_H);g.addColorStop(0,"#fffdf6");g.addColorStop(.6,"#fdf6df");g.addColorStop(1,"#e9f5fc");x.fillStyle=g;x.fillRect(0,0,SHARE_W,SHARE_H);
    const r=x.createRadialGradient(860,360,0,860,360,700);r.addColorStop(0,"rgba(255,238,0,.35)");r.addColorStop(1,"rgba(255,238,0,0)");x.fillStyle=r;x.fillRect(0,0,SHARE_W,SHARE_H)}
  if(v.id==="sticker"||v.id==="sticker-dark"||v.id==="dusk"||v.id==="daylight"){
    const s=700,sx=cx-s/2,sy=330;shadowed(x,()=>{x.fillStyle="#fff";rr(x,sx,sy,s,s,56);x.fill()});swatchTo(x,sx,sy,s,s,56);
    const mc=miniCard(190);x.save();x.translate(sx+s-40,sy+s-250);x.rotate(-.12);shadowed(x,()=>x.drawImage(mc,-mc.width/2,-mc.height/2),40,.3);x.restore();
    x.save();softText(x,ink);titleText(x,cx,sy+s+230,ink);statsRow(x,cx,sy+s+340,ink);wordmark(x,cx-205,1720,ink);x.restore();
  }
  if(v.id==="card"){
    const mc=miniCard(400);const mx=cx-mc.width/2,my=170;shadowed(x,()=>x.drawImage(mc,mx,my),70,.3);
    x.save();softText(x,ink);titleText(x,cx,my+mc.height+130,ink,64);statsRow(x,cx,my+mc.height+230,ink);wordmark(x,cx-205,1760,ink);x.restore();
  }
  if(v.id==="swatch"){
    const sx=110,sy=220,w=SHARE_W-220,h=1080;shadowed(x,()=>{x.fillStyle="#fff";rr(x,sx,sy,w,h,64);x.fill()});swatchTo(x,sx,sy,w,h,64);
    x.save();softText(x,ink);titleText(x,cx,sy+h+150,ink,64);statsRow(x,cx,sy+h+250,ink);wordmark(x,cx-205,1800,ink);x.restore();
  }
  return c;
}
let shareCanvases=[],shareIdx=0;
const shots=document.getElementById("shots"),shotDots=document.getElementById("shotDots");
const shareModal=document.getElementById("shareModal");
const openShare=async()=>{
  drawKnitNow(true); // the share images crop the fabric, so it is drawn even where the preview is out of sight
  try{await Promise.all([document.fonts.load("600 64px 'Barlow Condensed'"),document.fonts.load("600 72px Inter"),document.fonts.load("500 30px Inter")])}catch{}
  if(dead)return;
  shots.innerHTML="";shotDots.innerHTML="";shareCanvases=[];
  VARIANTS.forEach((v,i)=>{const c=renderShare(v);shareCanvases.push(c);const d=document.createElement("div");d.className="shot"+(v.clear?" clear":"");d.dataset.i=i;
    const b=document.createElement("div");b.className="badges";b.innerHTML=v.clear?"<span>Transparent</span>":"";const n=document.createElement("span");n.textContent=v.name;b.append(n);d.append(b,c);shots.append(d);
    const dot=document.createElement("button");dot.title=v.name;dot.onclick=()=>d.scrollIntoView({behavior:"smooth",inline:"center",block:"nearest"});shotDots.append(dot)});
  shareModal.classList.add("open");document.getElementById("emailBox").hidden=true;note("");shareDlg.opened();
  requestAnimationFrame(()=>{shots.children[shareIdx]?.scrollIntoView({inline:"center",block:"nearest"});markShot()});
  canNativeShare().then(ok=>{if(!dead)document.getElementById("tgMore").hidden=!ok});
};
function markShot(){const mid=shots.scrollLeft+shots.clientWidth/2;let best=0,bd=1e9;[...shots.children].forEach((el,i)=>{const d=Math.abs(el.offsetLeft+el.offsetWidth/2-mid);if(d<bd){bd=d;best=i}});shareIdx=best;[...shots.children].forEach((el,i)=>el.classList.toggle("on",i===best));[...shotDots.children].forEach((el,i)=>el.classList.toggle("on",i===best))}
shots.addEventListener("scroll",()=>requestAnimationFrame(markShot),{signal:sig});
// arrow keys step through the images, except in the email field, where they move the caret
shareModal.addEventListener("keydown",e=>{if((e.key==="ArrowRight"||e.key==="ArrowLeft")&&e.target.tagName!=="INPUT"){e.preventDefault();const n=Math.max(0,Math.min(VARIANTS.length-1,shareIdx+(e.key==="ArrowRight"?1:-1)));shots.children[n].scrollIntoView({behavior:"smooth",inline:"center",block:"nearest"})}},{signal:sig});
const closeShare=()=>{shareModal.classList.remove("open");shareDlg.closed()};
const shareDlg=overlay(shareModal,closeShare,()=>document.getElementById("shareClose"));
document.getElementById("shareBtn").onclick=openShare;document.getElementById("shareClose").onclick=closeShare;
shareModal.addEventListener("click",e=>{if(e.target===shareModal)closeShare()},{signal:sig});
function note(t){document.getElementById("shareNote").textContent=t}
const pngBlob=()=>new Promise(r=>shareCanvases[shareIdx].toBlob(r,"image/png"));
const shareName=()=>`${slug()}-${VARIANTS[shareIdx].id}.png`;
async function canNativeShare(){try{const b=await pngBlob();const f=new File([b],"x.png",{type:"image/png"});return !!(navigator.canShare&&navigator.canShare({files:[f]}))}catch{return false}}
async function nativeShare(){const b=await pngBlob();const f=new File([b],shareName(),{type:"image/png"});await navigator.share({files:[f],title:S.title})}
async function savePng(){const b=await pngBlob();const dl=await (window.claude?.use?.("downloads")??null);
  if(dl){await dl.save({filename:shareName(),data:b});return}
  anchorDownload(shareName(),b,"image/png")}
document.getElementById("tgInsta").onclick=async()=>{
  try{if(await canNativeShare()){await nativeShare();return}}catch(e){if(e&&e.name==="AbortError")return}
  try{await savePng();note("Saved. In Instagram, start a Story and add the image from your photos. Transparent versions drop in as a sticker over your photo.")}catch(e){note(e&&e.code==="declined"?"Save cancelled.":"Couldn’t save here. Try the Claude app or a desktop browser.")}
};
document.getElementById("tgCopy").onclick=async()=>{try{await navigator.clipboard.write([new ClipboardItem({"image/png":pngBlob()})]);note("Copied. Paste it into a Story, a message or a doc.")}catch{note("This browser won’t copy images. Use Save image instead.")}};
document.getElementById("tgSave").onclick=async()=>{try{await savePng();note("Saved as a 1080 × 1920 PNG.")}catch(e){note(e&&e.code==="declined"?"Save cancelled.":"Couldn’t save here. Try the Claude app or a desktop browser.")}};
document.getElementById("tgMore").onclick=async()=>{try{await nativeShare()}catch{}};
/* Email: the packaged app sends it from its server (/api/share/email). This preview has no server. */
const emailTo=document.getElementById("emailTo");try{emailTo.value=localStorage.getItem("pcs-email")||""}catch{}
document.getElementById("tgEmail").onclick=()=>{const b=document.getElementById("emailBox");b.hidden=!b.hidden;document.getElementById("emailNote").textContent=window.DME_SERVER?"":"Sending is switched off in this preview. In the packaged app this emails you the PNG and a link back to the pattern.";if(!b.hidden)emailTo.focus()};
document.getElementById("emailBox").addEventListener("submit",async e=>{e.preventDefault();const to=emailTo.value.trim();try{localStorage.setItem("pcs-email",to)}catch{}
  const nb=document.getElementById("emailNote");if(!window.DME_SERVER){nb.textContent="Not sent: this preview has no mail server. It works in the packaged app.";return}
  nb.textContent="Sending…";try{const fd=new FormData();fd.append("to",to);fd.append("title",S.title);fd.append("image",await pngBlob(),shareName());const r=await fetch("/api/share/email",{method:"POST",body:fd});const j=await r.json().catch(()=>({}));nb.textContent=r.ok?`Sent to ${to}.`:(j.error||"Couldn’t send. Check the address and try again.")}catch{nb.textContent="Couldn’t reach the server. Try again."}},{signal:sig});

/* ============ ambient background: drifting ring moiré ============ */
const bg=document.getElementById("bg"),bctx=bg.getContext("2d");let t0=performance.now();
let bgOn=false;
const sizeBg=()=>{if(!bgOn)return;bg.width=innerWidth*devicePixelRatio;bg.height=innerHeight*devicePixelRatio;if(reduce)tickBg(performance.now())}; // resizing clears a canvas; with reduced motion nothing else would redraw it
window.addEventListener("resize",sizeBg,{signal:sig});
const reduce=matchMedia("(prefers-reduced-motion: reduce)").matches;
const tickBg=now=>{
  const t=(now-t0)/1000,dpr=devicePixelRatio,w=bg.width,h=bg.height;bctx.clearRect(0,0,w,h);
  const grd=bctx.createLinearGradient(0,0,w,h);grd.addColorStop(0,"#fffdf6");grd.addColorStop(.55,"#fdf8ea");grd.addColorStop(1,"#eef6fc");bctx.fillStyle=grd;bctx.fillRect(0,0,w,h);
  // two soft pools of colour drifting slowly, then faint rings
  const px=w*.72+Math.sin(t*.07)*60*dpr,py=h*.3+Math.cos(t*.05)*40*dpr;
  let g=bctx.createRadialGradient(px,py,0,px,py,w*.35);g.addColorStop(0,"rgba(91,194,244,.3)");g.addColorStop(1,"rgba(91,194,244,0)");bctx.fillStyle=g;bctx.fillRect(0,0,w,h);
  const qx=w*.25+Math.cos(t*.06)*50*dpr,qy=h*.85+Math.sin(t*.08)*30*dpr;
  g=bctx.createRadialGradient(qx,qy,0,qx,qy,w*.3);g.addColorStop(0,"rgba(255,238,0,.35)");g.addColorStop(1,"rgba(255,238,0,0)");bctx.fillStyle=g;bctx.fillRect(0,0,w,h);
  const cx=w*.62+Math.sin(t*.11)*40*dpr,cy=h*.55+Math.cos(t*.09)*30*dpr;bctx.lineWidth=1*dpr;
  for(const[dx,dy,col]of[[0,0,"rgba(0,76,155,.05)"],[34*dpr,-14*dpr,"rgba(255,163,0,.05)"]]){bctx.strokeStyle=col;for(let r=20*dpr;r<Math.max(w,h);r+=26*dpr){bctx.beginPath();bctx.arc(cx+dx,cy+dy,r,0,Math.PI*2);bctx.stroke()}}
  if(!reduce)requestAnimationFrame(tickBg);
};
/* The page's own cream ground shows until this starts, so the animation waits for an idle moment after the card is up. */
const startBg=()=>{if(bgOn)return;bgOn=true;t0=performance.now();bg.width=innerWidth*devicePixelRatio;bg.height=innerHeight*devicePixelRatio;requestAnimationFrame(tickBg)};

/* ============ card rows and factory presets ============ */
/* Hole patterns read from the 15 Brother KH260 factory cards (No 1 – No 15) in the scanned PDF.
   Each row is 6 hex digits, bit c = stitch c+1; rows run from row 1 up. */
const PRESETS=[{"name":"No 1","rows":48,"hex":"aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555aaaaaa555555"},{"name":"No 2","rows":40,"hex":"dddddd777777777777dddddddddddd777777777777dddddddddddd777777777777dddddddddddd777777777777dddddddddddd777777777777dddddddddddd777777777777dddddddddddd777777777777dddddddddddd777777777777dddddddddddd777777777777dddddddddddd777777777777dddddd"},{"name":"No 3","rows":48,"hex":"bababa7d7d7d7d7d7dfefefefefefeababababababd7d7d7d7d7d7efefefefefefbabababababa7d7d7d7d7d7dfefefefefefeababababababd7d7d7d7d7d7efefefefefefbabababababa7d7d7d7d7d7dfefefefefefeababababababd7d7d7d7d7d7efefefefefefbabababababa7d7d7d7d7d7dfefefefefefeababababababd7d7d7d7d7d7efefefefefefbababa"},{"name":"No 4","rows":48,"hex":"7df7df7df7df7df7dfffffffffffffefbefbefbefbefbefbefbefbffffffffffff7df7df7df7df7df7df7df7dfffffffffffffefbefbefbefbefbefbefbefbffffffffffff7df7df7df7df7df7df7df7dfffffffffffffefbefbefbefbefbefbefbefbffffffffffff7df7df7df7df7df7df7df7dfffffffffffffefbefbefbefbefbefbefbefbffffffffffff7df7df"},{"name":"No 5","rows":48,"hex":"557f55aabeaaaabeaa55ddd555ddd5abebeaabebea57f7f557f7f5abebeaabebea5ddddd5dddddbebebebebebe7f7f7f7f7f7fbebebebebebe5ddddd5dddddabebeaabebea57f7f557f7f5abebeaabebea55ddd555ddd5aabeaaaabeaa557f55557f55aabeaaaabeaa555d55555d55aaaaaaaaaaaa555555555555aaaaaaaaaaaa555d55555d55aabeaaaabeaa557f55"},{"name":"No 6","rows":52,"hex":"e739cfce7ce79cfe7339d73973939de739cfce7ce79cfe7339d73973939de739cfce7ce79cfe7339d73973939de739cfce7ce7dcfe77f9ef3f7bc7bd3f93f99f39f3cf39e7e793cf73c79d39ef399cfe73ce7ce7e739cf73939d39d7399cfe73ce7ce7e739cf73939d39d7399cfe73ce7ce7e739cf73939d39d7399cfe73ce7ce7e77dcff3ff9e7bd7bc3f93f99f39f39e7cf33cfe7979d73cf3939e"},{"name":"No 7","rows":48,"hex":"6d6d6dd6d6d6d6d6d66d6d6d6d6d6dbbbbbbbbbbbbd7d7d7d7d7d7eeeeeeeeeeeed7d7d7d7d7d7bbbbbbbbbbbb6d6d6d6d6d6dd6d6d6d6d6d66d6d6d6d6d6dbbbbbbbbbbbbd7d7d7d7d7d7eeeeeeeeeeeed7d7d7d7d7d7bbbbbbbbbbbb6d6d6d6d6d6dd6d6d6d6d6d66d6d6d6d6d6dbbbbbbbbbbbbd7d7d7d7d7d7eeeeeeeeeeeed7d7d7d7d7d7bbbbbbbbbbbb6d6d6d"},{"name":"No 8","rows":40,"hex":"ddd777eeeeeeeeeeee777ddd777dddbbbbbbbbbbbbddd777ddd777eeeeeeeeeeee777ddd777dddbbbbbbbbbbbbddd777ddd777eeeeeeeeeeee777ddd777dddbbbbbbbbbbbbddd777ddd777eeeeeeeeeeee777ddd777dddbbbbbbbbbbbbddd777ddd777eeeeeeeeeeee777ddd777dddbbbbbbbbbbbbddd777"},{"name":"No 9","rows":44,"hex":"0000008e38e3cb2cb2e38e38f3cf3cfbefbef7df7dbefbef7df7df3cf3cf1c71c74d34d3c71c71000000000000f7df7defbefbe79e79e38e3869a69a38e38e0000000000003183183183183383983783d8bf83fa7f83fc018301518314d9833621ef08d9833652009400000000000071c71c5965961c71c79e79e7df7df7befbef000000"},{"name":"No 10","rows":60,"hex":"79e79c79e79c49e49c79e79c79e79c20820870c30ca9a69aaaaa2aaaaa2a24a95900000000000022a18672a78e72ae98faacb0faa1b8fbe38efbe7de2087f72087eb2083da2081dc2081ee2081f62087b6208ffe209fbe20b9f820606020c1f020c3f82007bc208e4e208c46208d56208e4e208dfe2089fe2089fc20867c2082782082f02083b82082a82086ac71c4a45144a4db64a48a26ac8a27bcfbe31808440818460c18c60c18c61c38e71c38e71c39e71c"},{"name":"No 11","rows":40,"hex":"a8aa2a545455545455a8aa2aa8aa2a545455545455aa00aaaa00aa550155550155aaaaaaaaaaaa1555501555500aaaa00aaaa0455545455545a2aa8aa2aa8a455545455545a2aa8aa2aa8a4555454555450aaaa00aaaa0155550155550aaaaaaaaaaaa550155550155aa00aaaa00aa545455545455a8aa2a"},{"name":"No 12","rows":44,"hex":"820820041041820820041041aaaaaaaaaaaa555555555555820820041041820820041041820820041041820820555555555555aaaaaaaaaaaa041041820820041041820820041041820820041041aaaaaaaaaaaa555555555555820820041041820820041041820820041041820820555555555555aaaaaaaaaaaa041041820820041041"},{"name":"No 13","rows":56,"hex":"2082081101111101118a10a28a10a2442845442845aa44aaaa44aa4428454428458a10a28a10a21101111101112082082082084054054054058028028028020010010010018028028028024054054054052082082082081101111101118a10a28a10a2442845442845aa44aaaa44aa4428454428458a10a28a10a2110111110111208208208208405405405405802802802802001001001001802802802802405405405405208208"},{"name":"No 14","rows":40,"hex":"aa00aa550155550155aa82aaaa82aa554555554555aaaaaaaaaaaa555555555555aaaaaaaaaaaa01550001550002aa8002aa800555400555400aaaa00aaaa01555501555502aaaa82aaaa8555554555554aaaaaaaaaaaa555555555555aaaaaaaaaaaa500015500015a8002aa8002a540055540055aa00aa"},{"name":"No 15","rows":36,"hex":"5a88ad5508555514555a222d5a492d54889555145558220d58490d5488955414155a222d5a492d5508555514555aa2ad5a88ad5549555541555aa2ad5aa2ad5555555555555aaaad5aaaad5555555555555aaaad5aaaad5555555555555aa2ad5aa2ad5541555541555a80ad"}];
function applyRows(n){ROWS=n;SPEC.rows=n;rc.height=ROWS*RS;buildCard();document.getElementById("cardRows").value=n;document.getElementById("stRows").textContent=`24 × ${n}`;cardNote()}
function setRows(n,keep=true){n=Math.round(n);if(!(n>=MIN_ROWS&&n<=MAX_ROWS)){document.getElementById("cardRows").value=ROWS;toast(`Cards need ${MIN_ROWS}–${MAX_ROWS} rows`);return}
  if(n===ROWS)return;pushHistory();const old=S.raster,oldRows=ROWS;applyRows(n);S.raster=newGrid();if(keep)S.raster.set(old.subarray(0,Math.min(oldRows,n)*COLS));S.marq=null;compose();toast(`Card is now ${n} rows`)}
document.getElementById("cardRows").addEventListener("change",e=>setRows(+e.target.value),{signal:sig});
function decodePreset(p){const g=new Uint8Array(COLS*p.rows);for(let r=0;r<p.rows;r++){const v=parseInt(p.hex.substr(r*6,6),16);for(let c=0;c<COLS;c++)g[r*COLS+c]=(v>>c)&1}return g}
function loadPreset(i){const p=PRESETS[i];pushHistory();applyRows(p.rows);S.raster=decodePreset(p);S.layers=[];S.sel=null;S.marq=null;S.title=`KH260 card ${p.name}`;document.getElementById("title").value=S.title;compose();fitZoom();
  document.querySelectorAll(".preset").forEach((b,j)=>b.classList.toggle("on",j===i));toast(`Loaded ${p.name}. Undo to go back.`)}
/* The buttons go in at once, each with a canvas already at its final size, so nothing moves later. The thumbnails
   themselves (several thousand small rectangles) are painted in an idle moment after the card is up. */
const PRESET_PX=3,presetThumbs=[];
PRESETS.forEach((p,i)=>{const b=document.createElement("button");b.className="preset";b.title=`Load factory card ${p.name} (${p.rows} rows)`;
  const c=document.createElement("canvas");c.width=COLS*PRESET_PX;c.height=p.rows*PRESET_PX;presetThumbs.push(c);
  const t=document.createElement("span");t.textContent=p.name;const sm=document.createElement("small");sm.textContent=`${p.rows} rows`;b.append(c,t,sm);b.onclick=()=>loadPreset(i);document.getElementById("presets").append(b)});
const drawPresetThumbs=()=>PRESETS.forEach((p,i)=>{const k=PRESET_PX,x=presetThumbs[i].getContext("2d");x.fillStyle="#004c9b";const g=decodePreset(p);
  for(let r=0;r<p.rows;r++)for(let cc=0;cc<COLS;cc++)if(g[r*COLS+cc])x.fillRect(cc*k,(p.rows-1-r)*k,k-.6,k-.6)});

/* ============ library (packaged app: Sanity via /api/patterns) ============ */
/* docId is the library document this editor saves to: the pattern it was opened from, or the one its first save created.
   It belongs to this mount, so a later visit to the editor can never save over it. window.DME_DOC_ID mirrors it for checks. */
let docId=null;
if(window.DME_SERVER&&window.DME_LIBRARY){const lb=document.getElementById("libBtn");lb.hidden=false;lb.onclick=async()=>{lb.disabled=true;try{const r=await fetch("/api/patterns",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:docId||undefined,title:S.title,rows:ROWS,raster:Array.from(S.raster).join(""),layers:S.layers,tiling:S.tiling,knit:S.knit,spec:SPEC})});const j=await r.json().catch(()=>({}));if(dead)return;if(r.ok){docId=j.id;window.DME_DOC_ID=j.id;toast("Saved to library")}else toast(j.error||"Couldn’t save")}catch{if(dead)return;toast("Couldn’t reach the server")}lb.disabled=false}}

/* ============ pattern files: Save downloads the pattern as JSON, Open reads one back (nothing leaves the browser) ============ */
/* The file format and its checks are in src/lib/pattern-file.ts, shared with the library's. Open is one undo step for the
   card (rows, holes and layers), like loading a factory card; the autosave below then keeps it. */
function savePatternFile(){const text=serialisePattern({title:S.title,rows:ROWS,raster:Array.from(S.raster).join(""),layers:S.layers,tiling:S.tiling,knit:S.knit,spec:SPEC});
  anchorDownload(patternFileName(S.title),text,"application/json");toast("Saved");a11ySay("Saved")}
const SPEC_KEEP=["cols","rows"]; // a file's rows come from the pattern; the stitch count is the machine's
async function openPatternFile(f){
  if(!f)return;if(f.size>MAX_FILE_BYTES){toast("That file is too large to be a pattern.");return}
  let text="";try{text=await f.text()}catch{toast("Couldn’t read that file.");return}
  if(dead)return;const res=parsePatternFile(text);if(!res.ok){toast(res.error);a11ySay(res.error);return}
  const p=res.pattern;pushHistory();S.history[S.history.length-1].doc={title:S.title,tiling:{...S.tiling},knit:{...S.knit},spec:{...SPEC}};applyRows(p.rows);S.raster=Uint8Array.from(p.raster,Number);S.layers=p.layers;S.sel=null;S.marq=null;S.pen=[];
  S.tiling=p.tiling;document.querySelectorAll("[data-side]").forEach(b=>b.classList.toggle("on",!!S.tiling[b.dataset.side]));
  S.title=p.title;document.getElementById("title").value=S.title;if(Object.keys(p.knit).length)applyPrefs({knit:p.knit});
  // the card spec (laser measurements) comes too, but only from a file made for the same card
  let note="Opened";const sp=p.spec;
  if(Object.keys(sp).some(k=>k!=="grid")){if((sp.name??SPEC.name)===SPEC.name&&(sp.cols??COLS)===COLS){for(const k in sp)if(!SPEC_KEEP.includes(k))SPEC[k]=sp[k];saveSpec();buildSpec();buildCard();cardNote()}else note=`Opened. Card spec kept (the file is for a ${sp.name||"different card"})`}
  document.querySelectorAll(".preset").forEach(b=>b.classList.remove("on"));
  compose();fitZoom();drawKnitNow();toast(note);a11ySay(`${note}: ${S.title}`)}
document.getElementById("saveBtn").onclick=savePatternFile;
const patternInput=document.getElementById("patternfile");
document.getElementById("openBtn").onclick=()=>patternInput.click();
patternInput.addEventListener("change",e=>{const f=e.target.files[0];e.target.value="";openPatternFile(f)},{signal:sig});
document.getElementById("saveBtn").title=keys("Download this pattern as a file (Ctrl+S)");document.getElementById("openBtn").title=keys("Open a pattern file (Ctrl+O)");
// a pattern file dropped anywhere on the stage opens too
const hasFiles=e=>[...(e.dataTransfer?.types||[])].includes("Files");
stage.addEventListener("dragover",e=>{if(!hasFiles(e))return;e.preventDefault();e.dataTransfer.dropEffect="copy"},{signal:sig});
stage.addEventListener("drop",e=>{if(!hasFiles(e))return;e.preventDefault();if(dialogOpen())return;const f=e.dataTransfer.files[0];
  if(f&&!/\.json$/i.test(f.name)&&f.type!=="application/json"){toast("That isn’t a pattern file.");return}openPatternFile(f)},{signal:sig});

/* ============ persistence (this browser only) ============ */
const LS="pcs-v1";
function saveLocal(){try{localStorage.setItem(LS,JSON.stringify({rows:ROWS,knit:S.knit,tiling:S.tiling,fill:S.fill,stroke:S.stroke,sw:S.sw,zoom:S.zoom,fz:S.fz,title:S.title,raster:Array.from(S.raster),layers:S.layers,focus:document.getElementById("app").classList.contains("focus")}))}catch{}}
function loadLocal(){try{const j=JSON.parse(localStorage.getItem(LS)||"null");return j&&typeof j==="object"?j:null}catch{return null}}
let saveT=null;const saveSoon=()=>{clearTimeout(saveT);saveT=setTimeout(()=>{saveT=null;saveLocal()},400)};
function applyPrefs(j){
  if(j.knit){Object.assign(S.knit,j.knit);document.getElementById("needles").value=S.knit.needles;document.getElementById("krows").value=S.knit.rows;document.getElementById("mainc").value=S.knit.main;document.getElementById("contc").value=S.knit.contrast;document.getElementById("repeats").checked=!!S.knit.repeats;document.querySelectorAll("#tech [data-t]").forEach(x=>x.classList.toggle("on",x.dataset.t===(S.knit.tech||"fairisle")))}
  if(j.tiling){S.tiling=j.tiling;document.querySelectorAll("[data-side]").forEach(b=>b.classList.toggle("on",!!S.tiling[b.dataset.side]))}
  if(typeof j.fill==="boolean"){S.fill=j.fill;document.getElementById("fillChip").classList.toggle("on",S.fill)}
  if(typeof j.stroke==="boolean"){S.stroke=j.stroke;document.getElementById("strokeChip").classList.toggle("on",S.stroke)}
  if(j.sw){S.sw=j.sw;document.getElementById("sw").value=S.sw}
  if(j.fz)S.fz=j.fz;
  if(j.focus)document.getElementById("app").classList.add("focus");
}

/* ============ accessibility: keyboard punching and live descriptions ============ */
/* The card is focusable (role="application"). Arrow keys move a cell cursor (Shift moves 4), Home/End jump to the
   first/last stitch, Page Up/Down jump 10 rows, Space or Enter punches or clears the hole under the cursor. Each move and
   change is announced through the #a11yLive region; the card and knit preview keep an up-to-date text description. */
function a11yCursor(){if(!S.kcur)S.kcur={c:0,d:0,on:false};return S.kcur}
function a11ySay(t){const live=document.getElementById("a11yLive");if(!live)return;live.textContent="";setTimeout(()=>{live.textContent=t},30)}
function a11yCell(){const k=a11yCursor();const r=logRow(k.d),i=r*COLS+k.c;const on=!!S.composite[i],vec=on&&!S.raster[i];
  return `Stitch ${k.c+1}, row ${r+1}: ${on?(vec?"punched by a shape":"punched"):"not punched"}.`}
function a11yRender(){
  let n=0;for(let i=0;i<S.composite.length;i++)n+=S.composite[i];
  card.setAttribute("aria-label",`Punch card editor, ${S.title||"untitled pattern"}: ${COLS} stitches by ${ROWS} rows, ${n} holes punched${S.factory?", factory layout":""}.`);
  const kn=document.getElementById("knit");const tech={fairisle:"fair isle",tuck:"tuck",slip:"slip",weave:"weave",lace:"thread lace"}[S.knit.tech]||S.knit.tech||"fair isle";
  if(kn)kn.setAttribute("aria-label",`Knit preview, ${tech}: ${S.knit.needles} needles by ${S.knit.rows} rows from a card with ${n} of ${COLS*ROWS} holes punched.`);
  const k=a11yCursor();let kb=true;try{kb=card.matches(":focus-visible")}catch{}if(k.on&&kb)gUI.append(el("rect",{x:k.c,y:k.d,width:1,height:1,class:"kcursor"}));
}
card.addEventListener("focus",()=>{a11yCursor().on=true;render();let kb=true;try{kb=card.matches(":focus-visible")}catch{}if(kb)a11ySay(a11yCell())},{signal:sig});
/* Leaving the card only hides the keyboard cursor. A full render here would rebuild the layers list and properties while
   a button in them is being pressed (the press moves focus off the card), so the click would land on a removed button. */
card.addEventListener("blur",()=>{a11yCursor().on=false;gUI.querySelectorAll(".kcursor").forEach(n=>n.remove())},{signal:sig});
card.addEventListener("keydown",e=>{
  if(e.metaKey||e.ctrlKey||e.altKey)return;
  const k=a11yCursor();
  const mv={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1],PageUp:[0,10],PageDown:[0,-10]}[e.key];
  if(mv&&!hasSel()&&!S.marq){const s=e.shiftKey&&!e.key.startsWith("Page")?4:1;k.c=Math.max(0,Math.min(COLS-1,k.c+mv[0]*s));k.d=Math.max(0,Math.min(ROWS-1,k.d+mv[1]*s));
    e.preventDefault();e.stopPropagation();render();a11ySay(a11yCell());return}
  if(e.key==="Home"||e.key==="End"){k.c=e.key==="Home"?0:COLS-1;e.preventDefault();e.stopPropagation();render();a11ySay(a11yCell());return}
  if((e.key===" "||e.key==="Enter")&&S.tool!=="pen"){e.preventDefault();e.stopPropagation();
    const i=logRow(k.d)*COLS+k.c;pushHistory();paint(k.c,k.d,S.raster[i]?0:1);compose();a11ySay(a11yCell());return}
},{signal:sig});

/* ============ phone and touch: panels as a bottom sheet, pen finish bar, pinch zoom ============ */
/* Below 900px the side panels are a bottom sheet: the same #side element, restyled by its Tailwind classes in Editor.tsx.
   One group of panels shows at a time (data-sheet on the sheet), and the header's panels button opens it. Focus moves into
   the sheet and Tab stays inside it; Escape, the close button or the backdrop close it and hand focus back. */
const side=document.getElementById("side"),scrim=document.getElementById("scrim"),focusBtn=document.getElementById("focusBtn");
const sheetIsOpen=()=>side.classList.contains("open");
const showPanels=g=>{side.dataset.sheet=g;side.scrollTop=0;
  document.querySelectorAll("[data-sheet-tab]").forEach(b=>{const on=b.dataset.sheetTab===g;b.classList.toggle("on",on);b.setAttribute("aria-pressed",on)});
  if(g==="fabric")requestAnimationFrame(()=>{drawKnitNow();fitFz()})}; // the preview has no size while its panel is hidden
const openSheet=(g=side.dataset.sheet||"fabric")=>{if(!PHONE.matches)return;
  showPanels(g);side.classList.add("open");scrim.classList.add("on");side.setAttribute("role","dialog");side.setAttribute("aria-modal","true");focusBtn.setAttribute("aria-expanded","true");
  sheet.opened()};
const closeSheet=(restoreFocus=true)=>{if(!sheetIsOpen())return;side.classList.remove("open");scrim.classList.remove("on");side.removeAttribute("role");side.removeAttribute("aria-modal");
  if(PHONE.matches)focusBtn.setAttribute("aria-expanded","false");sheet.closed(restoreFocus)};
const sheet=overlay(side,()=>closeSheet(),()=>side.querySelector("[data-sheet-tab].on")||document.getElementById("sheetClose"));
document.querySelectorAll("[data-sheet-tab]").forEach(b=>b.onclick=()=>showPanels(b.dataset.sheetTab));
document.getElementById("sheetClose").onclick=()=>closeSheet();scrim.onclick=()=>closeSheet();
// Focus, Tab and Escape for the sheet are handled by the shared overlay code (see "overlays" above).
// The laser dialog should not open behind (or trap focus under) the sheet. Its button is inside the sheet, which is about
// to go, so closing the dialog hands focus to whatever opened the sheet.
document.getElementById("laserBtn").addEventListener("click",()=>{if(!sheetIsOpen())return;laserDlg.opener=sheet.opener;closeSheet(false);document.getElementById("closeModal").focus({preventScroll:true})},{signal:sig});
/* Crossing the phone breakpoint: the panels button changes job, and neither layout keeps the other's state. */
const syncBreakpoint=()=>{const ph=PHONE.matches;if(ph)document.getElementById("app").classList.remove("focus");else closeSheet(false);
  syncFocusBtn();if(ph)focusBtn.setAttribute("aria-expanded",String(sheetIsOpen()));else focusBtn.removeAttribute("aria-expanded")};
const refit=()=>{syncBreakpoint();fitZoom();requestAnimationFrame(()=>{if(knitStale)drawKnitNow();else applyFz(true)})};
TABLET.addEventListener("change",refit,{signal:sig});PHONE.addEventListener("change",refit,{signal:sig});LOW.addEventListener("change",refit,{signal:sig});
// turning the phone refits the card; the on-screen keyboard (height only) does not
let lastWidth=innerWidth,refitTimer=null;
window.addEventListener("resize",()=>{if(!PHONE.matches||innerWidth===lastWidth)return;lastWidth=innerWidth;clearTimeout(refitTimer);refitTimer=setTimeout(fitZoom,180)},{signal:sig});

/* Pen: touch has no double-click or Enter, so finishing a path gets a bar. It shows on phones and whenever the points were
   placed by touch or stylus; with a mouse on a desktop nothing changes. */
const penbar=document.getElementById("penbar");let touchInput=false;
card.addEventListener("pointerdown",e=>{touchInput=e.pointerType!=="mouse"},{capture:true,signal:sig});
penbar.querySelectorAll("[data-pen]").forEach(b=>b.onclick=()=>{const k=b.dataset.pen;if(k==="cancel"){S.pen=[];render()}else penFinish(k==="close")});
/* Select multiple: touch has no Shift or Ctrl, so a bar offers a toggle that makes each tap add or take away a shape (on
   the card and in the layers list), plus Select all and Deselect. It shows with the Select tool on phones and for touch. */
const selbar=document.getElementById("selbar"),multiBtn=selbar.querySelector('[data-selbar="multi"]');
multiBtn.onclick=()=>{S.multiTap=!S.multiTap;syncSelbar();a11ySay(S.multiTap?"Select multiple on: each tap adds or removes a shape":"Select multiple off")};
selbar.querySelector('[data-selbar="all"]').onclick=selectAll;selbar.querySelector('[data-selbar="none"]').onclick=clearSel;
function syncSelbar(){const on=S.tool==="select"&&(touchInput||PHONE.matches);if(!on&&S.multiTap&&S.tool!=="select")S.multiTap=false;
  selbar.classList.toggle("on",on);multiBtn.classList.toggle("on",S.multiTap);multiBtn.setAttribute("aria-pressed",String(S.multiTap));
  const n=selNodes().length;selbar.querySelector("[data-selcount]").textContent=n?`${n} selected`:"Shapes"}
const syncPenbar=()=>penbar.classList.toggle("on",S.tool==="pen"&&S.pen.length>=2&&(touchInput||PHONE.matches));

/* Two fingers anywhere on the stage pinch to zoom and drag to pan. Whatever the first finger had started (a painted hole,
   a pen point, a moved shape, a placed word) is put back. */
const touches=new Map();let pinch=null,beforeTouch=null;
const pinchMid=()=>{const[a,b]=[...touches.values()];return{x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.hypot(a.x-b.x,a.y-b.y)}};
stage.addEventListener("pointerdown",e=>{
  if(e.pointerType!=="touch"||e.target.closest(".hint,.zoom,.ctxbar"))return;
  if(e.isPrimary){touches.clear();pinch=null} // a first finger means no others are down, whatever an earlier gesture left behind
  touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
  // this runs before the card's own handler, so it records the state the first finger is about to change
  if(touches.size===1){beforeTouch={top:S.history[S.history.length-1],pen:S.pen.length,sels:[...S.sels],marq:S.marq&&{...S.marq},tool:S.tool};return}
  e.stopPropagation();e.preventDefault();
  if(touches.size>2||pinch)return;
  drag=null;card.classList.remove("moving");if(pan){card.style.cursor=pan.cur;pan=null;stage.classList.remove("panning")}
  if(beforeTouch){const b=beforeTouch;beforeTouch=null;
    if(S.history[S.history.length-1]!==b.top){const h=S.history.pop();S.raster=h.raster;S.layers=h.layers}
    S.sels=b.sels;S.marq=b.marq;if(S.tool!==b.tool)setTool(b.tool);S.pen.length=Math.min(S.pen.length,b.pen);compose()}
  const m=pinchMid();pinch={d:m.d,z:S.zoom,x:m.x,y:m.y}},{capture:true,signal:sig});
stage.addEventListener("pointermove",e=>{const t=touches.get(e.pointerId);if(!t)return;t.x=e.clientX;t.y=e.clientY;if(!pinch)return;
  e.stopPropagation();if(touches.size<2)return;
  // keep the point of the card that was under the fingers under them: that is the zoom and the pan in one step
  const m=pinchMid(),r0=card.getBoundingClientRect(),fx=(pinch.x-r0.left)/r0.width,fy=(pinch.y-r0.top)/r0.height;
  if(pinch.d>0)setZoom(pinch.z*m.d/pinch.d);
  const r1=card.getBoundingClientRect();stage.scrollLeft+=r1.left+fx*r1.width-m.x;stage.scrollTop+=r1.top+fy*r1.height-m.y;pinch.x=m.x;pinch.y=m.y},{capture:true,signal:sig});
const liftTouch=e=>{if(!touches.delete(e.pointerId))return;if(!pinch)return;e.stopPropagation();if(!touches.size){pinch=null;saveSoon()}};
stage.addEventListener("pointerup",liftTouch,{capture:true,signal:sig});stage.addEventListener("pointercancel",liftTouch,{capture:true,signal:sig});

/* Text layers are rasterised with web fonts. If a font arrives after the first draw the holes would differ from one load
   to the next, so the card is composed again once it is in. */
document.fonts?.addEventListener?.("loadingdone",e=>{if(e.fontfaces&&e.fontfaces.length&&leaves(S.layers).some(l=>l.kind==="text"))compose()},{signal:sig});

/* ============ boot ============ */
const start=saved=>{
  S.booting=true; // the knit preview is the costliest draw: paint the card first, then the fabric in a later task
  const local=loadLocal();
  const wantRows=(saved&&saved.rows)||(window.DME_INITIAL&&window.DME_INITIAL.rows)||(local&&local.rows)||ROWS;if(wantRows>=MIN_ROWS&&wantRows<=MAX_ROWS){ROWS=wantRows;SPEC.rows=wantRows;rc.height=ROWS*RS}
  buildCard();document.getElementById("cardRows").value=ROWS;document.getElementById("stRows").textContent=`24 × ${ROWS}`;
  if(local)applyPrefs(local);
  if(window.DME_INITIAL){const d=window.DME_INITIAL;saved={raster:String(d.raster||"").split("").map(Number),layers:d.layers||[],tiling:d.tiling,title:d.title};if(d.knit)applyPrefs({knit:d.knit});docId=d.id||null;window.DME_DOC_ID=d.id}
  if(!(saved&&saved.raster)&&local&&local.raster&&local.raster.length===COLS*ROWS)saved=local;
  if(saved&&saved.raster&&saved.raster.length===COLS*ROWS){S.raster=Uint8Array.from(saved.raster);S.layers=saved.layers||[];S.tiling=saved.tiling||S.tiling;S.title=saved.title||S.title;document.getElementById("title").value=S.title;document.querySelectorAll("[data-side]").forEach(b=>b.classList.toggle("on",S.tiling[b.dataset.side]))}
  else{
    // A starting pattern so the page opens with something on the needles: a diamond lattice and a row of type.
    S.layers.push({...base("Diamond",{fill:false,stroke:true,strokeWidth:1.2}),kind:"polygon",sides:4,radius:7,transform:{x:12,y:44,scaleX:1,scaleY:1,rotation:0}},
      {...base("Diamond small"),kind:"polygon",sides:4,radius:2.5,transform:{x:12,y:44,scaleX:1,scaleY:1,rotation:0}},
      {...base("Edge diamonds"),kind:"polygon",sides:4,radius:3.5,transform:{x:0,y:30,scaleX:1,scaleY:1,rotation:0}},
      {...base("Type"),kind:"text",text:"KH260",size:8,font:"'Barlow Condensed','Arial Narrow',sans-serif",bold:true,transform:{x:1.5,y:12,scaleX:1,scaleY:1,rotation:0}},
      {...base("Band",{fill:true,stroke:false}),kind:"rect",w:24,h:1,transform:{x:0,y:24,scaleX:1,scaleY:1,rotation:0}});
    for(let c=1;c<COLS;c+=2)S.raster[2*COLS+c]=1;
    for(let c=0;c<COLS;c+=2)S.raster[4*COLS+c]=1;
  }
  cardNote();setTool("pencil");compose();if(!(local&&local.fz))fitFz();syncBreakpoint();
  // a phone always opens with the whole card in view; a desktop restores the saved zoom
  if(local&&local.zoom&&!PHONE.matches)setZoom(local.zoom),centreCard();else fitZoom();
  document.fonts?.ready.then(()=>{if(!dead&&PHONE.matches)fitZoom()});
  /* The card is up. Everything else waits its turn, one idle moment each so no single task holds the page: the fabric
     (S.booting keeps render() from drawing it before then), the factory card thumbnails, then the background. */
  requestAnimationFrame(()=>whenIdle(()=>{S.booting=false;drawKnitNow();
    whenIdle(()=>{drawPresetThumbs();whenIdle(startBg)})}));
  window.claude?.hot?.snapshot?.(()=>({rows:ROWS,raster:Array.from(S.raster),layers:S.layers,tiling:S.tiling,title:S.title}));
};
window.claude?.hot?.ready?window.claude.hot.ready(start):start(window.claude?.hot?.data??{});

/* ============ teardown ============ */
/* Puts the shell back the way React rendered it: nothing the engine built, no state classes, default field values. A second
   mount on the same elements (React strict mode in development, or the same page shown with a new pattern) then starts
   exactly as a first one does. */
const resetDom=()=>{
  const q=id=>shell.querySelector("#"+id); // scoped: by now React may have taken this shell out of the document
  for(const id of["rail","swatches","presets","layerList","props","specgrid","shots","shotDots","laserView","card","cutSheet","cardNote","techNote","a11yLive","toast","shareNote","emailNote"])q(id)?.replaceChildren();
  shell.querySelectorAll("*").forEach(n=>{n.onclick=null;n.onchange=null;n.oninput=null});
  shell.querySelectorAll("input").forEach(i=>{if(i.type==="checkbox")i.checked=i.defaultChecked;else if(i.type!=="file")i.value=i.defaultValue});
  appRoot.classList.remove("focus");side.classList.remove("open");side.removeAttribute("role");side.removeAttribute("aria-modal");side.dataset.sheet="fabric";scrim.classList.remove("on");
  modal.classList.remove("open");shareModal.classList.remove("open");q("marqbar").classList.remove("on");penbar.classList.remove("on");q("selbar").classList.remove("on");stage.classList.remove("hand","panning");card.classList.remove("moving");
  appRoot.querySelectorAll(".flyout").forEach(n=>n.remove());q("toast").classList.remove("show");q("hint").classList.remove("off");q("fabric").classList.remove("knit");delete q("props").dataset.sel;
  focusBtn.title="Hide panels (F)";focusBtn.setAttribute("aria-label","Hide panels");focusBtn.removeAttribute("aria-expanded");focusBtn.removeAttribute("aria-pressed");
  q("libBtn").hidden=true;q("libBtn").disabled=false;q("dlBtn").classList.add("hidden");q("tgMore").hidden=true;q("emailBox").hidden=true;
  shell.querySelectorAll("#tech [data-t]").forEach(b=>b.classList.toggle("on",b.dataset.t==="fairisle"));
  q("fillChip").classList.add("on");q("strokeChip").classList.remove("on");shell.querySelectorAll("[data-side]").forEach(b=>b.classList.add("on"));
  q("layoutDesign").classList.add("on");q("layoutFactory").classList.remove("on");
  shell.querySelectorAll("[data-sheet-tab]").forEach(b=>{b.classList.remove("on");b.setAttribute("aria-pressed","false")});
  for(const a of["viewBox","width","height","style"])card.removeAttribute(a);card.setAttribute("aria-label","Punch card editor");
  kc.removeAttribute("style");kc.width=300;kc.height=150;kc.setAttribute("aria-label","Knit preview");
  bg.width=300;bg.height=150;
  q("stHoles").textContent="0";q("stRows").textContent="24 × 60";q("stLayers").textContent="0";q("modalTitle").textContent="Card";
};
const teardown=()=>{
  if(dead)return;dead=true;
  if(saveT!==null){clearTimeout(saveT);saveLocal()} // keep the last edit
  ac.abort();
  for(const id of timers)window.clearTimeout(id);for(const id of frames)window.cancelAnimationFrame(id);for(const id of idles)window.cancelIdleCallback?.(id);
  timers.clear();frames.clear();idles.clear();overlays.length=0;
  try{resetDom()}catch{} // the shell may already have been removed from the page
  delete window.DME_INITIAL;delete window.DME_DOC_ID;delete window.DME_SERVER;delete window.DME_LIBRARY;
  if(live&&live.teardown===teardown)live=null;
};
live={root:appRoot,teardown};
return teardown;

};
