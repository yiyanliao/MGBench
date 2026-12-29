(() => {
  const info = JSON.parse($('case-info').textContent);
  const all = Object.keys(info).sort();
  const names = new Map(data.methods.map(m => [m.id, m]));
  const cases = new Map(data.cases.map(c => [c.sample_id, c]));
  const board = $('rankings'), page = $('explorer');
  const method = $('case-method'), search = $('case-search'), fit = $('fit-on');
  const modes = [...$('view-mode').querySelectorAll('button')];
  const scores = new Map();
  let number=1, listing=[], currentZip, usedURL, criterion, useFP=false, openMap=false;
  const picker=$('candidate');
  const remote = catalog.coordinates === 'r2';
  const compactR2 = remote && catalog.storageVersion === 2;
  let referenceOnly;
  function coordinateMode(only) {
    referenceOnly = only;
    $('view-mode').hidden = only;
    document.querySelector('label[for="case-method"]').textContent = only ? 'Scores' : 'Model';
    $('show-list').textContent = only ? 'Compare 25 scores' : 'Compare 25';
  }
  const candidateLabel=(m,n,row)=>m==='bioemu2'?'Seed '+row.seed+' · Frame '+row.sample:'Rank '+n;
  const choose=n=>{location.hash=link(active,model,view)+'/'+fit.value+'/auto/'+n;};
  const cache = new Map(), requests = new Map();
  let active, model = 'af3', view = 'both', revision = 0, poses, scene, viewer;
  let available = all, requestedOrder, alternateOrder, preferredModel = 'af3';
  let queue = Promise.resolve();
  const palette = { exp: ['#376995','#388576','#d79716'], pred: ['#d4714e','#a05a81','#8e283c'] };
  const trace = createMGTrace($('trace'), palette);
  let ready = false, lite = false, failed = false;
  function renderer() {
    const showTrace = !ready || lite;
    $('viewport').classList.toggle('trace', showTrace);
    $('trace').hidden = $('trace-label').hidden = !showTrace;
    $('mol-credit').hidden = showTrace;
    $('renderer').hidden = !ready;
    $('renderer').textContent = showTrace ? 'Show Mol*' : 'Show trace';
    if (showTrace) trace.paint();
  }
  $('renderer').onclick = () => { lite = !lite; renderer(); };
  function fallback() {
    failed = true;
    ready = false;
    renderer();
    $('trace-label').title = 'Mol* unavailable. Drag to rotate, scroll to zoom.';
  }
  $('mol').addEventListener('webglcontextlost', fallback, true);
  const score = (id, m) => scores.get(id)?.get(m);
  const link = (id, m, mode) => ['#structure', id, m || 'exp', mode].join('/');
  const preferred = list => [active, '7DY7'].find(id => list.includes(id)) || list[0];
  const selectedView = () => referenceOnly ? ['exp'] : view === 'both' ? ['exp', 'pred'] : [view];

  function boardFilters(filters) {
    const selected = new Set(selectCases(data, filters).map(r => r.sample_id));
    available = all.filter(id => selected.has(info[id].sample_id));
    $('clear-board').hidden = available.length === all.length && !filters.search &&
      !filters.postCutoff && !filters.cutoff;
    scores.clear();
    selectResults(data, { ...filters, mode: 'top1' }, (m, sid, result) => {
      const id = sid.split('_')[0];
      if (!scores.has(id)) scores.set(id, new Map());
      scores.get(id).set(m, result);
    });
    selectResults(data, { ...filters, mode: 'best25' }, (m,sid,result)=>{
      const id=sid.slice(0,4);
      if(!scores.has(id)) scores.set(id,new Map());
      if(!scores.get(id).has(m))scores.get(id).set(m,result);
    });
    window.mgMethodLink = m => {
      const id = preferred(all.filter(id => score(id, m)));
      return id && link(id, m, 'both');
    };
  }
  window.mgBoardFilters = boardFilters;
  $('board-title').hidden = true;
  $('view-links').hidden = false;
  const project = $('project');
  if (project) {
    $('board-title').parentElement.href='#home';
    $('project-references').onclick=()=>showReferences();
    const examples = [...project.querySelectorAll('.project-example')];
    let example = 0;
    const advance = step => {
      examples[example].hidden=true;
      example=(example+step+examples.length)%examples.length;
      examples[example].hidden=false;
      $('project-position').textContent=(example+1)+' / '+examples.length;
    };
    $('project-prev').onclick=()=>advance(-1);
    $('project-next').onclick=()=>advance(1);
  }
  render();

  function script(url) {
    return new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = url;
      tag.onload = () => { tag.remove(); resolve(); };
      tag.onerror = () => { tag.remove(); reject(new Error('Could not load ' + url)); };
      document.head.append(tag);
    });
  }
  // Local classic scripts also work when a snapshot is opened via file://.
  window.mgPose = (key, bytes) => {
    const packed = Uint8Array.from(atob(bytes), c => c.charCodeAt(0));
    if (window.fflate) {
      requests.set(key, JSON.parse(fflate.strFromU8(fflate.gunzipSync(packed))));
    } else {
      const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
      requests.set(key, new Response(stream).json());
    }
  };
  window.mgList=(key,list)=>requests.set(key+'/list',list);
  window.mgCandidate=(key,bytes,zip)=>{
    window.mgPose(key,bytes);
    const pose=requests.get(key);
    requests.set(key,Promise.resolve(pose).then(p=>({...p,zip})));
  };
  function load(key) {
    if (!cache.has(key)) {
      if (cache.size >= 8) cache.delete(cache.keys().next().value);
      const base = key.startsWith('interactions/')?'./':key.endsWith('/exp')?'./structures/':catalog.base+'/';
      const asset = script(base + key + '.js').then(() => {
        const result = requests.get(key);
        requests.delete(key);
        if (!result) throw new Error('Cannot decode structure');
        return result;
      }).catch(error => { cache.delete(key); throw error; });
      cache.set(key, asset);
    }
    return cache.get(key);
  }
  // The Pages release pins each binary view and ZIP. Never execute remote scripts.
  async function remoteParts(group, kind, slot, specs) {
    const url = [catalog.storageBase, catalog.remoteGroups[group], kind, slot].join('/');
    const response = await fetch(url, {credentials:'omit', redirect:'error', signal:AbortSignal.timeout(60000)});
    const length = specs.reduce((n, [size]) => n+size, 0);
    if (!response.ok || (response.headers.has('content-length') &&
        Number(response.headers.get('content-length')) !== length)) throw new Error('Unexpected structure response');
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length !== length) throw new Error('Truncated structure response');
    let offset = 0;
    const parts = [];
    for (const [size, expected] of specs) {
      const part = bytes.subarray(offset, offset+size);
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', part));
      if (Array.from(digest, n => n.toString(16).padStart(2,'0')).join('') !== expected)
        throw new Error('Candidate integrity check failed');
      parts.push(part);
      offset += size;
    }
    return parts;
  }
  async function readPose(group, n, row) {
    if (!remote) return load(group+'/'+n);
    const [bytes] = await remoteParts(group,'view',n,[row.asset.view]);
    const raw = compactR2 ? unpackMGBenchPart(bytes)['view.json'] : fflate.gunzipSync(bytes);
    const pose = JSON.parse(fflate.strFromU8(raw));
    if (pose.slot[0] !== row.seed || pose.slot[1] !== row.sample) throw new Error('Wrong candidate');
    return pose;
  }
  function getViewer() {
    if (!viewer) {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') || probe.getContext('webgl');
      if (!gl) throw new Error('WebGL disabled');
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    if (!viewer) viewer = script('./mol.js?v=1227b').then(() => window.createMGViewer($('mol')));
    return viewer;
  }
  function message(text) {
    $('viewer-status').textContent = text;
    $('viewer-status').hidden = !text;
    $('focus-glue').disabled = $('reset-view').disabled = !!text;
  }
  function enqueue(work) {
    const requested = revision;
    queue = queue.then(async () => {
      if (requested !== revision || failed) return;
      const v = await getViewer();
      if (requested === revision) await work(v);
    }).catch(error => {
      console.warn('Mol* unavailable. Using Cα traces.', error);
      if (requested === revision) fallback();
    });
  }

  function drawList() {
    const q = search.value.trim().toLowerCase();
    const ids = available.filter(id => {
      const r = info[id];
      return [id, r.sample_id, r.protein_a, r.protein_b, r.glue_code, r.glue]
        .some(value => value.toLowerCase().includes(q));
    });
    $('case-count').textContent = ids.length;
    const list = $('case-list');
    list.replaceChildren(...ids.map(id => {
      const button = node('button'), glue = info[id].glue || info[id].glue_code;
      button.append(node('strong', id), node('span', glue));
      button.title = id + ' · ' + glue;
      if (id === active) button.setAttribute('aria-current', 'true');
      button.onclick = () => {
        if (search.value) search.value = '';
        const next = score(id, preferredModel) ? preferredModel : '';
        if (active === id) drawList();
        else location.hash = link(id, preferredModel, !next ? 'exp' : model ? view : 'both');
      };
      return button;
    }));
    if (!ids.length) list.append(node('p', 'No matching complex'));
    const current = list.querySelector('[aria-current]');
    if (current && !q) {
      const rect = current.getBoundingClientRect(), parent = list.getBoundingClientRect();
      if (rect.top < parent.top || rect.bottom > parent.bottom) list.scrollTop += rect.top - parent.top - 40;
      if (rect.left < parent.left || rect.right > parent.right) list.scrollLeft += rect.left - parent.left;
    }
  }
  search.oninput = drawList;
  $('clear-board').onclick = () => {
    form.reset();
    render();
    route();
  };
  search.onkeydown = event => {
    if (event.key === 'Enter') $('case-list').querySelector('button')?.click();
  };

  function header() {
    const r = info[active];
    $('pdb-link').href = 'https://www.rcsb.org/structure/' + active;
    $('pdb-link').textContent = active;
    $('glue-name').textContent = [r.glue, r.glue_code].filter(Boolean).join(' · ');
    $('paper').hidden = !r.doi;
    $('paper').href = 'https://doi.org/' + r.doi;
    $('partners').replaceChildren(...['a', 'b'].map(chain => {
      const span = node('span');
      span.append(node('b', chain.toUpperCase()), r['protein_' + chain]);
      span.title = 'PDB author chain ' + r['chain_' + chain];
      return span;
    }));
    const options = data.methods.filter(m => score(active, m.id)).map(m => new Option(m.name, m.id));
    if (!model) options.unshift(new Option(options.length ? 'Choose a method' : 'No eligible model', ''));
    method.replaceChildren(...options);
    method.value = model;
    $('cite-model').hidden = !model;
    $('output-terms').hidden = referenceOnly || model !== 'af3' || view === 'exp';
    method.disabled = !model && options.length === 1;
    for (const b of modes) {
      b.setAttribute('aria-pressed', b.dataset.view === view);
      b.disabled = !model && b.dataset.view !== 'exp';
    }
    $('legend').replaceChildren(...selectedView().map(kind => {
      const line = node('div');
      line.append(node('span', kind === 'exp' ? 'Experiment' : 'Prediction'));
      ['A','B','Glue'].forEach((label, i) => {
        const part = node('span'), dot = node('i');
        dot.style.setProperty('--ink', palette[kind][i]);
        part.append(dot, label);
        line.append(part);
      });
      return line;
    }));
    const meta = cases.get(r.sample_id);
    const metrics = $('case-metrics');
    const s = listing[number-1];
    const cutoff = names.get(model)?.cutoff;
    $('overlap-note').textContent = view !== 'exp' && cutoff && meta.release_date && meta.release_date <= cutoff
      ? 'Possible training overlap · Released ' + meta.release_date + ' · Cutoff ' + cutoff : '';
    $('candidate-tools').hidden = !model || view==='exp' || !s;
    if(s){
      picker.replaceChildren(...listing.map((r,i)=>new Option(candidateLabel(model,i+1,r),i+1)));
      picker.value=number;
      $('previous-pose').disabled=number<=1;
      $('next-pose').disabled=number>=listing.length;
      $('pass-label').textContent=passes(s,'jointPb')?'Joint + PB-valid':passes(s,'joint')?'Joint pass':s.rmsd==null?'Missing RMSD':'';
    }
    const readouts = view === 'exp' ? [
      ['Released', meta.release_date || '—'], ['Resolution', r.resolution ? r.resolution + ' Å' : '—'],
      ['PDB chains', r.chain_a + ' / ' + r.chain_b], ['Version', meta.edition]
    ] : !s ? [] : [
      ['DockQ', s.dockq.toFixed(3), s.dockq > .23], ['lDDT-PLI', s.lddt.toFixed(3), s.lddt > .80],
      ['Ligand RMSD', s.rmsd == null ? '—' : s.rmsd.toFixed(2) + ' Å', s.rmsd != null && s.rmsd < 2], ['PB-valid', s.pb ? 'Yes' : 'No', s.pb]
    ];
    metrics.replaceChildren(...readouts.map(([name, text, pass]) => {
      const cell = node('div');
      cell.append(node('span', name), node('strong', text, pass === false ? 'miss' : ''));
      return cell;
    }));
    $('fit-control').hidden = view !== 'both';
    $('fit-description').textContent = view === 'exp' ? r.experimental_method : '';
    $('pose-id').textContent = '';
    if (referenceOnly && s) {
      $('fit-description').textContent = 'Experimental structure · ' + r.experimental_method;
      $('pose-id').textContent = names.get(model).name + ' scores · ' + candidateLabel(model,number,s);
    }
  }

  // Distances use original coordinates, before the display-only rigid transform.
  function parse(pdb, transform, order = 'AB') {
    const residues = new Map(), ligand = [], lines = [];
    for (const line of pdb.split('\n')) {
      if (line.length < 54) continue;
      const xyz = [30,38,46].map(i => Number(line.slice(i, i + 8)));
      const pos = transform ? transform.translation.map((t, j) =>
        xyz.reduce((a, x, i) => a + x * transform.rotation[i][j], t)) : xyz;
      const chain = line[21] === 'C' ? 'C' : 'AB'[order.indexOf(line[21])];
      const id = Number(line.slice(22, 26));
      const key = chain + id;
      if (chain === 'C') ligand.push({ xyz, pos });
      else {
        if (!residues.has(key)) {
          const name = line.slice(17, 20).trim();
          residues.set(key, { chain, id, name: name[0] + name.slice(1).toLowerCase(), atoms: [], distance: Infinity });
        }
        residues.get(key).atoms.push({ xyz, pos });
        if (line.slice(12,16).trim() === 'CA') residues.get(key).ca = pos;
      }
      lines.push(line.slice(0,21) + chain + line.slice(22,30) +
        pos.map(x => x.toFixed(3).padStart(8)).join('') + line.slice(54));
    }
    for (const residue of residues.values()) {
      let best = Infinity;
      for (const { xyz: a, pos } of residue.atoms) {
        for (const { xyz: b, pos: other } of ligand) {
          const d = (a[0]-b[0])**2 + (a[1]-b[1])**2 + (a[2]-b[2])**2;
          if (d < best) {
            best = d;
            residue.position = pos;
            residue.glue = other;
          }
        }
      }
      residue.distance = Math.sqrt(best);
    }
    return { pdb: lines.join('\n') + '\nEND\n', residues, ligand };
  }

  function clearSelection() {
    for (const button of $('contact-list').querySelectorAll('[aria-pressed=true]')) {
      button.setAttribute('aria-pressed', 'false');
    }
  }
  function focus(items, points, minRadius) {
    const center = [0,1,2].map(i => points.reduce((s, p) => s + p[i], 0) / points.length);
    const radius = Math.max(minRadius, ...points.map(p => Math.hypot(...p.map((x,i) => x - center[i])) + 3));
    trace.focus(items, center, radius);
    enqueue(v => v.focus(items, center, radius));
  }
  const maps=createMaps({load, focus, clearSelection});
  function contacts() {
    $('distances').setAttribute('aria-pressed',String(!useFP));
    $('prolif').setAttribute('aria-pressed',String(useFP));
    $('contact-cutoff').hidden=useFP;
    $('diagram').hidden=!useFP;
    if(useFP){
      const v=revision;
      maps.show(active,model,number,poses,selectedView(),()=>v===revision && useFP,openMap);
      openMap=false;
      return;
    }
    const cutoff = Number($('contact-cutoff').value);
    const show = selectedView(), label = { exp: 'Exp.', pred: 'Pred.' };
    const pairs = [], mapped = new Set();
    const row = (exp, pred) => {
      const pair = { exp, pred };
      const distance = Math.min(...show.map(k => pair[k]?.distance ?? Infinity));
      if (distance <= cutoff) pairs.push({ ...pair, distance });
    };
    for (const exp of poses.exp.residues.values()) {
      const id = poses.mapping?.[exp.chain][exp.id];
      const pred = id == null ? null : poses.pred.residues.get(exp.chain + id);
      if (pred) mapped.add(pred);
      row(exp, pred);
    }
    if (poses.pred) for (const pred of poses.pred.residues.values()) if (!mapped.has(pred)) row(null, pred);
    const within = (pair, k) => pair[k]?.distance <= cutoff;
    const counts = show.map(k => pairs.filter(pair => within(pair, k)).length);
    const shared = pairs.filter(pair => within(pair, 'exp') && within(pair, 'pred')).length;
    $('contact-summary').textContent = show.length === 2 ?
      counts[0] + ' exp. · ' + counts[1] + ' pred. · ' + shared + ' shared' : counts[0] + ' residues';
    $('contact-columns').replaceChildren(...['Residue', ...show.map(k => label[k])].map(v => node('span', v)));
    $('contact-list').replaceChildren(...pairs.sort((a,b) => a.distance - b.distance).map(pair => {
      const r = pair.exp || pair.pred;
      const button = node('button', undefined, 'contact-row');
      const name = node('span');
      name.append(node('b', r.chain), r.name + r.id + (pair.exp ? '' : '*'));
      button.append(name);
      button.title = pair.exp ? 'Experiment numbering' : '* Prediction numbering · no mapped experimental residue';
      for (const k of show) {
        const value = pair[k]?.distance;
        button.append(node('span', value == null ? '—' : value.toFixed(2), within(pair, k) ? k : 'far'));
      }
      button.setAttribute('aria-pressed', 'false');
      button.onclick = () => {
        clearSelection();
        button.setAttribute('aria-pressed', 'true');
        const items = [], points = [];
        for (const kind of show) {
          const residue = pair[kind];
          if (!residue) continue;
          items.push({ kind, chain: residue.chain, id: residue.id });
          if (within(pair, kind)) points.push(residue.position, residue.glue);
        }
        focus(items, points, 8);
      };
      return button;
    }));
    document.querySelector('.distance-note').textContent = 'Nearest heavy atoms, Å' +
      (pairs.some(pair => !pair.exp) ? ' · * Prediction numbering' : '');
  }

  function displayPose(assets) {
    const [exp, pred] = assets;
    const assignment = pred?.alternate && pred.alternate.order === requestedOrder ? pred.alternate : pred;
    if (pred && !assignment.fits[fit.value]) fit.value = 'AB';
    const transform = assignment?.fits[fit.value];
    for (const opt of fit.options) opt.disabled = !assignment?.fits[opt.value];
    const order = assignment?.order;
    alternateOrder = order === 'AB' ? 'BA' : 'AB';
    $('swap').hidden = view !== 'both' || !pred?.alternate;
    $('swap').textContent = 'AB → ' + order + ' ⇄';
    $('swap').setAttribute('aria-label', 'Experimental AB to predicted ' + order + '. Swap chains');
    const hash = link(active, model, view) + (pred ? '/' + fit.value + '/' + order + '/' + number :
      referenceOnly && model ? '/A/auto/' + number : '');
    history.replaceState(null, '', hash);
    currentZip = pred?.zip;
    const newScene = referenceOnly ? active : [active, model, number, fit.value, order].join('/');
    if (poses?.key !== newScene) {
      poses = { key: newScene, exp: parse(exp.pdb), pred: pred && parse(pred.pdb, transform, order), mapping: assignment?.mapping };
    }
    if (pred) {
      poses.order = order;
      poses.sample = 'Seed ' + pred.slot[0] + ' · ' +
        (model === 'deepternary' ? pred.slot[1] : (model==='bioemu2'?'Frame ':'Sample ') + pred.slot[1]);
      if (view !== 'exp') $('pose-id').textContent = poses.sample;
      if (view === 'both') {
        const n = [...poses.exp.residues.values()].filter(r => fit.value.includes(r.chain)).length;
        $('fit-description').textContent = transform.n + '/' + n + ' aligned · ' + transform.rms.toFixed(2) + ' Å RMSD';
      }
    }
    contacts();
    trace.load(poses, selectedView());
    message('');
    const frame = poses;
    const version = revision;
    enqueue(async v => {
      if (scene !== newScene) {
        scene = null;
        await v.load(frame.exp.pdb, frame.pred?.pdb);
        if (version !== revision) return;
        scene = newScene;
      }
      await v.visibility(selectedView());
      await v.focus([], null);
      if (version === revision && !failed) {
        ready = true;
        renderer();
      }
    });
  }

  let lastSection;
  async function route() {
    const current = ++revision;
    $('download-dialog').close();
    $('structures-download').disabled = true;
    $('candidate-dialog').close(); $('map-dialog').close();
    const [section, id, m, mode, anchor, order, requested] = location.hash.slice(1).split('/');
    const tab = section || (project ? 'home' : 'leaderboard');
    const home = project && tab === 'home';
    if (project) project.hidden = !home;
    const open = tab === 'structure';
    if(tab!==lastSection)window.scrollTo(0,0);
    lastSection=tab;
    page.hidden = !open;
    $('explore').hidden=tab!=='explore';
    $('dataset').hidden=tab!=='dataset';
    board.hidden=home||open||!$('explore').hidden||!$('dataset').hidden;
    form.hidden=home||open;
    form.classList.toggle('catalog',tab==='dataset');
    form.classList.remove('paired');
    for (const el of $('view-links').children) {
      if (el.hash==='#'+(board.hidden?tab:'leaderboard')) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
    }
    if (!open) {
      document.title = home ? 'MGBench v2 · Molecular glue ternary structure prediction' :
        'MGBench · '+(board.hidden?tab:'leaderboard');
      render();
      return;
    }
    listing=[];number=1;currentZip=null;criterion=requested;
    $('prolif').disabled=$('distances').disabled=$('diagram').disabled=true;
    if (['A','B','AB'].includes(anchor)) fit.value = anchor;
    openMap=location.hash.endsWith('/map');
    if(openMap)useFP=true;
    requestedOrder = order;
    if ((openMap || m==='exp') && all.includes(id) && !available.includes(id)) {
      form.reset();
      render();
    }
    if (!available.length) available = all;
    if (!available.includes(id)) {
      active = preferred(available.filter(id => scores.has(id))) || preferred(available);
      model = score(active, model) ? model : (scores.get(active)?.keys().next().value || '');
      view = model ? view : 'exp';
    } else {
      active = id;
      model = score(id, m) ? m : '';
      view = model && ['exp','pred','both'].includes(mode) ? mode : model ? 'both' : 'exp';
    }
    coordinateMode(catalog.coordinates === 'experimental' ||
      (remote && !Object.hasOwn(catalog.remoteGroups, active+'/'+model)));
    if (referenceOnly) view = model ? 'scores' : 'exp';
    else if (view === 'scores') view = model ? 'both' : 'exp';
    if (model) preferredModel = model;
    else if (m === 'exp' || !m) preferredModel = '';
    document.title = active + (view === 'exp' ? ' · Experiment' : ' · ' + names.get(model).name) + ' · MGBench';
    drawList();
    header();
    $('contact-list').replaceChildren();
    $('contact-list').scrollTop = 0;
    $('contact-summary').textContent = '';
    $('contact-columns').replaceChildren();
    $('swap').hidden = true;
    $('contact-cutoff').disabled = true;
    ready = false;
    renderer();
    message('Loading ' + active + '…');
    try {
      const group=active+'/'+model;
      const [exp, records]=await Promise.all([load(active+'/exp'), model?load(group+'/list'):[]]);
      if(revision!==current)return;
      listing=records;
      if (model) {
        if(listing.length!==25) throw new Error('Bad candidate list');
        const ordinal=Number(criterion);
        number=Number.isInteger(ordinal)&&ordinal>=1&&ordinal<=25?ordinal:
          Math.max(1,listing.findIndex(v=>passes(v,criterion))+1);
        header();
      }
      const assets=[exp,model && !referenceOnly ? await readPose(group,number,listing[number-1]):null];
      if (revision === current) {
        $('distances').disabled=$('prolif').disabled=false;
        displayPose(assets);
        $('contact-cutoff').disabled = false;
        $('structures-download').disabled = false;
      }
    } catch (error) {
      console.error(error);
      if (revision === current && model) {
        if (remote && listing.length === 25) {
          coordinateMode(true);
          view='scores';
        } else { model='';view='exp'; }
        header();
        const exp=await load(active+'/exp').catch(()=>null);
        if(current!==revision)return;
        if(exp){
          displayPose([exp,null]);$('structures-download').disabled=false;
          $('distances').disabled=$('prolif').disabled=$('contact-cutoff').disabled=false;
          $('overlap-note').textContent=['Candidate unavailable · showing the experiment',
            $('overlap-note').textContent].filter(Boolean).join(' · ');
          return;
        }
      }
      if(revision===current)message('Structure unavailable. Reload to try again.');
    }
  }
  $('cite-model').onclick = () => showReferences(model);
  $('structures-download').onclick = () => {
    const sid = info[active].sample_id;
    const base = './downloads/' + active + '/';
    $('download-title').textContent = active + ' · Coordinates';
    $('download-exp').href = base + 'gt_complex.pdb';
    $('download-exp').download = sid + '_gt_complex.pdb';
    $('download-pred').hidden = $('download-all').hidden = !model || referenceOnly;
    if(usedURL)URL.revokeObjectURL(usedURL);
    $('download-fit').hidden = !model || view !== 'both' || !window.fflate;
    $('download-notice').replaceChildren();
    if (model && !referenceOnly) {
      $('download-method').textContent = names.get(model).name + ' · '+candidateLabel(model,number,listing[number-1]);
      $('download-slot').textContent = poses.sample + ' · ' +
        (model === 'deepternary' ? 'PDB + SDF' : 'mmCIF') + ' · ZIP';
      const a=$('download-pred'), filename=sid + '_' + model + '_' + fileKey(listing[number-1]) + '.zip';
      a.download=filename;
      if(remote){
        const group=active+'/'+model, n=number, spec=listing[n-1].asset.zip;
        const label=$('download-slot').textContent;
        let pending=false;
        a.href='#';
        a.onclick=async event=>{
          event.preventDefault();
          if(pending)return;
          pending=true;
          $('download-slot').textContent='Downloading…';
          try {
            const [bytes]=await remoteParts(group,'zip',n,[spec]);
            const blob=compactR2 ? zipBlob(unpackMGBenchPart(bytes)) : new Blob([bytes],{type:'application/zip'});
            downloadBlob(blob,filename);
            if(a.download===filename)$('download-slot').textContent=label;
          } catch(error){
            if(a.download===filename)$('download-slot').textContent='Incomplete download · retry';
            console.error(error);
          } finally {pending=false;}
        };
      } else {
        usedURL=URL.createObjectURL(new Blob([toBytes(currentZip)],{type:'application/zip'}));
        a.href=usedURL;
      }
      $('download-anchor').textContent = 'Fit on ' + fit.selectedOptions[0].textContent + ' · Viewer PDB · ZIP';
      if (model === 'af3') $('download-notice').append(...Array.from($('output-terms').childNodes, n => n.cloneNode(true)));
    }
    $('download-dialog').showModal();
  };
  $('download-fit').onclick = () => {
    if (!poses?.pred || view !== 'both') return;
    const name = [info[active].sample_id, model, fileKey(listing[number-1]), 'fit', fit.value, poses.order].join('_');
    const ref = refs[citeKeys.get(model).key];
    const lines = [
      'REMARK 900 MGBench ' + active + ' ' + model + ' ' + poses.sample.replace(' · ', ' '),
      'REMARK 900 A B C EXPERIMENT, D E F PREDICTION. C AND F ARE GLUE.',
      'REMARK 900 CA FIT ON ' + fit.value + ', EXPERIMENT AB MATCHES PREDICTION ' + poses.order,
      'REMARK 900 VIEWER COPY ONLY. HEAVY ATOMS, RELABELED GLUE, NO BOND ORDERS.'
    ];
    if (model === 'af3') lines.push('REMARK 900 ALPHAFOLD 3 OUTPUT TERMS OF USE APPLY. SEE ENCLOSED NOTICES.');
    let serial = 0;
    for (const [kind, ids] of [['exp', 'ABC'], ['pred', 'DEF']]) {
      for (const line of poses[kind].pdb.split('\n')) {
        if (line.length < 54) continue;
        lines.push(line.slice(0,6) + String(++serial).padStart(5) + line.slice(11,21) +
          ids['ABC'.indexOf(line[21])] + line.slice(22));
      }
    }
    lines.push('END', '');
    const files = model === 'af3' ? JSON.parse($('af3-notices').textContent) : {};
    files[name + '.pdb'] = lines.join('\n');
    files['README.txt'] = [
      name, poses.sample, $('fit-description').textContent, citationText(ref),
      'Experiment A/B/C, fitted prediction D/E/F. Glue C/F.',
      'The viewer omits hydrogens, renames chains and glue atoms, normalizes occupancies',
      'and B factors and rigidly transforms the prediction. Connectivity is omitted.',
      'Use the separate reference and candidate downloads for original files.'
    ].join('\n');
    const zip = fflate.zipSync(Object.fromEntries(Object.entries(files).map(([file, text]) =>
      [file, fflate.strToU8(text)])));
    downloadBlob(new Blob([zip], {type:'application/zip'}), name + '.zip');
  };

  function fileKey(r) {return r.rank?'rank_'+r.rank:'seed_'+r.seed+'_frame_'+r.sample;}
  function tabulate(){
    return [['pdb','method','rank','seed','sample_or_orientation','DockQ','lDDT-PLI','ligand_RMSD_A','PB_valid','joint','joint_PB','physicality'],
      ...listing.map(r=>[active,model,r.rank,r.seed,r.sample,r.dockq,r.lddt,r.rmsd,r.pb,r.rmsd==null?null:passes(r,'joint'),r.rmsd==null?null:passes(r,'jointPb'),r.physicality])];
  }
  $('scores-csv').onclick=()=>saveCSV(tabulate(),active+'_'+model+'_candidates');
  $('show-list').onclick=()=>{
    $('list-heading').textContent=active+' · '+names.get(model).name;
    $('candidate-key').textContent=model==='bioemu2'?'No.':'Rank';
    $('sample-label').textContent=model==='bioemu2'?'Frame':model==='deepternary'?'Orientation':'Sample';
    $('pose-rows').replaceChildren(...listing.map((r,i)=>{
      const tr=node('tr');
      if(number===i+1)tr.className='selected';
      const open=()=>{$('candidate-dialog').close(); if(number!==i+1) choose(i+1);};
      tr.onclick=open;
      const td=node('td'), button=node('button',String(i+1),'cite');
      button.title=(referenceOnly?'Show scores for ':'View ')+candidateLabel(model,i+1,r);td.append(button);tr.append(td);
      for(const v of [r.seed,r.sample,r.dockq.toFixed(3),r.lddt.toFixed(3),r.rmsd?.toFixed(2)??'—',r.pb?'Yes':'No',r.rmsd==null?'—':passes(r,'jointPb')?'Pass':'Miss']){
        tr.append(node('td',v,v==='Pass'?'pass-text':''));
      }
      return tr;
    }));
    $('candidate-dialog').showModal();
    $('pose-rows').querySelector('.selected').scrollIntoView({block:'nearest'});
  };
  $('download-all').onclick=async()=>{
    const button=$('download-all'), status=button.querySelector('span');
    const group=active+'/'+model, prefix=info[active].sample_id+'_'+model;
    const records=listing, files={'scores.csv':fflate.strToU8(asCSV(tabulate()))};
    button.disabled=true;
    try {
      status.textContent='Downloading…';
      const archives=remote?await remoteParts(group,'zip','all',records.map(r=>r.asset.zip)):null;
      for(let i=0;i<records.length;i++){
        status.textContent='Packing '+(i+1)+' / '+records.length;
        const archive=archives?archives[i]:toBytes((await load(group+'/'+(i+1))).zip);
        const unpacked=compactR2 ? unpackMGBenchPart(archive) : fflate.unzipSync(archive);
        for(const [name,bytes] of Object.entries(unpacked)){
          files[fileKey(records[i])+'/'+name]=bytes;
        }
      }
      downloadBlob(zipBlob(files),prefix+'_25.zip');status.textContent='Coordinates and scores · ZIP';
    } catch(error){status.textContent='Incomplete download · retry';console.error(error);}
    finally{button.disabled=false;}
  };
  picker.onchange=()=>choose(+picker.value);
  $('next-pose').onclick=()=>choose(number+1);
  $('previous-pose').onclick=()=>choose(number-1);
  $('distances').onclick=()=>{useFP=false;contacts();};
  $('prolif').onclick=()=>{useFP=true;contacts();};
  method.onchange = () => { location.hash = link(active, method.value, view === 'exp' ? 'both' : view); };
  for (const b of modes) b.onclick = () => {
    if (b.dataset.view !== view) location.hash = link(active, model, b.dataset.view) +
      (model ? '/' + fit.value + '/' + poses.order + '/' + number : '');
  };
  fit.onchange = () => {
    location.hash = link(active, model, view) + '/' + fit.value + '/' + poses.order + '/' + number;
  };
  $('swap').onclick = () => {
    location.hash = link(active, model, view) + '/' + fit.value + '/' + alternateOrder + '/' + number;
  };
  $('contact-cutoff').onchange = () => {
    if (poses) { contacts(); trace.focus([]); enqueue(v => v.focus([], null)); }
  };
  $('reset-view').onclick = () => { clearSelection(); trace.focus([]); enqueue(v => v.focus([], null)); };
  $('focus-glue').onclick = () => {
    if (!poses) return;
    clearSelection();
    const target = view === 'pred' ? poses.pred : poses.exp;
    focus([], target.ligand.map(a => a.pos), 10);
  };
  window.addEventListener('hashchange', route);
  route();
})();
