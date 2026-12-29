// A rotatable C-alpha trace independent of Mol* and of WebGL. All projections
// use the same fitted coordinates as the main viewer. The glue is shown as atoms.
window.createMGTrace = function (canvas, palette) {
  const ctx = canvas.getContext('2d');
  let origin, radius, yaw, pitch, zoom, elements = [], base, drag;
  const distance = (p, q) => Math.hypot(...p.map((x, i) => x - q[i]));

  function paint() {
    if (!origin || !canvas.clientWidth || !ctx) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.scale(dpr, dpr);
    const scale = Math.min(w, h) * .46 * zoom / radius;
    const a = Math.cos(yaw), b = Math.sin(yaw), c = Math.cos(pitch), d = Math.sin(pitch);
    function project(p) {
      const x = p[0]-origin[0], y = p[1]-origin[1], z = p[2]-origin[2];
      const depth = z*a - x*b;
      return [w/2 + scale*(x*a + z*b), h/2 - scale*(y*c - depth*d), y*d + depth*c];
    }
    const draw = elements.map(({p, q, color, width}) => {
      const start = project(p), end = q && project(q);
      return {start, end, color, width, z: end ? (start[2] + end[2])/2 : start[2]};
    });
    ctx.lineCap = 'round';
    for (const {start, end, color, width, z} of draw.sort((a,b) => a.z - b.z)) {
      ctx.globalAlpha = Math.max(.18, Math.min(1, .81 + .45*z/radius));
      ctx.beginPath();
      if (end) {
        ctx.moveTo(start[0], start[1]);
        ctx.lineTo(end[0], end[1]);
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.min(7, Math.max(1.65, scale * width));
        ctx.stroke();
      } else {
        ctx.arc(start[0], start[1], Math.max(1.9, scale * width), 0, 2*Math.PI);
        ctx.fillStyle = color;
        ctx.fill();
      }
    }
  }

  function focus(items, center, r) {
    elements = base.elements.slice();
    if (!center) { yaw = pitch = 0; }
    for (const {kind, chain, id} of items) {
      const residue = base.poses[kind].residues.get(chain+id);
      for (const atom of residue.atoms) {
        elements.push({p:atom.pos, color:palette[kind][chain==='A'?0:1], width:.5});
      }
    }
    origin = center || base.center;
    radius = r || base.radius;
    zoom = 1;
    paint();
  }
  function load(poses, visible) {
    const points = [], elements = [];
    for (const kind of visible) {
      const colors = palette[kind];
      const last = {};
      for (const {chain, ca} of poses[kind].residues.values()) {
        if (!ca) continue;
        points.push(ca);
        const prev = last[chain], color = colors[chain==='A'?0:1];
        if (prev && distance(prev, ca) < 4.6) elements.push({p:prev, q:ca, color, width:.95});
        else elements.push({p:ca, color, width:.42});
        last[chain] = ca;
      }
      for (const {pos} of poses[kind].ligand) {
        elements.push({p:pos, color:colors[2], width:.8});
        points.push(pos);
      }
    }
    const center = [0,1,2].map(i => {
      const values = points.map(p => p[i]);
      return (Math.min(...values) + Math.max(...values))/2;
    });
    base = {poses, elements, center, radius:Math.max(5, ...points.map(p => distance(p, center)))};
    focus([]);
  }
  canvas.onpointerdown = e => {
    drag = e;
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = e => {
    if (drag?.pointerId !== e.pointerId) return;
    yaw += (e.clientX - drag.clientX) * .012;
    pitch += (e.clientY - drag.clientY) * .012;
    drag = e;
    paint();
  };
  canvas.onlostpointercapture = () => { drag = null; };
  canvas.onwheel = e => {
    e.preventDefault();
    zoom = Math.max(.25, Math.min(12, zoom * Math.exp(-e.deltaY * .0015)));
    paint();
  };
  new ResizeObserver(paint).observe(canvas);
  return {load, focus, paint};
};
