const $ = id => document.getElementById(id);
const facets = [
  ['edition', 'edition', { v1: 'v1', v2: 'v2 additions' }],
  ['homology', 'homology', { H: 'High', L: 'Low' }],
  ['domain-type', 'domain_type', { 'domain-domain': 'Domain–domain', 'domain-motif': 'Domain–motif' }],
  ['mechanism', 'class', null],
  ['glue-kind', 'glue_kind', null],
];
const columns = [
  ['dockq', 'Mean DockQ', 'mean'],
  ['dockq23', 'DockQ > 0.23', 'rate'],
  ['dockq49', 'DockQ > 0.49', 'rate'],
  ['dockq80', 'DockQ > 0.80', 'rate'],
  ['lddt', 'Mean lDDT-PLI', 'mean'],
  ['rmsd', 'Mean ligand RMSD (Å)', 'distance'],
  ['ligand', 'Ligand pass', 'rate', 'lDDT-PLI > 0.80 and ligand RMSD < 2 Å'],
  ['joint', 'Joint pass', 'rate', 'DockQ > 0.23, lDDT-PLI > 0.80 and ligand RMSD < 2 Å'],
  ['pb', 'PB-valid', 'rate', 'PoseBusters chemistry and physical checks'],
  ['jointPb', 'Joint pass + PB-valid', 'rate', 'All four conditions on the same prediction'],
];
const chartMetrics = [
  ['dockq23', 'DockQ > 0.23'], ['ligand', 'Ligand pass'], ['jointPb', 'Joint + PB-valid'],
];
let data;
let sortedBy = 'jointPb';
let descending = true;
let visible = [];
let loadFailed = false;

function aggregate(scores) {
  const totals = Object.fromEntries(Object.keys(scores[0]).map(key => [key, 0]));
  for (const score of scores) {
    for (const [key, value] of Object.entries(score)) totals[key] += Number(value);
  }
  return Object.fromEntries(Object.entries(totals).map(([key, value]) => [key, value / scores.length]));
}

function selectCases(snapshot, filters) {
  return snapshot.cases.filter(row =>
    (!filters.releaseFrom || (row.release_date && row.release_date >= filters.releaseFrom)) &&
    (!filters.releaseTo || (row.release_date && row.release_date <= filters.releaseTo)) &&
    facets.every(([, field]) => !filters[field] || row[field] === filters[field])
  );
}

function selectResults(snapshot, filters, onScore) {
  const cases = new Map(selectCases(snapshot, filters).map(row => [row.sample_id, row.release_date]));
  const models = snapshot.methods.filter(model =>
    (!filters.cutoff || (model.cutoff && model.cutoff <= filters.cutoff)) &&
    (!filters.homology || (model.cutoff && model.cutoff <= '2021-09-30')) &&
    model.name.toLowerCase().includes(filters.search.trim().toLowerCase())
  );
  const scores = new Map(models.map(model => [model.id, { cutoff: model.cutoff, scored: [], overlap: 0 }]));
  const covered = new Set();
  for (const [method, id, values] of snapshot.scores[filters.mode]) {
    const entry = scores.get(method);
    if (!entry || !cases.has(id)) continue;
    const release = cases.get(id);
    if (filters.postCutoff && (!entry.cutoff || !release || release <= entry.cutoff)) continue;
    if (entry.cutoff && release && release <= entry.cutoff) entry.overlap++;
    entry.scored.push(values);
    onScore?.(method, id, values);
    covered.add(id);
  }
  const rows = [];
  for (const model of models) {
    const { scored, overlap } = scores.get(model.id);
    if (scored.length) rows.push({ ...model, n: scored.length, overlap, metrics: aggregate(scored) });
  }
  return { rows, covered: covered.size };
}

function modeColumns(mode) {
  return mode === 'top1' ? columns : columns.filter(([key, , kind]) => kind === 'rate' && key !== 'pb');
}

function display(value, kind) {
  if (kind === 'rate') return `${(100 * value).toFixed(2)}%`;
  return value.toFixed(kind === 'distance' ? 2 : 4);
}

function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (className) el.className = className;
  return el;
}

const refs = JSON.parse($('ref-data').textContent);
const citeKeys = new Map();
Object.keys(refs).forEach((key, i) => {
  for (const id of Object.keys(refs[key].methods)) citeKeys.set(id, {key, number:i + 1});
});
function downloadBlob(blob, filename) {
  const a = node('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
function citationText(ref) {
  return ref.author + ' (' + ref.year + '). ' + ref.title + '. ' + ref.venue.replace(/\.$/, '') + '. ' + ref.url;
}
function showReferences(id) {
  const current = citeKeys.get(id)?.key;
  const names = new Map(data?.methods.map(m => [m.id, m.name]) || []);
  function link(label, url) {
    const a = node('a', label);
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    return a;
  }
  const entries = Object.entries(refs).map(([key, ref], i) => {
    const item = node('article'), head = node('div', null, 'ref-head');
    if (key === current) item.classList.add('current');
    head.append(node('span', '[' + (i + 1) + ']'));
    if (key === 'MGBench') head.append(node('strong', 'MGBench v1'));
    for (const [m, url] of Object.entries(ref.methods)) head.append(link(names.get(m) || m, url));
    if (ref.related) head.append(link('Project paper ↗', refs[ref.related].url));
    const detail = node('div', ref.author + ' · ' + ref.venue + ' · ' + ref.year, 'ref-detail');
    item.append(head, link(ref.title + ' ↗', ref.url), detail);
    return item;
  });
  $('ref-list').replaceChildren(...entries);
  $('citations').showModal();
  const selected = $('ref-list').querySelector('.current');
  $('ref-list').scrollTop = selected ? selected.offsetTop : 0;
}
$('theme').onclick = () => {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('theme', root.dataset.theme); } catch {}
};
$('references').onclick = () => showReferences();
$('save-refs').onclick = () => {
  const text = Object.values(refs).map((ref, i) =>
    '[' + (i+1) + '] ' + citationText(ref) + '\n' +
    Object.entries(ref.methods).map(([m, url]) => (data?.methods.find(x => x.id === m)?.name || m) + ' · ' + url).join('\n')
  ).join('\n\n');
  downloadBlob(new Blob([text], {type:'text/plain;charset=utf-8'}), 'MGBench-references.txt');
};
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('.close').onclick = () => dialog.close();
  dialog.addEventListener('click', e => {
    if (e.target === dialog) dialog.close();
  });
}

function methodLabel(row, className) {
  const href = window.mgMethodLink?.(row.id);
  const label = node(href ? 'a' : 'span', row.name, className);
  if (href) {
    label.href = href;
    label.title = 'Inspect ' + row.name + ' candidates';
  }
  return label;
}

function renderCharts(rows) {
  const chart = $('comparison');
  chart.hidden = !rows.length;
  chart.replaceChildren();
  if (!rows.length) return;

  chart.append(node('div'));
  for (const [, label] of chartMetrics) {
    const heading = node('div', label, 'plot-heading');
    const scale = node('div', undefined, 'plot-scale');
    scale.setAttribute('aria-hidden', 'true');
    scale.append(node('span', '0'), node('span', '100%'));
    heading.append(scale);
    chart.append(heading);
  }
  for (const row of rows) {
    chart.append(methodLabel(row, 'plot-name'));
    for (const [key, label] of chartMetrics) {
      const value = row.metrics[key];
      const track = node('div', undefined, key === 'jointPb' ? 'plot-track plot-joint' : 'plot-track');
      const tip = `${row.name} · ${label}: ${display(value, 'rate')} (n=${row.n})`;
      track.title = tip;
      track.setAttribute('role', 'img');
      track.setAttribute('aria-label', tip);
      const bar = node('span', undefined, 'plot-bar');
      bar.style.width = `${value * 100}%`;
      track.append(bar);
      chart.append(track);
    }
  }
}

function render() {
  const filters = Object.fromEntries(new FormData($('filters')));
  window.mgBoardFilters?.(filters);
  window.mgPanels?.(filters);
  const { rows, covered } = selectResults(data, filters);
  const displayed = modeColumns(filters.mode);
  if (!displayed.some(([key]) => key === sortedBy)) {
    sortedBy = 'jointPb';
    descending = true;
  }
  rows.sort((a, b) => {
    const x = a.metrics[sortedBy], y = b.metrics[sortedBy];
    return (descending ? y - x : x - y) || a.name.localeCompare(b.name);
  });
  rows.forEach((row, i) => {
    row.rank = i && row.metrics[sortedBy] === rows[i - 1].metrics[sortedBy] ? rows[i - 1].rank : i + 1;
  });
  visible = rows;
  const inverted = filters.releaseFrom && filters.releaseTo && filters.releaseFrom > filters.releaseTo;
  const count = (n, singular, plural) => `${n} ${n === 1 ? singular : plural}`;
  const flagged = rows.filter(row => row.overlap).length;
  const warning = flagged ? ` · ${count(flagged, 'method', 'methods')} with possible training overlap` : '';
  const summary = `${count(covered, 'complex', 'complexes')} · ${count(rows.length, 'method', 'methods')}${warning}`;
  $('status').textContent = inverted ? 'Start date is after end date' : loadFailed ? `${summary} · Refresh failed` : summary;
  $('download').disabled = !rows.length;
  renderCharts(rows);

  const head = $('table-head'), body = $('table-body');
  const leading = ['Rank', 'Method', 'n', 'PDB cutoff'].map(label => node('th', label));
  for (const th of leading) th.scope = 'col';
  leading[2].title = 'Scored complexes for this method';
  leading[3].title = 'An overlap warning means some scored complexes were released on or before this date';
  head.replaceChildren(...leading);
  for (const [key, label, kind, description] of displayed) {
    const active = key === sortedBy;
    const th = node('th', undefined, active ? 'active' : '');
    th.scope = 'col';
    if (active) th.setAttribute('aria-sort', descending ? 'descending' : 'ascending');
    const button = node('button', label + (active ? (descending ? ' ↓' : ' ↑') : ''), 'sort');
    if (description) button.title = description;
    button.addEventListener('click', () => {
      descending = active ? !descending : kind !== 'distance';
      sortedBy = key;
      render();
      head.querySelector('[aria-sort] button')?.focus();
    });
    th.append(button);
    head.append(th);
  }

  body.replaceChildren();
  for (const row of rows) {
    const tr = node('tr');
    const method = node('th', undefined, 'method');
    const cite = node('button', '[' + citeKeys.get(row.id).number + ']', 'cite');
    cite.title = 'Cite ' + row.name;
    cite.setAttribute('aria-label', cite.title);
    cite.onclick = () => showReferences(row.id);
    method.append(methodLabel(row), cite);
    method.scope = 'row';
    const cutoff = node('td', row.cutoff || '—');
    if (!row.cutoff) cutoff.title = 'Training cutoff unavailable';
    if (row.overlap) {
      const warning = node('span', `! ${row.overlap}`, 'overlap');
      warning.title = `${row.overlap}/${row.n} scored complexes released on or before the cutoff`;
      warning.setAttribute('role', 'img');
      warning.setAttribute('aria-label', warning.title);
      cutoff.append(' ', warning);
    }
    tr.append(node('td', row.rank), method, node('td', row.n), cutoff);
    for (const [key, , kind] of displayed) {
      tr.append(node('td', display(row.metrics[key], kind), key === sortedBy ? 'active' : ''));
    }
    body.append(tr);
  }
  if (!rows.length) {
    const tr = node('tr'), td = node('td', 'No matching results', 'empty');
    td.colSpan = leading.length + displayed.length;
    tr.append(td);
    body.append(tr);
  }
}

function update(next) {
  data = next;
  for (const [id, field, labels] of facets) {
    const select = $(id);
    const previous = select.value;
    const values = [...new Set(data.cases.map(row => row[field]).filter(Boolean))].sort();
    select.replaceChildren(new Option('All', ''), ...values.map(value => new Option(labels?.[value] || value, value)));
    if (values.includes(previous)) select.value = previous;
  }
  render();
}

const form = $('filters');
form.addEventListener('submit', event => event.preventDefault());
form.addEventListener('input', () => { if (data) render(); });
form.addEventListener('reset', () => { if (data) setTimeout(render, 0); });
$('download').addEventListener('click', () => {
  const { mode, postCutoff } = Object.fromEntries(new FormData(form));
  const displayed = modeColumns(mode);
  const header = ['Rank', 'Method', 'Scored n', 'PDB training cutoff', 'On or before cutoff n',
    ...displayed.map(([, label]) => label)];
  const rows = visible.map(row => [row.rank, row.name, row.n, row.cutoff ?? '', row.cutoff ? row.overlap : '',
    ...displayed.map(([key, , kind]) => display(row.metrics[key], kind))]);
  const quote = value => `"${String(value).replaceAll('"', '""')}"`;
  const blob = new Blob([[header, ...rows].map(row => row.map(quote).join(',')).join('\n') + '\n'], { type: 'text/csv' });
  downloadBlob(blob, `mgbench-${mode === 'top1' ? 'top1' : 'best-of-25'}${postCutoff ? '-post-cutoff' : ''}.csv`);
});

async function refresh() {
  try {
    const response = await fetch('/api/results', { cache: 'no-store' });
    if (!response.ok) throw new Error('Unavailable results');
    const next = await response.json();
    const recovered = loadFailed;
    loadFailed = false;
    if (data?.revision !== next.revision) update(next);
    else if (recovered) render();
  } catch {
    loadFailed = true;
    if (data) render();
    else $('status').textContent = 'Results unavailable';
  }
}

const snapshot = $('snapshot');
if (snapshot) update(JSON.parse(snapshot.textContent));
else { refresh(); setInterval(refresh, 30000); }
