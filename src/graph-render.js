import {formatValue} from './engine.js';

/** A derived view: fact IDs survive; source assertions are never modified. */
export function createGraph(snapshot, facts, {includeLiterals = false, filtered = false, view = 'network', referenceProperties = null} = {}) {
  const referenceLinks = view === 'facts-references';
  const factView = view === 'facts' || referenceLinks;
  const used = new Set();
  const edges = [];
  const literals = [];
  for (const fact of facts) {
    const connected = fact.targetId && (!referenceProperties || referenceProperties.has(fact.property));
    used.add(fact.subjectId);
    // Reserve the same subject groups in both fact views, regardless of overlays.
    if (fact.targetId && (factView || connected)) used.add(fact.targetId);
    if (!factView && !connected && !includeLiterals) continue;
    const localValue = factView || !connected;
    const target = localValue ? JSON.stringify([factView ? 'value' : 'literal', fact.id]) : fact.targetId;
    if (localValue) literals.push({id: target, label: formatValue(fact.value),
      kind: 'literal', factId: fact.id, ...(factView ? {groupId: fact.subjectId} : {})});
    edges.push({id: fact.id, factId: fact.id, source: fact.subjectId, target, label: fact.property});
    if (referenceLinks && connected) edges.push({id: JSON.stringify(['reference', fact.id]),
      factId: fact.id, source: target, target: fact.targetId, label: '', kind: 'reference'});
  }
  const nodes = snapshot.subjects.filter(subject => !filtered || used.has(subject.id))
    .map(subject => ({id: subject.id, label: subject.phrase, kind: 'subject', ...(factView ? {groupId: subject.id} : {})}));
  return {nodes: [...nodes, ...literals], edges, ...(factView ? {projection: 'facts'} : {})};
}

// Connection geometry, picking, and label placement.

// Path commands and sampled points share the same geometry.
function distinct(points) {
  return points.filter((point, index) => !index || Math.hypot(point.x - points[index - 1].x, point.y - points[index - 1].y) > 1e-6);
}
function trimStart(points, distance) {
  while (points.length > 1) {
    const a = points[0], b = points[1];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length > distance) {
      return [{x: a.x + (b.x - a.x) * distance / length, y: a.y + (b.y - a.y) * distance / length}, ...points.slice(1)];
    }
    distance -= length; points = points.slice(1);
  }
  return points;
}
export function makePath(input, style = 'curved') {
  const route = distinct(input);
  if (!route.length) return {commands: [], points: []};
  const commands = [['M', route[0].x, route[0].y]];
  const points = [route[0]];
  const line = point => { commands.push(['L', point.x, point.y]); points.push(point); };
  if (style !== 'curved') route.slice(1).forEach(line);
  else {
    for (let index = 1; index < route.length - 1; index++) {
      const a = route[index - 1], corner = route[index], b = route[index + 1];
      const before = Math.hypot(corner.x - a.x, corner.y - a.y);
      const after = Math.hypot(b.x - corner.x, b.y - corner.y);
      const radius = Math.min(40, before * .35, after * .35);
      const start = {x: corner.x + (a.x - corner.x) * radius / before, y: corner.y + (a.y - corner.y) * radius / before};
      const end = {x: corner.x + (b.x - corner.x) * radius / after, y: corner.y + (b.y - corner.y) * radius / after};
      line(start);
      commands.push(['Q', corner.x, corner.y, end.x, end.y]);
      for (let step = 1; step <= 12; step++) {
        const t = step / 12, u = 1 - t;
        points.push({x: u * u * start.x + 2 * u * t * corner.x + t * t * end.x, y: u * u * start.y + 2 * u * t * corner.y + t * t * end.y});
      }
    }
    if (route.length > 1) line(route.at(-1));
  }
  return {commands, points};
}

export function buildEdgePaths(graph, geometry, style) {
  const groups = new Map();
  const nodeKinds = new Map(graph.nodes.map(node => [node.id, node.kind]));
  for (const edge of graph.edges) {
    const key = JSON.stringify([edge.source, edge.target].sort());
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(edge);
  }
  const paths = new Map();
  for (const group of groups.values()) group.forEach((edge, index) => {
    const start = geometry.positions.get(edge.source), end = geometry.positions.get(edge.target);
    let route = geometry.routes.get(edge.id);
    if (edge.kind === 'reference' && edge.source !== edge.target) {
      const dx = end.x - start.x, dy = end.y - start.y, length = Math.hypot(dx, dy) || 1;
      const orientation = edge.source < edge.target ? 1 : -1;
      const offset = (index - (group.length - 1) / 2) * Math.min(4, 12 / Math.max(1, group.length - 1)) * orientation;
      const sourceRadius = nodeKinds.get(edge.source) === 'literal' ? 6 : 10;
      const targetRadius = nodeKinds.get(edge.target) === 'literal' ? 6 : 10;
      const point = (node, distance) => ({x: node.x + (dx * distance - dy * offset) / length,
        y: node.y + (dy * distance + dx * offset) / length});
      paths.set(edge.id, makePath([point(start, Math.sqrt(sourceRadius ** 2 - offset ** 2)),
        point(end, -Math.sqrt(targetRadius ** 2 - offset ** 2))], 'straight'));
      return;
    }
    if (style === 'straight' && edge.source !== edge.target) {
      const dx = end.x - start.x, dy = end.y - start.y, length = Math.hypot(dx, dy) || 1;
      const orientation = edge.source < edge.target ? 1 : -1;
      const offset = (index - (group.length - 1) / 2) * 24 * orientation;
      route = offset ? [start, {x: (start.x + end.x) / 2 - dy / length * offset, y: (start.y + end.y) / 2 + dx / length * offset}, end] : [start, end];
    }
    route = distinct([start, ...route, end]);
    if (route.length > 1) {
      route = trimStart(route, nodeKinds.get(edge.source) === 'literal' ? 6 : 10);
      route = trimStart([...route].reverse(), nodeKinds.get(edge.target) === 'literal' ? 6 : 10).reverse();
    }
    paths.set(edge.id, makePath(route, style));
  });
  return paths;
}

export function svgPathData(commands) {
  return commands.map(command => command.join(' ')).join(' ');
}

export function midpoint(points) {
  const lengths = points.slice(1).map((point, index) => Math.hypot(point.x - points[index].x, point.y - points[index].y));
  let remaining = lengths.reduce((sum, length) => sum + length, 0) / 2;
  for (let index = 0; index < lengths.length; index++) {
    if (remaining <= lengths[index] && lengths[index]) {
      const a = points[index], b = points[index + 1], t = remaining / lengths[index];
      return {x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t};
    }
    remaining -= lengths[index];
  }
  return points[0];
}

export function distanceToRoute(point, route) {
  let distance = Infinity;
  for (let index = 1; index < route.length; index++) {
    const a = route[index - 1], b = route[index];
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    distance = Math.min(distance, Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy));
  }
  return distance;
}


const overlaps = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

/** Try positions along each displayed path, reserving space around nodes and labels. */
export function placeEdgeLabels(items, obstacles, fontSize) {
  const occupied = [...obstacles];
  const labels = [];
  for (const item of items) {
    const height = item.height ?? fontSize;
    const center = midpoint(item.points);
    if (!center) continue;
    const segments = item.points.slice(1).map((b, index) => {
      const a = item.points[index];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const point = {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2};
      return {a, b, length, point, priority: Math.hypot(point.x - center.x, point.y - center.y)};
    }).filter(segment => segment.length > 1).sort((a, b) => a.priority - b.priority || b.length - a.length);
    let found;
    for (const segment of segments) {
      const nx = -(segment.b.y - segment.a.y) / segment.length;
      const ny = (segment.b.x - segment.a.x) / segment.length;
      for (const offset of [0, fontSize, -fontSize, fontSize * 2.2, -fontSize * 2.2, fontSize * 4, -fontSize * 4]) {
        const x = segment.point.x + nx * offset;
        const y = segment.point.y + ny * offset;
        const box = {x: x - item.width / 2 - 3, y: y - height / 2 - 3, width: item.width + 6, height: height + 6};
        if (!occupied.some(obstacle => overlaps(box, obstacle))) { found = {...item, x, y, box}; break; }
      }
      if (found) break;
    }
    if (found) { occupied.push(found.box); labels.push(found); }
  }
  return labels;
}

// SVG drawing and pointer interaction.
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

function svgElement(tag, attributes = {}) {
  const element = document.createElementNS(SVG_NAMESPACE, tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value != null) element.setAttribute(name, value);
  }
  return element;
}

// Standalone SVG interactions use links and CSS, without an embedded script.
function addSvgInteractions(svg, graph, selection, zoom, scripted = false) {
  const definitions = svgElement('defs');
  const style = svgElement('style');
  const selected = Array.isArray(selection) ? selection : selection ? [selection] : [];
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const facts = new Map();
  for (const edge of graph.edges) {
    if (!facts.has(edge.factId)) facts.set(edge.factId, []);
    facts.get(edge.factId).push(edge);
  }
  const choices = [
    ...graph.nodes.filter(node => !node.factId).map(node => ({subjectId: node.id})),
    ...[...facts.keys()].map(factId => ({factId})),
  ];
  const elements = [...svg.querySelectorAll('[data-layer]')].flatMap(layer => [...layer.children]);
  const rules = ['a { cursor: pointer; text-decoration: none; }'];
  const initial = [];
  for (const [index, choice] of choices.entries()) {
    const id = 'tn-selection-' + index;
    definitions.append(svgElement('g', {id}));
    const edges = choice.factId ? facts.get(choice.factId)
      : graph.edges.filter(edge => edge.source === choice.subjectId || edge.target === choice.subjectId);
    const factIds = new Set(edges.map(edge => edge.factId));
    const nodeIds = new Set(choice.factId ? edges.flatMap(edge => [edge.source, edge.target]) : [choice.subjectId]);
    const prefixes = [scripted ? `svg[data-selections~="${id}"]` : `svg:has(#${id}:target)`];
    if (selected.some(item => choice.factId ? item.factId === choice.factId : item.subjectId === choice.subjectId)) {
      initial.push(id);
      if (!scripted) prefixes.push('svg:not(:has(:target))');
    }
    const targets = suffixes => prefixes.flatMap(prefix => suffixes.map(suffix => `${prefix} .tn-${index}${suffix}`)).join(',');
    rules.push(`${targets([':is(circle, rect)'])} { stroke: #bd581d; stroke-width: 3; }`,
      `${targets([' > path'])} { stroke: #bd581d; stroke-width: ${2.4 / Math.max(.5, zoom)}; }`,
      `${targets([' > polygon'])} { fill: #bd581d; }`,
      `${targets([' > text', ':is(text)'])} { fill: #9e4214; }`);
    for (const element of elements) {
      const nodeId = element.getAttribute('data-node-id');
      const factId = element.getAttribute('data-fact-id');
      if (nodeId ? nodeIds.has(nodeId) : factIds.has(factId)) element.classList.add('tn-' + index);
    }
  }
  for (const element of elements) {
    const node = nodes.get(element.getAttribute('data-node-id'));
    const choice = node ? node.factId ? {factId: node.factId} : {subjectId: node.id}
      : {factId: element.getAttribute('data-fact-id')};
    const index = choices.findIndex(item => choice.factId ? item.factId === choice.factId : item.subjectId === choice.subjectId);
    const link = svgElement('a', {href: '#tn-selection-' + index});
    const title = svgElement('title');
    const edge = facts.get(choice.factId)?.[0];
    title.textContent = node?.label ?? `${nodes.get(edge.source).label} - ${edge.label} = ${nodes.get(edge.target).label}`;
    element.before(link);
    link.append(title, element);
    if (element.matches('circle, rect')) {
      element.setAttribute('stroke', '#fff');
      element.setAttribute('stroke-width', 1.5);
    } else if (element.matches('text')) element.setAttribute('fill', '#233b49');
    else {
      const path = element.querySelector('path');
      if (path) {
        const hitArea = svgElement('path', {d: path.getAttribute('d'), fill: 'none', stroke: 'transparent',
          'stroke-width': 8, 'vector-effect': 'non-scaling-stroke', 'pointer-events': 'stroke'});
        link.insertBefore(hitArea, element);
        const color = graph.edges.find(edge => edge.id === element.getAttribute('data-edge-id')).kind === 'reference' ? '#50869d' : '#91a3af';
        path.setAttribute('stroke', color);
        path.setAttribute('stroke-width', 1 / Math.max(.5, zoom));
        element.querySelector('polygon').setAttribute('fill', color);
      } else element.querySelector('text').setAttribute('fill', '#506171');
    }
  }
  definitions.append(svgElement('g', {id: 'tn-clear'}));
  const clear = svgElement('a', {href: '#tn-clear', 'aria-label': 'Clear selection'});
  const background = svg.firstElementChild;
  background.before(clear);
  clear.append(background);
  style.textContent = rules.join('\n');
  svg.prepend(definitions, style);
  if (scripted) svg.setAttribute('data-selections', initial.join(' '));
}

function svgSelection() {
  const svg = document.documentElement;
  const selected = new Set((svg.getAttribute('data-selections') || '').split(' ').filter(Boolean));
  svg.addEventListener('click', event => {
    if (event.button !== 0) return;
    const link = event.target.closest('a[href^="#tn-"]');
    if (!link) return;
    event.preventDefault();
    const id = link.getAttribute('href').slice(1);
    if (id === 'tn-clear') selected.clear();
    else if (event.ctrlKey || event.metaKey) {
      if (selected.has(id)) selected.delete(id);
      else selected.add(id);
    } else {
      selected.clear();
      selected.add(id);
    }
    svg.setAttribute('data-selections', [...selected].join(' '));
  });
}

// This function is embedded in JS-interactive exports and has no app dependencies.
function svgPanZoom() {
  const svg = document.documentElement;
  const box = svg.viewBox.baseVal;
  const background = svg.querySelector('[data-export-background]');
  let pan = null, zoom = 1, suppressClick = false;
  svg.style.touchAction = 'none';
  svg.style.userSelect = 'none';
  svg.style.cursor = 'grab';
  const point = (event, matrix = svg.getScreenCTM().inverse()) => {
    const p = svg.createSVGPoint();
    p.x = event.clientX;
    p.y = event.clientY;
    return p.matrixTransform(matrix);
  };
  const update = () => {
    for (const key of ['x', 'y', 'width', 'height']) background.setAttribute(key, box[key]);
  };
  const cancelPan = () => {
    const id = pan?.id;
    pan = null;
    svg.removeAttribute('data-dragging');
    svg.style.cursor = 'grab';
    if (id !== undefined && svg.hasPointerCapture(id)) svg.releasePointerCapture(id);
  };
  svg.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.isPrimary === false || pan) return;
    suppressClick = false;
    const matrix = svg.getScreenCTM().inverse();
    pan = {id: event.pointerId, matrix, point: point(event, matrix), x: box.x, y: box.y,
      clientX: event.clientX, clientY: event.clientY, moved: false};
  });
  window.addEventListener('pointermove', event => {
    if (!pan || event.pointerId !== pan.id) return;
    if (!pan.moved && Math.hypot(event.clientX - pan.clientX, event.clientY - pan.clientY) <= 4) return;
    if (!pan.moved) {
      pan.moved = true;
      svg.setPointerCapture(event.pointerId);
      svg.setAttribute('data-dragging', '');
      svg.style.cursor = 'grabbing';
    }
    const p = point(event, pan.matrix);
    box.x = pan.x - (p.x - pan.point.x);
    box.y = pan.y - (p.y - pan.point.y);
    update();
    event.preventDefault();
  });
  window.addEventListener('pointerup', event => {
    if (!pan || event.pointerId !== pan.id) return;
    suppressClick = pan.moved;
    cancelPan();
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    svg.addEventListener(type, event => { if (pan?.id === event.pointerId) cancelPan(); });
  }
  window.addEventListener('blur', cancelPan);
  svg.addEventListener('click', event => {
    if (!suppressClick) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    suppressClick = false;
  }, true);
  svg.addEventListener('dragstart', event => event.preventDefault());
  svg.addEventListener('wheel', event => {
    event.preventDefault();
    cancelPan();
    const p = point(event);
    const next = Math.max(.05, Math.min(20, zoom * Math.exp(-event.deltaY * .001)));
    const factor = zoom / next;
    box.x = p.x + (box.x - p.x) * factor;
    box.y = p.y + (box.y - p.y) * factor;
    box.width *= factor;
    box.height *= factor;
    zoom = next;
    update();
  }, {passive: false});
}

function addSvgScripts(svg) {
  const style = svgElement('style');
  style.textContent = 'a[aria-label="Clear selection"] { cursor: grab; } svg[data-dragging] a { cursor: grabbing; }';
  const script = svgElement('script');
  script.textContent = '(' + svgSelection.toString() + ')();\n(' + svgPanZoom.toString() + ')();';
  svg.append(style, script);
}

export class NetworkRenderer {
  constructor(host, {onSelect} = {}) {
    this.host = host;
    this.onSelect = onSelect;
    this.graph = {nodes: [], edges: []};
    this.geometry = {positions: new Map(), routes: new Map()};
    this.selection = null;
    this.edgeStyle = 'curved';
    this.subjectLabelSize = 12;
    this.valueLabelSize = 12;
    this.propertyLabelSize = 12;
    this.scaleLabelsWithZoom = false;
    this.paths = new Map();
    this.labelHits = [];
    this.camera = {x: 0, y: 0, zoom: 1};
    this.width = 0;
    this.height = 0;
    this.needsFit = true;
    this.destroyed = false;
    this.pointer = null;
    this.pan = null;
    this.events = new AbortController();
    this.emptyState = host.querySelector('.empty-state');
    this.svg = svgElement('svg', {class: 'network-svg', width: '100%', height: '100%',
      role: 'img', 'aria-label': 'Truenumber network. Use the Table view for keyboard inspection of all facts.',
      'font-family': 'system-ui'});
    this.viewport = svgElement('g');
    this.edgeLayer = svgElement('g', {'data-layer': 'edges'});
    this.edgeLabelLayer = svgElement('g', {'data-layer': 'edge-labels'});
    this.nodeLayer = svgElement('g', {'data-layer': 'nodes'});
    this.nodeLabelLayer = svgElement('g', {'data-layer': 'node-labels'});
    this.viewport.append(this.edgeLayer, this.edgeLabelLayer, this.nodeLayer, this.nodeLabelLayer);
    this.measurement = svgElement('text', {visibility: 'hidden', 'pointer-events': 'none',
      'aria-hidden': 'true', 'dominant-baseline': 'central'});
    this.svg.append(this.measurement, this.viewport);
    host.append(this.svg);
    const {signal} = this.events;
    this.svg.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.isPrimary === false || this.pan) return;
      const point = this.pointerPoint(event);
      if (!this.inside(point)) return;
      this.pointer = {clientX: event.clientX, clientY: event.clientY};
      this.pan = {id: event.pointerId, x: point.x, y: point.y, camera: {...this.camera}, moved: false,
        background: !this.hit(this.world(point.x, point.y))};
      this.svg.setPointerCapture(event.pointerId);
      event.preventDefault();
      this.updateCursor();
    }, {signal});
    this.svg.addEventListener('pointermove', event => {
      if (event.isPrimary === false || (this.pan && this.pan.id !== event.pointerId)) return;
      this.pointer = {clientX: event.clientX, clientY: event.clientY};
      const point = this.pointerPoint(event);
      if (this.pan && point) {
        const dx = point.x - this.pan.x, dy = point.y - this.pan.y;
        if (Math.hypot(dx, dy) > 4) this.pan.moved = true;
        this.camera.x = this.pan.camera.x + dx;
        this.camera.y = this.pan.camera.y + dy;
        this.redraw();
      } else this.updateCursor();
    }, {signal});
    this.svg.addEventListener('pointerup', event => {
      if (!this.pan || this.pan.id !== event.pointerId) return;
      const moved = this.pan.moved;
      this.pointer = {clientX: event.clientX, clientY: event.clientY};
      const point = this.pointerPoint(event);
      this.cancelPan();
      if (!moved && this.inside(point)) this.onSelect?.(this.hit(this.world(point.x, point.y)), Boolean(event.ctrlKey || event.metaKey));
      this.updateCursor();
    }, {signal});
    for (const name of ['pointercancel', 'lostpointercapture']) {
      this.svg.addEventListener(name, event => {
        if (this.pan?.id === event.pointerId) this.cancelPan();
      }, {signal});
    }
    this.svg.addEventListener('pointerleave', () => {
      if (!this.pan) { this.pointer = null; this.updateCursor(); }
    }, {signal});
    this.svg.addEventListener('wheel', event => {
      const point = this.pointerPoint(event);
      if (!this.inside(point)) return;
      event.preventDefault();
      this.cancelPan();
      this.pointer = {clientX: event.clientX, clientY: event.clientY};
      const before = this.world(point.x, point.y);
      const zoom = Math.max(.01, Math.min(5, this.camera.zoom * Math.exp(-event.deltaY * .001)));
      this.camera = {zoom, x: point.x - this.width / 2 - before.x * zoom,
        y: point.y - this.height / 2 - before.y * zoom};
      this.redraw();
    }, {signal, passive: false});
    window.addEventListener('blur', () => { this.pointer = null; this.cancelPan(); }, {signal});
    document.fonts?.addEventListener('loadingdone', () => this.redraw(), {signal});
    document.fonts?.ready.then(() => this.redraw());
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
  }

  world(x, y) {
    return {x: (x - this.width / 2 - this.camera.x) / this.camera.zoom,
      y: (y - this.height / 2 - this.camera.y) / this.camera.zoom};
  }

  // Map client coordinates through the SVG viewport, including page offsets/scaling.
  pointerPoint(event) {
    const matrix = this.svg.getScreenCTM();
    if (!matrix) return null;
    const point = this.svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    return point.matrixTransform(matrix.inverse());
  }

  inside(point) {
    return point && !this.host.hidden && this.host.clientWidth > 0 && this.host.clientHeight > 0 &&
      point.x >= 0 && point.y >= 0 && point.x < this.width && point.y < this.height;
  }

  cancelPan() {
    const pan = this.pan;
    this.pan = null;
    if (pan && this.svg.hasPointerCapture(pan.id)) this.svg.releasePointerCapture(pan.id);
    this.updateCursor();
  }

  updateCursor() {
    if (this.destroyed) return;
    const point = this.pointer ? this.pointerPoint(this.pointer) : null;
    this.svg.style.cursor = this.pan && (this.pan.moved || this.pan.background) ? 'grabbing'
      : this.inside(point) && this.hit(this.world(point.x, point.y)) ? 'pointer' : 'default';
  }

  hit(point) {
    for (const node of [...this.graph.nodes].reverse()) {
      const position = this.geometry.positions.get(node.id);
      if (Math.hypot(point.x - position.x, point.y - position.y) <= Math.max(10, 9 / this.camera.zoom)) {
        return node.factId ? {factId: node.factId} : {subjectId: node.id};
      }
    }
    for (const {box, selection} of [...(this.labelHits ?? [])].reverse()) {
      if (point.x >= box.x && point.x <= box.x + box.width &&
        point.y >= box.y && point.y <= box.y + box.height) return selection;
    }
    let closest = null, distance = 10 / this.camera.zoom;
    for (const edge of this.graph.edges) {
      const next = distanceToRoute(point, this.paths.get(edge.id).points);
      if (next < distance) { closest = {factId: edge.factId}; distance = next; }
    }
    return closest;
  }

  setGraph(graph, geometry, {fit = true} = {}) {
    const shouldFit = fit || !this.graph.nodes.length;
    this.graph = graph;
    this.geometry = geometry;
    this.labelHits = [];
    this.paths = buildEdgePaths(graph, geometry, this.edgeStyle);
    this.emptyState.hidden = graph.nodes.length > 0;
    if (shouldFit) this.fit();
    else this.redraw();
  }

  setAppearance({edgeStyle = this.edgeStyle, subjectLabelSize = this.subjectLabelSize,
    valueLabelSize = this.valueLabelSize, propertyLabelSize = this.propertyLabelSize,
    scaleLabelsWithZoom = this.scaleLabelsWithZoom}) {
    this.edgeStyle = edgeStyle;
    this.subjectLabelSize = subjectLabelSize;
    this.valueLabelSize = valueLabelSize;
    this.propertyLabelSize = propertyLabelSize;
    this.scaleLabelsWithZoom = scaleLabelsWithZoom;
    this.labelHits = [];
    this.paths = buildEdgePaths(this.graph, this.geometry, edgeStyle);
    this.redraw();
  }

  setSelection(selection) { this.selection = selection; this.redraw(); }
  redraw() { if (!this.destroyed) this.draw(); }

  serializeSvg(interactivity = 'interactive') {
    if (!['static', 'interactive', 'js-interactive'].includes(interactivity)) throw new Error('Unknown SVG interactivity mode');
    const svg = this.svg.cloneNode(true);
    svg.setAttribute('xmlns', SVG_NAMESPACE);
    svg.setAttribute('width', this.width);
    svg.setAttribute('height', this.height);
    svg.removeAttribute('class');
    svg.removeAttribute('style');
    svg.querySelector('text[aria-hidden="true"]').remove();
    svg.prepend(svgElement('rect', {width: this.width, height: this.height, fill: '#f6f8fa', 'data-export-background': ''}));
    if (interactivity !== 'static') addSvgInteractions(svg, this.graph, this.selection, this.camera.zoom, interactivity === 'js-interactive');
    if (interactivity === 'js-interactive') addSvgScripts(svg);
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(svg);
  }

  resize() {
    if (this.destroyed) return;
    if (!this.updateSize()) { this.pointer = null; this.cancelPan(); return; }
    if (this.needsFit) this.fit();
    else this.redraw();
  }

  updateSize() {
    if (!this.host.clientWidth || !this.host.clientHeight) return false;
    this.width = this.host.clientWidth;
    this.height = this.host.clientHeight;
    this.svg.setAttribute('viewBox', `0 0 ${this.width} ${this.height}`);
    return true;
  }

  fit() {
    if (this.destroyed) return;
    if (!this.updateSize()) { this.needsFit = true; return; }
    this.cancelPan();
    this.needsFit = false;
    const points = [...this.geometry.positions.values(), ...[...this.geometry.routes.values()].flat()];
    if (!points.length) { this.camera = {x: 0, y: 0, zoom: 1}; this.redraw(); return; }
    const xs = points.map(point => point.x), ys = points.map(point => point.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const zoom = Math.max(.01, Math.min(1.5, Math.max(60, this.host.clientWidth - 100) / (maxX - minX + 180), Math.max(60, this.host.clientHeight - 100) / (maxY - minY + 100)));
    this.camera = {zoom, x: -(minX + maxX) / 2 * zoom, y: -(minY + maxY) / 2 * zoom};
    this.redraw();
  }

  draw() {
    this.labelHits = [];
    const zoom = this.camera.zoom;
    this.viewport.setAttribute('transform', `translate(${this.width / 2 + this.camera.x} ${this.height / 2 + this.camera.y}) scale(${zoom})`);
    this.edgeLayer.replaceChildren();
    this.edgeLabelLayer.replaceChildren();
    this.nodeLayer.replaceChildren();
    this.nodeLabelLayer.replaceChildren();
    const selection = Array.isArray(this.selection) ? this.selection : this.selection ? [this.selection] : [];
    const selectedFacts = new Set(selection.map(item => item.factId).filter(Boolean));
    const selectedSubjects = new Set(selection.map(item => item.subjectId).filter(Boolean));
    const activeEdge = edge => selectedFacts.has(edge.factId) || selectedSubjects.has(edge.source) || selectedSubjects.has(edge.target);
    // Keep selected edges above other edges, and all nodes above edges.
    const edges = [...this.graph.edges].sort((a, b) => Number(activeEdge(a)) - Number(activeEdge(b)));
    for (const edge of edges) {
      const path = this.paths.get(edge.id);
      const route = path.points;
      if (route.length < 2) continue;
      const active = activeEdge(edge);
      const color = active ? '#bd581d' : edge.kind === 'reference' ? '#50869d' : '#91a3af';
      const group = svgElement('g', {'data-edge-id': edge.id, 'data-fact-id': edge.factId});
      group.append(svgElement('path', {d: svgPathData(path.commands), fill: 'none',
        stroke: color, 'stroke-width': (active ? 2.4 : 1) / Math.max(.5, zoom)}));
      const end = route.at(-1), previous = route.at(-2);
      const angle = Math.atan2(end.y - previous.y, end.x - previous.x) * 180 / Math.PI;
      group.append(svgElement('polygon', {points: '0,0 -9,-4 -9,4', fill: color,
        transform: `translate(${end.x} ${end.y}) rotate(${angle})`}));
      this.edgeLayer.append(group);
    }
    const selectedEndpoints = new Set(this.graph.edges.filter(edge => selectedFacts.has(edge.factId)).flatMap(edge => [edge.source, edge.target]));
    const labelScale = this.scaleLabelsWithZoom ? 1 : 1 / zoom;
    const obstacles = [];
    for (const node of this.graph.nodes) {
      const position = this.geometry.positions.get(node.id);
      const active = selectedSubjects.has(node.id) || selectedFacts.has(node.factId) || selectedEndpoints.has(node.id);
      const shape = node.kind === 'literal'
        ? svgElement('rect', {x: position.x - 5, y: position.y - 5, width: 10, height: 10, rx: 2})
        : svgElement('circle', {cx: position.x, cy: position.y, r: 9});
      shape.setAttribute('data-node-id', node.id);
      shape.setAttribute('fill', node.kind === 'literal' ? '#b8c4ce' : '#287b83');
      shape.setAttribute('stroke', active ? '#bd581d' : '#fff');
      shape.setAttribute('stroke-width', active ? 3 : 1.5);
      this.nodeLayer.append(shape);
      obstacles.push({x: position.x - 13, y: position.y - 13, width: 26, height: 26});
      const fontSize = (node.kind === 'subject' ? this.subjectLabelSize : this.valueLabelSize) * labelScale;
      const text = svgElement('text', {x: position.x + 13, y: position.y, 'font-size': fontSize,
        'dominant-baseline': 'central', fill: '#233b49', 'data-node-id': node.id});
      text.textContent = node.label.length > 34 ? node.label.slice(0, 32) + '\u2026' : node.label;
      this.nodeLabelLayer.append(text);
      const bounds = text.getBBox();
      const box = {x: bounds.x - 2, y: bounds.y - 2, width: bounds.width + 4, height: bounds.height + 4};
      obstacles.push(box);
      this.labelHits.push({box, selection: node.factId ? {factId: node.factId} : {subjectId: node.id}});
    }
    const fontSize = this.propertyLabelSize * labelScale;
    this.measurement.setAttribute('font-size', fontSize);
    const items = [...edges].reverse().filter(edge => edge.label).map(edge => {
      this.measurement.textContent = edge.label;
      return {edge, points: this.paths.get(edge.id).points, width: this.measurement.getComputedTextLength(),
        height: this.measurement.getBBox().height};
    });
    for (const label of placeEdgeLabels(items, obstacles, fontSize)) {
      const {box} = label;
      const group = svgElement('g', {'data-fact-id': label.edge.factId});
      group.append(svgElement('rect', {x: box.x, y: box.y, width: box.width, height: box.height,
        rx: 2, fill: '#f6f8fa'}));
      const text = svgElement('text', {x: label.x, y: label.y, 'font-size': fontSize,
        'text-anchor': 'middle', 'dominant-baseline': 'central', fill: activeEdge(label.edge) ? '#9e4214' : '#506171'});
      text.textContent = label.edge.label;
      group.append(text);
      this.edgeLabelLayer.append(group);
      this.labelHits.push({box, selection: {factId: label.edge.factId}});
    }
    this.updateCursor();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.events.abort();
    this.cancelPan();
    this.observer.disconnect();
    this.svg.remove();
    this.paths.clear();
    this.labelHits = [];
  }
}
