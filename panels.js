const catalog = JSON.parse($('catalog').textContent);
const toBytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const asCSV = rows => rows.map(row => row.map(v => '"' + String(v ?? '').replaceAll('"','""') + '"').join(',')).join('\n') + '\n';
const saveCSV = (rows, name) => downloadBlob(new Blob([asCSV(rows)], {type:'text/csv'}), name+'.csv');
const zipBlob = files => new Blob([fflate.zipSync(files,{level:2})], {type:'application/zip'});
const passes = (v,k) => {
  const ligand = v.lddt > .8 && v.rmsd != null && v.rmsd < 2;
  const joint = v.dockq > .23 && ligand;
  return ({jointPb:joint && v.pb, joint, ligand, dockq23:v.dockq>.23,dockq49:v.dockq>.49,dockq80:v.dockq>.8})[k];
};
(() => {
  const byId = new Map(catalog.metadata.map(r=>[r.sample_id,r]));
  const short = {'domain-domain':'DD','domain-motif':'DM','heterodimerization-degrader':'Degrader',
    'heterodimerization-nondegrader':'Nondegrader','homodimerization':'Homodimer',H:'High',L:'Low'};
  const split=$('split'), metric=$('plot-metric'), plot=$('plot-body'), key=$('plot-key');
  const sort=$('plot-sort'), order=$('plot-order');
  const palette=['#347975','#cc793b','#80709b'];
  const rates=modeColumns('best25').filter(c=>c[2]==='rate').reverse();
  metric.replaceChildren(...rates.map(([id,name])=>new Option(name,id)));
  const a=(text,url,download)=>{const el=node('a',text); el.href=url; if(download)el.download=download; return el;};
  const fmt=(n,d)=>d ? (100*n/d).toFixed(1)+'%' : '—';
  const pdb=s=>s.split('_')[0];
  const href=(id,m,criterion)=>'#structure/'+id+'/'+m+'/both'+(criterion?'/A/auto/'+criterion:'');
  let exportRows, filtered, archive, page;
  function rankPlot(rows,options) {
    const scope=page==='splits'?split.value:page;
    const previous=sort.dataset.scope===scope?sort.value:null;
    sort.dataset.scope=scope;
    sort.replaceChildren(...options.map(([id,title])=>new Option(title,id)),new Option('Method order','original'));
    if([...sort.options].some(o=>o.value===previous))sort.value=previous;
    else order.value='desc';
    order.disabled=sort.value==='original';
    if(order.disabled)return rows;
    const score=options.find(([id])=>id===sort.value)[2];
    const scores=new Map(rows.map(m=>[m.id,score(m)]));
    return [...rows].sort((a,b)=>{
      const x=scores.get(a.id),y=scores.get(b.id);
      if(!Number.isFinite(x)||!Number.isFinite(y))return Number.isFinite(y)-Number.isFinite(x);
      return (order.value==='desc'?y-x:x-y)||a.name.localeCompare(b.name);
    });
  }
  function swatch(name,color,id) {
    const label=node(id?'button':'span'), dot=node('i');
    dot.style.background=color;
    label.append(dot,name);
    if(id){
      const active=sort.value===id;
      label.type='button';
      label.setAttribute('aria-pressed',String(active));
      label.title='Sort by '+name;
      if(active)label.append(order.value==='desc'?' ↓':' ↑');
      label.onclick=()=>{
        order.value=active&&order.value==='desc'?'asc':'desc';
        sort.value=id;
        render();
        key.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
      };
    }
    key.append(label);
  }
  function groups(filters,selected,mode) {
    const field=split.value;
    const labels=[...new Set(selected.map(r=>r[field]))].sort();
    const sets=labels.map(g=>selected.filter(r=>r[field]===g));
    const ids=new Map(selected.map(r=>[r.sample_id,labels.indexOf(r[field])]));
    const counts=new Map();
    const {rows}=selectResults(data,{...filters,mode},(m,s,v)=>{
      if(!catalog.cohort.includes(m))return;
      if(!counts.has(m))counts.set(m,sets.map(()=>[0,0]));
      const bin=counts.get(m)[ids.get(s)];
      bin[0]+=+v[metric.value]; bin[1]++;
    });
    $('plot-note').textContent='Original method cohort · trained by 2021-09-30';
    const options=labels.map((g,i)=>[g,short[g]||g,m=>{
      const [passed,scored]=counts.get(m.id)[i];
      return passed/scored;
    }]);
    if(labels.length!==1)options.push(['overall','Overall',m=>m.metrics[metric.value]]);
    const ranked=rankPlot(rows.filter(m=>counts.has(m.id)),options);
    labels.forEach((g,i)=>swatch((short[g]||g)+' · '+sets[i].length,palette[i],g));
    exportRows=[['method','mode','metric',field,'passed','scored','rate']];
    const grid=node('div',undefined,'bars');
    grid.style.setProperty('--n',Math.max(1,labels.length));
    for(const m of ranked){
      const row=node('div',undefined,'bar-line');
      row.append(node('strong',m.name));
      counts.get(m.id).forEach(([n,d],i)=>{
        const cell=node('div',undefined,'bar-cell'), track=node('div'), fill=node('i');
        cell.classList.toggle('sorted',sort.value===labels[i]);
        cell.title=(short[labels[i]]||labels[i])+' · '+n+' / '+d;
        cell.setAttribute('aria-label',cell.title);
        fill.style.background=palette[i]; fill.style.width=(d?n/d*100:0)+'%';
        track.append(fill);
        cell.append(track,node('span',fmt(n,d)),node('small',n+'/'+d));
        row.append(cell);
        exportRows.push([m.id,mode,metric.value,labels[i],n,d,d?n/d:'']);
      });
      grid.append(row);
    }
    plot.append(grid);
  }
  function collect(filters,mode) {
    const entries=new Map(), result=selectResults(data,{...filters,mode},(m,s,v)=>{
      if(!entries.has(m)) entries.set(m,new Map());
      entries.get(m).set(pdb(s),v[metric.value]);
    });
    return {entries,rows:result.rows};
  }
  function difficulty(filters,selected){
    const {entries,rows}=collect(filters,filters.mode);
    const cols=selected.map(r=>{
      const vals=rows.map(m=>entries.get(m.id).get(r.pdb_id)).filter(v=>v!=null);
      return {id:r.pdb_id,n:vals.length,k:vals.filter(Boolean).length};
    }).filter(c=>c.n).sort((a,b)=>a.k/a.n-b.k/b.n||a.id.localeCompare(b.id));
    swatch('Pass',palette[0]);swatch('Miss','var(--amber)');swatch('Unavailable','var(--line)');
    $('plot-note').textContent=cols.length+' complexes · hardest first · select a cell to view';
    const toggle=node('button','Show PDB labels','cite');
    const grid=node('div',undefined,'matrix compact');
    const active=node('div',undefined,'heat-readout');
    toggle.onclick=()=>{
      const compact=grid.classList.toggle('compact');
      toggle.textContent=compact?'Show PDB labels':'Fit overview';
    };
    $('plot-note').append(' · ',toggle);
    grid.style.setProperty('--cols',cols.length);
    grid.append(node('strong','Passes'));
    for(const c of cols) {
      const label=a(c.id,'#structure/'+c.id+'/exp/exp');
      label.append(node('small',c.k+'/'+c.n));grid.append(label);
    }
    exportRows=[['method','mode','metric','pdb','passed','methods_passing','methods_scored']];
    for (const m of rankPlot(rows,[['rate','Pass rate',m=>m.metrics[metric.value]]])) {
      const name=node('strong',m.name);
      name.append(node('small',fmt(m.metrics[metric.value],1)));
      grid.append(name);
      for(const c of cols) {
        const pass=entries.get(m.id).get(c.id);
        const button=pass==null?node('span'):a('',href(c.id,m.id,filters.mode==='best25'&&pass?metric.value:null));
        button.className=pass==null?'na':pass?'pass':'miss';
        button.title=m.name+' · '+c.id+' · '+(pass==null?'Unavailable':pass?'Pass':'Miss');
        button.setAttribute('aria-label',button.title);
        button.onpointerenter=button.onfocus=()=>{active.textContent=button.title+' · '+c.k+'/'+c.n+' methods';};
        grid.append(button);
        exportRows.push([m.id,filters.mode,metric.value,c.id,pass,c.k,c.n]);
      }
    }
    plot.append(grid,active);
    if(rows.some(r=>r.overlap)) $('plot-note').append(' · ⚠ possible training overlap');
  }
  function sampling(filters){
    const {entries,rows}=collect(filters,'top1'), best=collect(filters,'best25').entries;
    $('plot-note').textContent='Paired complexes · ranked methods'+(rows.some(m=>m.overlap)?' · ⚠ possible training overlap':'');
    exportRows=[['method','metric','pdb','top1','best25','recovered']];
    const list=node('div',undefined,'sampling');
    const summaries=[];
    for(const m of rows){
      const paired=[...entries.get(m.id)].filter(([s])=>best.get(m.id)?.has(s));
      if(!paired.length)continue;
      const n=paired.length,k=paired.filter(([,v])=>v).length, recovered=[];
      for(const [s,v] of paired){
        const found=best.get(m.id).get(s);
        if(!v&&found)recovered.push(s);
      }
      summaries.push({...m,n,k,recovered,paired});
    }
    const ranked=rankPlot(summaries,[
      ['best25','Best-of-25 rate',m=>(m.k+m.recovered.length)/m.n],
      ['top1','Top-1 rate',m=>m.k/m.n],
      ['gain','Gain (pp)',m=>m.recovered.length/m.n],
      ['count','Extra hits (+n)',m=>m.recovered.length]
    ]);
    swatch('Top-1',palette[0],'top1');swatch('Recovered in ranks 2–25',palette[1],'gain');swatch('No pass','var(--line)');
    for(const m of ranked){
      const {k,n,recovered,paired}=m;
      for(const [s,v] of paired){
        const found=best.get(m.id).get(s);
        exportRows.push([m.id,metric.value,s,v,found,!v&&found]);
      }
      const detail=node('details'), row=node('summary'), track=node('span',undefined,'stack');
      for(const [i,count] of [k,recovered.length].entries()){
        const part=node('i');
        part.style.width=count*100/n+'%';part.style.background=palette[i];track.append(part);
      }
      row.append(node('strong',m.name),track,node('span',k+' → '+(k+recovered.length)+' / '+n),node('b','+'+recovered.length));
      const links=node('div',undefined,'recoveries');
      for(const id of recovered.sort())links.append(a(id,href(id,m.id,metric.value)));
      if(!recovered.length)links.textContent='No additional successes';
      detail.append(row,links);list.append(detail);
    }
    plot.append(list);
  }
  function interactions(filters){
    const which=$('which-chain').value, titles=['All types','Hydrophobic','Hydrogen bonds'];
    const sample=a('8VOJ · Fig. 5B example ↗','#structure/8VOJ/exp/exp/A/auto/1/map');
    $('plot-note').textContent='Top-1 · mean recovery';
    if(selectCases(data,filters).some(r=>pdb(r.sample_id)==='8VOJ'))$('plot-note').append(' · ',sample);
    exportRows=[['method','sample_id','chains','contact_type','recovered','observed','recovery','exclusion']];
    if(!catalog.recovery){plot.textContent='Preparing fingerprints…';return;}
    const groups=new Map();
    const records=new Map();
    const {rows}=selectResults(data,{...filters,mode:'top1'},(m,s)=>{
      const tally=catalog.recovery[pdb(s)][m];
      const selected=which==='AB'?tally:[tally[which==='A'?0:1]];
      const reason=typeof tally==='string'?tally:selected.includes(null)?'unmapped or incomplete contacting residue':'';
      if(!groups.has(m))groups.set(m,titles.map(()=>[]));
      if(!records.has(m))records.set(m,[]);
      titles.forEach((type,i)=>{
        const sum=j=>selected.reduce((total,t)=>total+t[2*i+j],0);
        const k=reason?'':sum(0),n=reason?'':sum(1);
        if(n)groups.get(m)[i].push(k/n);
        records.get(m).push([m,s,which,type,k,n,n?k/n:'',reason||(!n?'no observed contacts of this type':'')]);
      });
    });
    if(rows.some(m=>m.overlap)) $('plot-note').append(' · ⚠ possible training overlap');
    const grid=node('div',undefined,'bars');grid.style.setProperty('--n',3);
    const ranked=rankPlot(rows,titles.map((title,i)=>[title,title,m=>{
      const values=groups.get(m.id)[i];
      return values.reduce((a,b)=>a+b,0)/values.length;
    }]));
    titles.forEach((s,i)=>swatch(s,palette[i],s));
    for(const m of ranked){
      exportRows.push(...records.get(m.id));
      const row=node('div',undefined,'bar-line');row.append(node('strong',m.name+(m.overlap?' ⚠':'')));
      groups.get(m.id).forEach((values,i)=>{
        const cell=node('div',undefined,'bar-cell'),track=node('div'),fill=node('i');
        cell.classList.toggle('sorted',sort.value===titles[i]);
        const n=values.length,total=values.reduce((a,b)=>a+b,0);
        cell.title=titles[i]+' · '+n+' complexes';
        fill.style.background=palette[i];fill.style.width=(n?total/n*100:0)+'%';
        track.append(fill);cell.append(track,node('span',fmt(total,n)),node('small','n='+n));
        row.append(cell);
      });
      grid.append(row);
    }
    plot.append(grid);
  }
  function gallery(figure){
    const files=$('figure-files'), list=$('figure-list');
    if(!Object.hasOwn(catalog.figures,figure))figure=Object.keys(catalog.figures)[0];
    list.replaceChildren();
    for(const [id,[label]] of Object.entries(catalog.figures)){
      const el=a(label,'#explore/figures/'+id);
      if(id===figure)el.setAttribute('aria-current','true');
      list.append(el);
    }
    const path='./dataset/'+figure+'.';
    files.replaceChildren(...['pdf','svg','csv'].map(ext=>a(ext.toUpperCase()+' ↓',path+ext,figure+'.'+ext)));
    const [,title,caption]=catalog.figures[figure];
    $('figure-view').src=path+'svg';$('figure-view').alt=title;
    const number=Object.keys(catalog.figures).indexOf(figure)+1;
    $('figure-caption').replaceChildren(node('strong','Figure '+number+'. '+title),caption);
  }
  function legend(mode) {
    const foot=$('plot-foot');
    if(page==='interactions'){
      foot.replaceChildren(node('strong','Top-1 contact recovery. '),
        'Bars average the fraction of experimental glue contacts recovered per complex, matching chain, residue and interaction type. '
        + 'ProLIF uses implicit hydrogens. Each n excludes unmapped contacts, chemistry exceptions and complexes without that contact type.');
      return;
    }
    const [id,label,,description]=rates.find(c=>c[0]===metric.value);
    const rule=id==='jointPb'?columns.find(c=>c[0]==='joint')[3]+' and a PoseBusters pass':description||label;
    const best=mode==='best25';
    const criteria=page==='sampling'||best?'One of 25 poses must meet all conditions for a Best-of-25 hit.':'All conditions apply to the first-ranked pose.';
    const guide={
      splits:'Bars show passes divided by scored complexes for each method and group. Legend counts include all selected complexes.',
      difficulty:'Rows are methods. Columns are complexes, ordered by the fraction of scored methods that pass, lowest first. Unavailable results are excluded.',
      sampling:'Counts show Top-1 hits → Best-of-25 hits / complexes scored in both modes. Expand a method to see additional hits.'
    };
    const title=page==='sampling'?'Sampling gain':(best?'Best-of-25':'Top-1')+(page==='splits'?' by group':' difficulty');
    foot.replaceChildren(node('strong',title+'. '),guide[page]+' '+rule+'. '+criteria);
  }
  function explore(filters){
    const [,tab,figure]=location.hash.split('/');
    page=['difficulty','sampling','interactions','figures'].includes(tab)?tab:'splits';
    for(const item of $('analyses').children)item.setAttribute('aria-current',String(item.hash==='#explore/'+page));
    form.hidden=page==='figures';
    form.classList.toggle('paired',['sampling','interactions'].includes(page));
    metric.hidden=page==='interactions'; $('which-chain').hidden=page!=='interactions';
    $('gallery').hidden=page!=='figures';
    $('plot-tools').hidden=$('live-plot').hidden=page==='figures';
    if(page==='figures'){gallery(figure);return;}
    plot.replaceChildren();key.replaceChildren();split.hidden=page!=='splits';
    const selected=selectCases(data,filters).map(r=>byId.get(r.sample_id));
    if(page==='splits')groups(filters,selected,filters.mode);
    if(page==='difficulty')difficulty(filters,selected);
    if(page==='sampling')sampling(filters);
    if(page==='interactions')interactions(filters);
    $('plot-export').disabled=exportRows.length<2;
    if(exportRows.length<2)plot.replaceChildren(node('p','No eligible results'));
    legend(filters.mode);
  }
  $('which-chain').onchange=split.onchange=metric.onchange=order.onchange=()=>render();
  sort.onchange=()=>{order.value='desc';render();};
  form.addEventListener('reset',()=>{delete sort.dataset.scope;});
  $('plot-export').onclick=()=>saveCSV(exportRows,'MGBench-'+page+'-'+(page==='splits'?split.value+'-':'')+(page==='interactions'?$('which-chain').value:metric.value));
  function metadataTable(rows){
    const fields=Object.keys(catalog.metadata[0]);
    return [fields,...rows.map(r=>fields.map(k=>r[k]))];
  }
  function dataset(filters){
    const ids=new Set(selectCases(data,filters).map(r=>r.sample_id)), q=$('find-case').value.toLowerCase().trim();
    filtered=catalog.metadata.filter(r=>ids.has(r.sample_id)&&[r.sample_id,r.protein_a,r.protein_b,r.glue,r.doi].some(s=>s.toLowerCase().includes(q)));
    $('dataset-count').textContent=filtered.length+' complexes';
    $('bundle').textContent='Download '+filtered.length+' ↓';$('bundle').disabled=!filtered.length;
    $('records').replaceChildren(...filtered.map(r=>{
      const tr=node('tr'), id=r.pdb_id, paper=a('Paper ↗','https://doi.org/'+r.doi);
      paper.target='_blank';paper.rel='noopener';paper.title=r.doi;
      for(const x of [a(id,'#structure/'+id+'/exp/exp'),r.edition,r.protein_a,r.protein_b,r.glue||r.glue_code,
        short[r.class]||r.class,short[r.domain_type],short[r.homology],r.release_date,r.doi?paper:'—',
        a('PDB ↓','./downloads/'+id+'/gt_complex.pdb',r.sample_id+'_gt_complex.pdb')]){
        const td=node('td');td.append(x||'—');if(typeof x==='string')td.title=x;tr.append(td);
      }
      return tr;
    }));
  }
  function sourceZip(){
    if(!archive)archive=new Promise((resolve,reject)=>{
      const script=node('script');window.mgArchive=s=>resolve(toBytes(s));
      script.src='./dataset/archive.js';
      script.onerror=()=>{archive=null;reject(new Error('Cannot load dataset'));};
      script.onload=()=>script.remove();document.head.append(script);
    });
    return archive;
  }
  $('bundle').onclick=async()=>{
    const f=$('bundle-format').value,list=filtered,stem='MGBench-'+list.length+'-'+f;
    if(f==='csv'){saveCSV(metadataTable(list),stem);return;}
    const btn=$('bundle'), prev=btn.textContent; btn.disabled=true;btn.textContent='Packing…';
    try {
      const wanted=new Set(['README.txt']);
      if(f==='all'||f==='llm')wanted.add('inputs/llm/prompt.txt');
      for(const r of list){
        if(f==='all'||f==='pdb')wanted.add('data/'+(r.edition==='v1'?'MGBench_pdbs':'MGBench_v2_pdbs')+'/'+r.sample_id+'/gt_complex.pdb');
        if(f==='all'||f==='af3')wanted.add('inputs/alphafold3/'+r.pdb_id+'.json');
        if(f==='all'||f==='llm')wanted.add('inputs/llm/cases/'+r.sample_id+'/input.json');
      }
      const files=fflate.unzipSync(await sourceZip(),{filter:x=>wanted.has(x.name)});
      if(wanted.size!==Object.keys(files).length)throw new Error('Incomplete bundle');
      files['data/mgbench_metadata.csv']=fflate.strToU8(asCSV(metadataTable(list)));
      if(f==='all'||f==='llm')files['inputs/llm/index.csv']=fflate.strToU8(asCSV([['sample_id','pdb_id','edition'],...list.map(r=>[r.sample_id,r.pdb_id,r.edition])]));
      downloadBlob(zipBlob(files),stem+'.zip');btn.textContent=prev;
    } catch(err){btn.textContent='Retry download';console.error(err);}
    finally {btn.disabled=!filtered.length;}
  };
  $('find-case').oninput=()=>render();
  $('reset-cases').onclick=()=>{$('find-case').value='';form.reset();};
  window.mgPanels=filters=>{
    if(!$('explore').hidden)explore(filters);
    if(!$('dataset').hidden)dataset(filters);
  };
})();
