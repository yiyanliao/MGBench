// Compare typed contacts on the viewer's chain assignment, independently of Cα fitting.
function createMaps({load,focus,clearSelection}) {
  const types={
    Hydrophobic:['Hydrophobic','#427854'],VdWContact:['vdW contact','#857d72'],
    HBDonor:['H-bond donor','#2366ad'],HBAcceptor:['H-bond acceptor','#8251a7'],
    Cationic:['Salt bridge (+)','#d65626'],Anionic:['Salt bridge (−)','#bd3463'],
    PiStacking:['π stacking','#aa7521'],PiCation:['π–cation','#166964'],CationPi:['Cation–π','#29958e'],
    XBDonor:['Halogen donor','#9e3d14'],XBAcceptor:['Halogen acceptor','#447d9d']
  };
  const classes={'Basic':['Arg','Lys','His'],'Acidic':['Asp','Glu'],'Aromatic':['Phe','Tyr','Trp'],
    'Aliphatic':['Ala','Ile','Val','Leu','Met','Pro','Gly'],'Polar':['Ser','Thr','Cys','Gln','Asn']};
  const colors={'Basic':'#dce9fa','Acidic':'#ffded8','Aromatic':'#ffedb5','Aliphatic':'#dfeecf','Polar':'#ebdff9'};
  const panel=$('diagram-area'), dialog=$('map-dialog'), side=$('map-side'), chain=$('map-chain'), kind=$('map-kind');
  const label={exp:'Experiment',pred:'Prediction'};
  const svgNode=(tag,props,parent,txt)=>{
    const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [k,v] of Object.entries(props))el.setAttribute(k,v);
    if(txt!=null)el.textContent=txt;
    parent.append(el);return el;
  };
  let scene, ticket=0;
  const stem=()=>[scene.pid,side.value==='exp'?'exp':scene.method+'_'+scene.n,chain.value||'AB',kind.value||'all','ProLIF'].join('_');
  function render(){
    const {pid,n,method,fps,db,links,poses}=scene;
    const k=side.value, fp=fps[k], drawing=db.drawings[fp.drawing];
    const chosen=links.filter(r=>r[k]&&(!chain.value||r.chain===chain.value)&&(!kind.value||r.type===kind.value));
    $('map-title').textContent=pid+' · '+(k==='exp'?'Experiment':method+' · '+(method==='bioemu2'?$('candidate').selectedOptions[0].text:'Rank '+n));
    const groups=new Map(), used=new Set(), csv=[['pdb','structure','ordinal','display_chain','structure_chain','residue','type','glue_indices_0based','protein_atoms','distance_A','shared']];
    for(const r of chosen){
      const h=r[k], res=h.res, key=res.chain+res.id;
      const anchors=r.type==='XBDonor'?h.atoms.slice(1):r.type==='XBAcceptor'?h.atoms.slice(0,1):h.atoms;
      const loc=anchors.map(i=>drawing.xy[i]);
      const point=[0,1].map(j=>loc.reduce((s,l)=>s+l[j],0)/loc.length);
      if(!groups.has(key))groups.set(key,{key,chain:res.chain,label:res.name+res.id,category:Object.keys(classes).find(c=>classes[c].includes(res.name)),links:[]});
      groups.get(key).links.push({...h,type:r.type,x:point[0],y:point[1]});
      used.add(r.type);
      csv.push([pid,k==='exp'?'exp':method,k==='exp'?'':n,res.chain,h.raw[0],res.name+res.id,r.type,h.atoms.join(' '),h.protein.join(' '),h.dist,scene.compare?!!(r.exp&&r.pred):'']);
    }
    $('map-csv').onclick=()=>saveCSV(csv,stem());
    const rows=[...groups.values()];
    for(const row of rows){
      for(const d of ['x','y'])row[d]=row.links.reduce((s,l)=>s+l[d],0)/row.links.length;
    }
    rows.sort((a,b)=>a.x-b.x);
    const height=Math.max(500,Math.ceil(rows.length/2)*39+36), offset=(height-420)/2;
    panel.replaceChildren();
    const svg=svgNode('svg',{viewBox:'0 0 940 '+height,width:940,height,role:'img','aria-label':'Protein and glue interaction diagram',style:'background:#fffdf8;font-family:Arial,sans-serif'},panel);
    const flat=new DOMParser().parseFromString(drawing.svg,'image/svg+xml').documentElement;
    const molecule=svgNode('g',{transform:'translate(165 '+offset+')'},svg);
    for(const path of flat.querySelectorAll('path')) molecule.append(document.importNode(path,true));
    const lines=svgNode('g',{},svg), labels=svgNode('g',{},svg);
    const left=rows.filter(r=>r.x<305).length;
    const capacity=Math.floor((height-25)/39);
    const mid=Math.max(rows.length-capacity,Math.min(capacity,left));
    for(const [i,half] of [rows.slice(0,mid),rows.slice(mid)].entries()){
      half.sort((a,b)=>a.y-b.y).forEach((r,j)=>{
        const group=svgNode('g',{'data-id':r.key,style:'cursor:grab;touch-action:none'},labels);
        const color='#423e38';
        svgNode('rect',{x:-60,y:-15,width:120,height:30,rx:15,fill:colors[r.category]||'#f5f3ee',stroke:'#8e887e'},group);
        svgNode('text',{x:0,y:5,'font-size':15,'font-weight':600,'text-anchor':'middle',fill:color},group,r.chain+' · '+r.label);
        const edges=r.links.map(hit=>{
          const c=types[hit.type][1],x=hit.x+165,y=hit.y+offset;
          const edge=svgNode('line',{x1:x,y1:y,stroke:c,'stroke-width':1.9,'stroke-dasharray':'5 3'},lines);
          svgNode('title',{},edge,types[hit.type][0]+' · '+hit.protein.join(', ')+' · '+hit.dist+' Å');
          svgNode('circle',{cx:x,cy:y,r:3,fill:c},lines);
          return edge;
        });
        svgNode('title',{},group,r.links.map(l=>types[l.type][0]+' · '+l.dist+' Å').join(' / '));
        const move=(x,y)=>{
          group.setAttribute('transform','translate('+x+' '+y+')');
          edges.forEach((edge,idx)=>{
            edge.setAttribute('x2',x+(x>470?-55:55));
            edge.setAttribute('y2',y+(idx-(edges.length-1)/2)*6);
          });
        };
        move(i?852:88,25+(j+.5)*(height-50)/half.length);
        group.onpointerdown=e=>{group.setPointerCapture(e.pointerId);e.preventDefault();};
        group.onpointermove=e=>{
          if(!group.hasPointerCapture(e.pointerId))return;
          const pt=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
          move(Math.max(61,Math.min(879,pt.x)),Math.max(16,Math.min(height-16,pt.y)));
        };
      });
    }
    const legend=$('map-legend');legend.replaceChildren();
    const categories=[...new Set(rows.map(r=>r.category))];
    for(const cat of categories){
      const item=node('b',cat);item.style.background=colors[cat];legend.append(item);
    }
    for(const type of used){
      const item=node('span',types[type][0]);item.style.color=types[type][1];legend.append(item);
    }
    if(!rows.length)legend.textContent='No interactions for this selection';
    $('map-warning').textContent=warning(db,fp,poses,k)+' '+chosen.length+' contacts · drag labels to move';
    $('map-svg').onclick=()=>{
      const copy=svg.cloneNode(true), note=[...used];
      const h=height+Math.ceil(note.length/4)*26+86;
      copy.setAttribute('height',h);copy.setAttribute('viewBox','0 0 940 '+h);
      svgNode('text',{x:14,y:height+16,fill:'#423e38','font-size':15},copy,$('map-title').textContent+' · ProLIF · implicit H · '+warning(db,fp,poses,k));
      note.forEach((t,i)=>svgNode('text',{x:15+i%4*232,y:height+40+Math.floor(i/4)*26,fill:types[t][1],'font-size':16},copy,types[t][0]));
      categories.forEach((c,i)=>{
        svgNode('rect',{x:15+i*175,y:h-37,width:150,height:26,rx:10,fill:colors[c]},copy);
        svgNode('text',{x:90+i*175,y:h-19,'text-anchor':'middle',fill:'#423e38','font-size':16},copy,c);
      });
      downloadBlob(new Blob([new XMLSerializer().serializeToString(copy)],{type:'image/svg+xml'}),stem()+'.svg');
    };
  }
  function warning(db,fp,poses,k) {
    const notes=[];
    if(k==='exp'&&db.reference!=='experimental')notes.push(db.reference.includes('incomplete')?'Partial experimental ligand':db.reference.includes('invalid')?'Nitro charges from input':'Legacy ligand mismatch');
    if(fp.error)notes.push(fp.error);
    if(fp.skipped?.length)notes.push('Skipped '+fp.skipped.map(id=>k==='exp'?id:'AB'[poses.order.indexOf(id[0])]+id.slice(1)).join(', '));
    return notes.join(' · ');
  }
  $('map-zoom').onclick=()=>{
    const big=panel.classList.toggle('enlarged');
    $('map-zoom').textContent=big?'Fit':'Enlarge';
    $('map-zoom').setAttribute('aria-pressed',String(big));
    panel.scrollLeft=(panel.scrollWidth-panel.clientWidth)/2;
  };
  $('map-reset').onclick=side.onchange=chain.onchange=kind.onchange=render;
  $('diagram').onclick=()=>{render();dialog.showModal();};
  async function show(pid,method,n,poses,visible,live,openMap){
    const token=++ticket;
    $('diagram').disabled=true;
    const list=$('contact-list'), summary=$('contact-summary'), head=$('contact-columns'), note=document.querySelector('.distance-note');
    list.replaceChildren();head.replaceChildren();summary.textContent='Loading ProLIF…';note.textContent='';
    try {
      const db=await load('interactions/'+pid);
      if(!live()||token!==ticket)return;
      const fps={exp:db.exp,pred:db.models[method]?.[n-1]};
      const available=visible.filter(k=>fps[k]&&!fps[k].error);
      const warnings=visible.map(k=>warning(db,fps[k],poses,k)).filter(Boolean);
      const paired=new Map(),mapped=new Map();
      for(const c of 'AB')for(const [i,j] of Object.entries(poses.mapping?.[c]||{}))mapped.set(c+j,c+i);
      for(const k of available){
        for(const [raw,type,atoms,protein,dist] of fps[k].hits){
          const ch=k==='exp'?raw[0]:'AB'[poses.order.indexOf(raw[0])];
          const id=ch+raw.slice(1), res=poses[k].residues.get(id);
          const key=(k==='exp'?id:mapped.get(id)||'*'+id)+'/'+type;
          if(!paired.has(key))paired.set(key,{chain:ch,type});
          paired.get(key)[k]={raw,atoms,protein,dist,res};
        }
      }
      const links=[...paired.values()].sort((a,b)=>a.chain.localeCompare(b.chain)||(a.exp||a.pred).res.id-(b.exp||b.pred).res.id);
      const shared=links.filter(r=>r.exp&&r.pred).length;
      scene={pid,n,method,poses,db,fps,links,openMap,compare:available.length===2};
      summary.textContent=available.length===2?fps.exp.hits.length+' exp. · '+fps.pred.hits.length+' pred. · '+shared+' shared':available.length?links.length+' contacts':'Unavailable';
      head.replaceChildren(...['Residue · type',...available.map(k=>k==='exp'?'Exp.':'Pred.')].map(s=>node('span',s)));
      for(const row of links){
        const r=(row.exp||row.pred).res;
        const button=node('button',undefined,'contact-row typed');
        const id=node('span');id.append(node('b',r.chain),r.name+r.id+(available.length===2&&!row.exp?'*':''),node('small',types[row.type][0]));button.append(id);
        for(const k of available)button.append(node('span',row[k]?row[k].dist.toFixed(2):'—',row[k]?k:'far'));
        button.title=available.filter(k=>row[k]).map(k=>label[k]+' · '+row[k].res.chain+row[k].res.id+' '+row[k].protein.join(' ')).join(' / ');
        button.onclick=()=>{
          clearSelection();button.setAttribute('aria-pressed','true');
          const items=[],points=[];
          for(const k of available)if(row[k]){
            const res=row[k].res;
            items.push({kind:k,chain:res.chain,id:res.id});points.push(res.position,res.glue);
          }
          focus(items,points,8);
        };
        list.append(button);
      }
      note.textContent=[...warnings,'ProLIF · implicit H · Å',available.length===2?'* Prediction numbering':''].filter(Boolean).join(' · ');
      side.replaceChildren(...available.map(k=>new Option(label[k],k)));
      chain.value='';
      kind.replaceChildren(new Option('All interactions',''),...[...new Set(links.map(x=>x.type))].map(t=>new Option(types[t][0],t)));
      $('diagram').disabled=!available.length;
      if(available.length&&scene.openMap)$('diagram').click();
    } catch(e){if(live()){console.error(e);summary.textContent='ProLIF unavailable';}}
  }
  return {show};
}
