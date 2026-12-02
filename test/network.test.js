import test from 'node:test';
import assert from 'node:assert/strict';
import {NetworkRenderer, svgPathData} from '../src/graph-render.js';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

class Element extends EventTarget {
  constructor(tag, namespaceURI = null) {
    super();
    this.style = {};
    this.textContent = "";
    this.captures = new Set();
    this.tagName = tag;
    this.namespaceURI = namespaceURI;
    this.attributes = new Map();
    this.children = [];
    this.parentElement = null;
  }
  getComputedTextLength() { return this.textContent.length * Number(this.getAttribute('font-size') ?? 12) * .6; }
  getBBox() {
    const width = this.getComputedTextLength(), height = Number(this.getAttribute('font-size')) * 1.2;
    return {x: Number(this.getAttribute('x')) - (this.getAttribute('text-anchor') === 'middle' ? width / 2 : 0),
      y: Number(this.getAttribute('y')) - height / 2, width, height};
  }
  getScreenCTM() {
    const {left = 0, top = 0, scale = 1} = this.screen ?? {};
    return {inverse: () => ({a: 1 / scale, d: 1 / scale, e: -left / scale, f: -top / scale})};
  }
  createSVGPoint() { return {x: 0, y: 0, matrixTransform(m) { return {x: this.x * m.a + m.e, y: this.y * m.d + m.f}; }}; }
  setPointerCapture(id) { this.captures.add(id); }
  hasPointerCapture(id) { return this.captures.has(id); }
  releasePointerCapture(id) { this.captures.delete(id); fire(this, 'lostpointercapture', {pointerId: id}); }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  append(...elements) {
    for (const element of elements) {
      element.remove();
      element.parentElement = this;
      this.children.push(element);
    }
  }
  replaceChildren(...elements) {
    for (const child of [...this.children]) child.remove();
    this.append(...elements);
  }
  remove() {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter(child => child !== this);
      this.parentElement = null;
    }
  }
}

function mount(t, width = 800, height = 600) {
  const previousDocument = globalThis.document, previousObserver = globalThis.ResizeObserver;
  const previousWindow = globalThis.window;
  globalThis.window = new EventTarget();
  globalThis.document = {createElementNS: (namespace, tag) => new Element(tag, namespace)};
  globalThis.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(host) { this.target = host; }
    disconnect() { this.disconnected = true; }
  };
  const host = new Element('div');
  host.clientWidth = width;
  host.clientHeight = height;
  const emptyState = {hidden: false};
  host.querySelector = selector => selector === '.empty-state' ? emptyState : null;
  const selected = [];
  const renderer = new NetworkRenderer(host, {onSelect: (...args) => selected.push(args)});
  t.after(() => {
    renderer.destroy();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousObserver === undefined) delete globalThis.ResizeObserver;
    else globalThis.ResizeObserver = previousObserver;
  });
  return {host, renderer, emptyState, selected};
}

function fixture() {
  const graph = {nodes: [{id: 's', kind: 'subject', label: 'Ship'}, {id: 't', kind: 'subject', label: 'Company'},
    {id: 'v', kind: 'literal', factId: 'f', label: '25 mm'}], edges: [
    {id: 'f', factId: 'f', source: 's', target: 'v', label: 'length'},
    {id: 'r', factId: 'f', source: 'v', target: 't', kind: 'reference'},
    {id: 'g', factId: 'g', source: 's', target: 't', label: 'owner'},
  ]};
  const positions = new Map([['s', {x: -100, y: -50}], ['v', {x: 0, y: 50}], ['t', {x: 100, y: 100}]]);
  const routes = new Map(graph.edges.map(edge => [edge.id, [positions.get(edge.source),
    {x: 40, y: -70}, positions.get(edge.target)]]));
  return {graph, geometry: {positions, routes}};
}

const edgeGroup = (renderer, id) => renderer.edgeLayer.children.find(group => group.getAttribute('data-edge-id') === id);
const shape = (renderer, id) => renderer.nodeLayer.children.find(node => node.getAttribute('data-node-id') === id);

test('SVG path serialization preserves M/L/Q coordinates and does not change input', () => {
  const commands = [['M', -1.5, 2], ['L', 3, -4], ['Q', 5, 6, 7, 8]];
  const before = structuredClone(commands);
  assert.equal(svgPathData(commands), 'M -1.5 2 L 3 -4 Q 5 6 7 8');
  assert.equal(svgPathData([]), '');
  assert.deepEqual(commands, before);
});

test('constructor mounts a namespaced SVG with ordered layers and an accessible name', t => {
  const {renderer, host} = mount(t);
  assert.equal(host.children.length, 1);
  assert.equal(renderer.svg.namespaceURI, SVG_NAMESPACE);
  assert.equal(renderer.svg.tagName, 'svg');
  assert.equal(renderer.svg.getAttribute('class'), 'network-svg');
  assert.equal(renderer.svg.getAttribute('viewBox'), '0 0 800 600');
  assert.equal(renderer.svg.getAttribute('role'), 'img');
  assert.match(renderer.svg.getAttribute('aria-label'), /Truenumber network/);
  assert.deepEqual(renderer.viewport.children, [renderer.edgeLayer, renderer.edgeLabelLayer, renderer.nodeLayer, renderer.nodeLabelLayer]);
  assert.equal(renderer.observer.target, host);
});

test('SVG shapes use the existing paths, colors, node dimensions, and directed arrowheads', t => {
  const {renderer, emptyState} = mount(t);
  const {graph, geometry} = fixture(), before = structuredClone({graph, geometry});
  renderer.setGraph(graph, geometry);
  assert.equal(emptyState.hidden, true);
  assert.equal(renderer.edgeLayer.children.length, 3);
  assert.equal(renderer.nodeLayer.children.length, 3);
  for (const edge of graph.edges) {
    const group = edgeGroup(renderer, edge.id), [path, arrow] = group.children;
    assert.deepEqual(group.children.map(child => child.tagName), ['path', 'polygon']);
    assert.equal(path.namespaceURI, SVG_NAMESPACE);
    assert.equal(path.getAttribute('d'), svgPathData(renderer.paths.get(edge.id).commands));
    assert.equal(path.getAttribute('fill'), 'none');
    const color = edge.kind === 'reference' ? '#50869d' : '#91a3af';
    assert.equal(path.getAttribute('stroke'), color);
    assert.equal(arrow.getAttribute('fill'), color);
    assert.equal(arrow.getAttribute('points'), '0,0 -9,-4 -9,4');
    const points = renderer.paths.get(edge.id).points, end = points.at(-1), previous = points.at(-2);
    const angle = Math.atan2(end.y - previous.y, end.x - previous.x) * 180 / Math.PI;
    assert.equal(arrow.getAttribute('transform'), `translate(${end.x} ${end.y}) rotate(${angle})`);
  }
  assert.equal(shape(renderer, 's').tagName, 'circle');
  assert.equal(shape(renderer, 's').getAttribute('r'), '9');
  assert.equal(shape(renderer, 's').getAttribute('fill'), '#287b83');
  assert.equal(shape(renderer, 'v').tagName, 'rect');
  assert.equal(shape(renderer, 'v').getAttribute('width'), '10');
  assert.equal(shape(renderer, 'v').getAttribute('height'), '10');
  assert.equal(shape(renderer, 'v').getAttribute('rx'), '2');
  assert.equal(shape(renderer, 'v').getAttribute('fill'), '#b8c4ce');
  assert.deepEqual({graph, geometry}, before);
});

test('selection recolors SVG shapes and puts selected edges last without changing the graph', t => {
  const {renderer} = mount(t), {graph, geometry} = fixture();
  renderer.setGraph(graph, geometry);
  renderer.setSelection([{factId: 'f'}]);
  assert.deepEqual(renderer.edgeLayer.children.map(group => group.getAttribute('data-edge-id')), ['g', 'f', 'r']);
  assert.equal(edgeGroup(renderer, 'f').children[0].getAttribute('stroke'), '#bd581d');
  assert.equal(edgeGroup(renderer, 'r').children[1].getAttribute('fill'), '#bd581d');
  assert.equal(edgeGroup(renderer, 'g').children[0].getAttribute('stroke'), '#91a3af');
  for (const node of renderer.nodeLayer.children) assert.equal(node.getAttribute('stroke'), '#bd581d');
  renderer.setSelection({subjectId: 's'});
  assert.equal(shape(renderer, 's').getAttribute('stroke-width'), '3');
  assert.equal(shape(renderer, 'v').getAttribute('stroke'), '#fff');
  assert.equal(edgeGroup(renderer, 'r').children[0].getAttribute('stroke'), '#50869d');
  renderer.setSelection([{subjectId: 's'}, {factId: 'f'}]);
  assert.equal(shape(renderer, 't').getAttribute('stroke'), '#bd581d');
  renderer.setSelection(null);
  assert.equal(shape(renderer, 's').getAttribute('stroke-width'), '1.5');
  assert.ok(renderer.edgeLabelLayer.children.every(group => group.children[1].getAttribute('fill') === '#506171'));
  assert.equal(renderer.nodeLabelLayer.children.length, 3);
  assert.equal(graph.edges.length, 3);
});

test('redraw and filtering remove stale SVG shapes without accumulating elements', t => {
  const {renderer, emptyState} = mount(t), {graph, geometry} = fixture();
  renderer.setGraph(graph, geometry);
  const camera = {...renderer.camera};
  renderer.setAppearance({edgeStyle: 'straight'});
  assert.deepEqual(renderer.camera, camera);
  assert.ok(!edgeGroup(renderer, 'g').children[0].getAttribute('d').includes('Q'));
  for (let index = 0; index < 4; index++) renderer.redraw();
  assert.equal(renderer.edgeLayer.children.length, 3);
  assert.equal(renderer.nodeLayer.children.length, 3);
  assert.equal(renderer.nodeLabelLayer.children.length, 3);
  const oldValueLabel = renderer.nodeLabelLayer.children[2];
  const filtered = {nodes: graph.nodes.filter(node => node.id !== 'v'), edges: [graph.edges[2]]};
  renderer.setGraph(filtered, geometry, {fit: false});
  assert.equal(renderer.edgeLayer.children.length, 1);
  assert.equal(renderer.nodeLayer.children.length, 2);
  assert.equal(renderer.paths.size, 1);
  assert.equal(oldValueLabel.parentElement, null);
  assert.equal(renderer.nodeLabelLayer.children.length, 2);
  assert.ok(renderer.labelHits.every(hit => hit.selection.factId !== 'f'));
  assert.ok(renderer.edgeLabelLayer.children.every(group => group.getAttribute('data-fact-id') === 'g'));
  assert.equal(renderer.hit(geometry.positions.get('v')), null);
  renderer.setAppearance({subjectLabelSize: 20, propertyLabelSize: 16});
  renderer.setSelection({factId: 'g'});
  assert.ok(renderer.edgeLabelLayer.children.every(group => group.children[1].getAttribute('fill') === '#9e4214'));
  assert.ok(renderer.nodeLabelLayer.children.every(label => Math.abs(Number(label.getAttribute('font-size')) - 20 / camera.zoom) < 1e-10));
  assert.ok(renderer.labelHits.every(hit => hit.selection.factId !== 'f'));
  renderer.setGraph({nodes: [], edges: []}, {positions: new Map(), routes: new Map()});
  assert.equal(emptyState.hidden, false);
  assert.equal(renderer.edgeLayer.children.length, 0);
  assert.equal(renderer.nodeLayer.children.length, 0);
  assert.equal(renderer.nodeLabelLayer.children.length, 0);
  assert.equal(renderer.edgeLabelLayer.children.length, 0);
  assert.equal(renderer.labelHits.length, 0);
  assert.deepEqual(renderer.camera, {x: 0, y: 0, zoom: 1});
});

test('spacing updates preserve the camera while new graphs and Fit view reframe it', t => {
  const {renderer} = mount(t);
  const graph = {nodes: [{id: 'a', label: 'A'}, {id: 'b', label: 'B'}], edges: []};
  const geometry = width => ({positions: new Map([['a', {x: -width / 2, y: 0}],
    ['b', {x: width / 2, y: 100}]]), routes: new Map()});
  renderer.setGraph(graph, geometry(600), {fit: false});
  assert.notEqual(renderer.camera.zoom, 1);
  renderer.camera = {x: 45, y: 80, zoom: .75};
  const camera = {...renderer.camera};
  renderer.setGraph(graph, geometry(1800), {fit: false});
  assert.deepEqual(renderer.camera, camera);
  assert.equal(renderer.geometry.positions.get('b').x, 900);
  renderer.fit();
  assert.ok(renderer.camera.zoom < camera.zoom);
  renderer.setGraph(graph, geometry(600));
  assert.ok(renderer.camera.zoom > camera.zoom);
});

test('SVG sizing defers a hidden initial fit and refreshes dimensions when visible', t => {
  const {renderer, host} = mount(t, 0, 0), {graph, geometry} = fixture();
  renderer.setGraph(graph, geometry);
  assert.equal(renderer.needsFit, true);
  host.clientWidth = 800; host.clientHeight = 600;
  renderer.resize();
  assert.equal(renderer.needsFit, false);
  assert.equal(renderer.svg.getAttribute('viewBox'), '0 0 800 600');
  const camera = {...renderer.camera};
  host.clientWidth = 1200; host.clientHeight = 900;
  renderer.resize();
  assert.deepEqual(renderer.camera, camera);
  assert.equal(renderer.svg.getAttribute('viewBox'), '0 0 1200 900');
  assert.equal(renderer.viewport.getAttribute('transform'), `translate(${600 + camera.x} ${450 + camera.y}) scale(${camera.zoom})`);
  assert.deepEqual(renderer.world(600 + camera.x, 450 + camera.y), {x: 0, y: 0});
});

test('destroy disconnects observation, removes the SVG, and prevents later redraws', t => {
  const {renderer, host} = mount(t), {graph, geometry} = fixture();
  renderer.setGraph(graph, geometry);
  renderer.destroy();
  assert.equal(renderer.observer.disconnected, true);
  assert.equal(host.children.length, 0);
  assert.equal(renderer.paths.size, 0);
  renderer.redraw(); renderer.resize(); renderer.fit(); renderer.destroy();
  assert.equal(host.children.length, 0);
});

test('edge picking uses ten screen pixels and chooses the closest edge at every zoom', () => {
  const renderer = Object.create(NetworkRenderer.prototype);
  renderer.graph = {nodes: [], edges: [{id: 'a', factId: 'first'}, {id: 'b', factId: 'second'}]};
  for (const zoom of [.1, .5, 1, 3, 5]) {
    renderer.camera = {zoom};
    renderer.paths = new Map([
      ['a', {points: [{x: -1000, y: 0}, {x: 1000, y: 0}]}],
      ['b', {points: [{x: -1000, y: 18 / zoom}, {x: 1000, y: 18 / zoom}]}],
    ]);
    assert.deepEqual(renderer.hit({x: 0, y: 8 / zoom}), {factId: 'first'});
    assert.deepEqual(renderer.hit({x: 0, y: 11 / zoom}), {factId: 'second'});
    assert.equal(renderer.hit({x: 0, y: 29 / zoom}), null);
  }
});

function fire(target, type, props = {}) {
  const event = new Event(type, {cancelable: true});
  Object.assign(event, {pointerId: 1, button: 0, clientX: 0, clientY: 0}, props);
  target.dispatchEvent(event);
  return event;
}

function screen(renderer, point) {
  return {clientX: renderer.width / 2 + renderer.camera.x + point.x * renderer.camera.zoom,
    clientY: renderer.height / 2 + renderer.camera.y + point.y * renderer.camera.zoom};
}

function click(renderer, point, props = {}) {
  const coordinates = {...screen(renderer, point), ...props};
  fire(renderer.svg, 'pointerdown', coordinates);
  fire(renderer.svg, 'pointerup', coordinates);
}

test('SVG labels use independent sizes, safe text, truncation and matching hit bounds', t => {
  const {renderer} = mount(t), {graph, geometry} = fixture();
  graph.nodes[0].label = '<script> subject with a very long name and more';
  renderer.setGraph(graph, geometry);
  renderer.setAppearance({subjectLabelSize: 18, valueLabelSize: 14, propertyLabelSize: 11});
  for (const zoom of [.1, .5, 1, 2, 5]) {
    renderer.camera.zoom = zoom;
    for (const scaleLabelsWithZoom of [false, true]) {
      renderer.setAppearance({scaleLabelsWithZoom});
      const scale = scaleLabelsWithZoom ? 1 : 1 / zoom;
      assert.equal(Number(renderer.nodeLabelLayer.children[0].getAttribute('font-size')), 18 * scale);
      assert.equal(Number(renderer.nodeLabelLayer.children[2].getAttribute('font-size')), 14 * scale);
      assert.equal(renderer.nodeLabelLayer.children[0].textContent, graph.nodes[0].label.slice(0, 32) + '\u2026');
      for (const group of renderer.edgeLabelLayer.children) {
        const [background, text] = group.children;
        assert.equal(Number(text.getAttribute('font-size')), 11 * scale);
        assert.equal(background.getAttribute('fill'), '#f6f8fa');
        const bounds = text.getBBox();
        assert.ok(Number(background.getAttribute('width')) >= bounds.width);
        assert.ok(Number(background.getAttribute('height')) >= bounds.height);
      }
      assert.ok(renderer.labelHits.length >= 3);
    }
  }
  renderer.camera.zoom = 1;
  renderer.redraw();
  const {box} = renderer.labelHits[0];
  assert.deepEqual(renderer.hit({x: box.x + box.width - 2, y: box.y + box.height / 2}), {subjectId: 's'});
  renderer.setGraph({nodes: [], edges: []}, {positions: new Map(), routes: new Map()});
  assert.equal(renderer.labelHits.length, 0);
  assert.equal(renderer.nodeLabelLayer.children.length, 0);
  assert.equal(renderer.edgeLabelLayer.children.length, 0);
});

test('pointer clicks select subjects, values, property labels and edges with Ctrl/Meta support', t => {
  const {renderer, selected} = mount(t), {graph, geometry} = fixture();
  renderer.setGraph(graph, geometry);
  click(renderer, geometry.positions.get('s'));
  click(renderer, geometry.positions.get('v'), {ctrlKey: true});
  click(renderer, geometry.positions.get('t'), {metaKey: true});
  assert.deepEqual(selected.slice(0, 3), [[{subjectId: 's'}, false], [{factId: 'f'}, true], [{subjectId: 't'}, true]]);
  for (const {box, selection} of renderer.labelHits.slice(3)) {
    click(renderer, {x: box.x + box.width / 2, y: box.y + box.height / 2});
    assert.deepEqual(selected.at(-1), [selection, false]);
  }
  click(renderer, renderer.world(10, 10));
  assert.deepEqual(selected.at(-1), [null, false]);
  const count = selected.length;
  click(renderer, geometry.positions.get('s'), {button: 2});
  assert.equal(selected.length, count);
});

test('hover and background press cursors, captured dragging and cancellation preserve selection', t => {
  const {renderer, selected} = mount(t), {graph, geometry} = fixture();
  renderer.setGraph(graph, geometry);
  fire(renderer.svg, 'pointermove', screen(renderer, geometry.positions.get('s')));
  assert.equal(renderer.svg.style.cursor, 'pointer');
  fire(renderer.svg, 'pointerdown', {clientX: 10, clientY: 10});
  assert.equal(renderer.svg.style.cursor, 'grabbing');
  assert.equal(renderer.svg.hasPointerCapture(1), true);
  const before = {...renderer.camera};
  fire(renderer.svg, 'pointermove', {clientX: 90, clientY: 50, pointerId: 2});
  assert.deepEqual(renderer.camera, before);
  fire(renderer.svg, 'pointermove', {clientX: 900, clientY: 650});
  assert.equal(renderer.camera.x, before.x + 890);
  assert.equal(renderer.camera.y, before.y + 640);
  fire(renderer.svg, 'pointerup', {clientX: 900, clientY: 650});
  assert.equal(selected.length, 0);
  assert.equal(renderer.pan, null);
  assert.equal(renderer.svg.hasPointerCapture(1), false);
  assert.equal(renderer.svg.style.cursor, 'default');
  for (const type of ['pointercancel', 'lostpointercapture', 'blur']) {
    fire(renderer.svg, 'pointerdown', {clientX: 10, clientY: 10});
    fire(type === 'blur' ? window : renderer.svg, type);
    assert.equal(renderer.pan, null);
  }
  assert.equal(selected.length, 0);
});

test('wheel zoom anchors the cursor, clamps zoom, respects viewport and removes listeners on destroy', t => {
  const {renderer, selected} = mount(t), {graph, geometry} = fixture();
  renderer.setGraph(graph, geometry);
  const before = renderer.world(300, 200);
  assert.equal(fire(renderer.svg, 'wheel', {clientX: 300, clientY: 200, deltaY: -200}).defaultPrevented, true);
  const after = renderer.world(300, 200);
  assert.ok(Math.abs(before.x - after.x) < 1e-10 && Math.abs(before.y - after.y) < 1e-10);
  fire(renderer.svg, 'wheel', {clientX: 300, clientY: 200, deltaY: -100000});
  assert.equal(renderer.camera.zoom, 5);
  fire(renderer.svg, 'wheel', {clientX: 300, clientY: 200, deltaY: 100000});
  assert.equal(renderer.camera.zoom, .01);
  const camera = {...renderer.camera};
  assert.equal(fire(renderer.svg, 'wheel', {clientX: -10, deltaY: 200}).defaultPrevented, false);
  assert.deepEqual(renderer.camera, camera);
  renderer.destroy();
  click(renderer, {x: 0, y: 0});
  fire(renderer.svg, 'wheel', {clientX: 300, clientY: 200, deltaY: -200});
  assert.equal(selected.length, 0);
  assert.deepEqual(renderer.camera, camera);
});

test('client coordinates account for SVG page offsets/scaling and Fit reads current host dimensions', t => {
  const {renderer, host, selected} = mount(t), {graph, geometry} = fixture();
  renderer.setGraph(graph, geometry);
  renderer.svg.screen = {left: 50, top: 100, scale: 2};
  const point = screen(renderer, geometry.positions.get('s'));
  const coordinates = {clientX: 50 + point.clientX * 2, clientY: 100 + point.clientY * 2};
  fire(renderer.svg, 'pointerdown', coordinates);
  fire(renderer.svg, 'pointerup', coordinates);
  assert.deepEqual(selected, [[{subjectId: 's'}, false]]);
  host.clientWidth = 1400; host.clientHeight = 1000;
  renderer.fit();
  assert.equal(renderer.width, 1400);
  assert.equal(renderer.height, 1000);
  assert.equal(renderer.svg.getAttribute('viewBox'), '0 0 1400 1000');
});
