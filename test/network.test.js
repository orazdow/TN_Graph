import test from 'node:test';
import assert from 'node:assert/strict';
import {NetworkRenderer} from '../src/graph-render.js';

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

test('spacing updates preserve the camera while new graphs and Fit view reframe it', () => {
  const renderer = Object.create(NetworkRenderer.prototype);
  Object.assign(renderer, {
    graph: {nodes: [], edges: []}, edgeStyle: 'curved', emptyState: {}, ready: true,
    host: {clientWidth: 800, clientHeight: 600}, p: {redraw() {}},
    camera: {x: 0, y: 0, zoom: 1},
  });
  const graph = {nodes: [{id: 'a'}, {id: 'b'}], edges: []};
  const geometry = width => ({positions: new Map([['a', {x: -width / 2, y: 0}],
    ['b', {x: width / 2, y: 100}]]), routes: new Map()});
  renderer.setGraph(graph, geometry(600), {fit: false});
  assert.notEqual(renderer.camera.zoom, 1, 'the first graph still needs fitting');
  renderer.camera = {x: 45, y: 80, zoom: .75};
  const camera = {...renderer.camera};
  renderer.setGraph(graph, geometry(1800), {fit: false});
  assert.deepEqual(renderer.camera, camera);
  assert.equal(renderer.geometry.positions.get('b').x, 900);
  renderer.fit();
  assert.ok(renderer.camera.zoom < camera.zoom);
  renderer.setGraph(graph, geometry(600));
  assert.ok(renderer.camera.zoom > camera.zoom, 'new data still fits by default');
});

test('p5 2 primary-button drag pans; clicks select and secondary buttons do not pan', () => {
  const originalDocument = globalThis.document;
  const originalObserver = globalThis.ResizeObserver;
  globalThis.document = {createElement: () => ({style: {}, remove() {}})};
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  let pointer;
  class P5Stub {
    constructor(sketch) {
      pointer = {width: 800, height: 570, mouseX: 100, mouseY: 100,
        mouseButton: {left: true, right: false, center: false}, remove() {}};
      sketch(pointer);
      return pointer;
    }
  }
  const selected = [], modifiers = [];
  const host = {append() {}, querySelector: () => ({hidden: false}), hidden: false};
  let renderer;
  try {
    renderer = new NetworkRenderer(host, {p5: P5Stub, onSelect: (value, multiple) => { selected.push(value); modifiers.push(multiple); }});
    renderer.canvasHost.contains = target => target === 'canvas';
    pointer.mousePressed({target: 'floating button'});
    assert.equal(renderer.pan, undefined, 'floating controls must not start a canvas gesture');
    renderer.camera = {x: 12, y: 24, zoom: .5};
    pointer.mouseMoved();
    assert.equal(renderer.canvasHost.style.cursor, 'default');
    const hit = renderer.hit;
    renderer.hit = () => ({subjectId: 's'});
    pointer.mouseMoved();
    assert.equal(renderer.canvasHost.style.cursor, 'pointer');
    renderer.hit = hit;
    pointer.mousePressed();
    assert.equal(renderer.canvasHost.style.cursor, 'grabbing');
    pointer.mouseX = 160;
    pointer.mouseY = 130;
    pointer.mouseDragged();
    assert.equal(renderer.canvasHost.style.cursor, 'grabbing');
    assert.deepEqual(renderer.camera, {x: 72, y: 54, zoom: .5});
    pointer.mouseReleased();
    assert.equal(renderer.pan, null);
    assert.equal(renderer.canvasHost.style.cursor, 'default');
    assert.equal(selected.length, 0, 'a drag must not select on release');
    pointer.mousePressed();
    pointer.mouseReleased();
    assert.deepEqual(selected, [null], 'a plain background click clears selection');
    pointer.mousePressed();
    pointer.mouseReleased({ctrlKey: true});
    pointer.mousePressed();
    pointer.mouseReleased({metaKey: true});
    assert.deepEqual(modifiers, [false, true, true]);
    pointer.mouseButton = {left: false, right: true, center: false};
    pointer.mousePressed();
    assert.equal(renderer.pan, null, 'right button must not start panning');
    const before = {...renderer.camera};
    pointer.mouseX += 50;
    pointer.mouseDragged();
    assert.deepEqual(renderer.camera, before);
  } finally {
    renderer?.destroy();
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
    if (originalObserver === undefined) delete globalThis.ResizeObserver;
    else globalThis.ResizeObserver = originalObserver;
  }
});

 test('subject and value controls change the sizes used to draw their labels independently', () => {
  const renderer = Object.create(NetworkRenderer.prototype);
  Object.assign(renderer, {
    graph: {nodes: [{id: 's', kind: 'subject', label: 'bolt rear service bay'},
      {id: 'v', kind: 'literal', label: '25 mm'}], edges: []},
    geometry: {positions: new Map([['s', {x: 0, y: 0}], ['v', {x: 100, y: 100}]])},
    camera: {x: 0, y: 0, zoom: 1}, selection: null, paths: new Map(),
    subjectLabelSize: 14, valueLabelSize: 12, propertyLabelSize: 11,
  });
  let size;
  const drawn = new Map();
  const p = {width: 800, height: 600, LEFT: 'left', CENTER: 'center',
    textSize(value) { size = value; }, textWidth(text) { return text.length * size * .6; },
    text(text) { drawn.set(text, size); },
  };
  for (const method of ['background', 'push', 'pop', 'translate', 'scale', 'textAlign',
    'stroke', 'strokeWeight', 'fill', 'rect', 'circle', 'noStroke']) p[method] = () => {};
  renderer.draw(p);
  assert.equal(drawn.get('bolt rear service bay'), 14);
  assert.equal(drawn.get('25 mm'), 12);
  renderer.setAppearance({subjectLabelSize: 26});
  renderer.draw(p);
  assert.equal(drawn.get('bolt rear service bay'), 26);
  assert.equal(drawn.get('25 mm'), 12);
  renderer.setAppearance({valueLabelSize: 20});
  renderer.draw(p);
  assert.equal(drawn.get('bolt rear service bay'), 26);
  assert.equal(drawn.get('25 mm'), 20);
});

test('subject, value and property labels keep matching sizes and click targets at every zoom', () => {
  const renderer = Object.create(NetworkRenderer.prototype);
  Object.assign(renderer, {
    graph: {nodes: [{id: 's', kind: 'subject', label: 'bolt rear service bay'},
      {id: 'v', kind: 'literal', label: '25 mm', factId: 'f'}],
      edges: [{id: 'e', factId: 'f', source: 's', target: 'v', label: 'length'}]},
    geometry: {positions: new Map([['s', {x: 0, y: 0}], ['v', {x: 1000, y: 1000}]])},
    paths: new Map([['e', {points: [{x: 200, y: 400}, {x: 800, y: 400}], commands: []}]]),
    camera: {x: 0, y: 0, zoom: 1}, selection: null, labels: true,
    subjectLabelSize: 14, valueLabelSize: 12, propertyLabelSize: 11,
  });
  let size;
  const drawn = new Map();
  const labelPositions = new Map();
  const p = {width: 800, height: 600, LEFT: 'left', CENTER: 'center',
    textSize(value) { size = value; }, textWidth(text) { return text.length * size * .6; },
    text(text, x, y) {
      drawn.set(text, size * renderer.camera.zoom);
      labelPositions.set(text, {x, y, width: text.length * size * .6});
    },
    drawingContext: {beginPath() {}, stroke() {}},
  };
  for (const method of ['background', 'push', 'pop', 'translate', 'scale', 'textAlign',
    'stroke', 'strokeWeight', 'fill', 'rect', 'circle', 'noStroke', 'noFill', 'rotate', 'triangle']) p[method] = () => {};
  for (const scaled of [false, true]) {
    renderer.scaleLabelsWithZoom = scaled;
    for (const zoom of [.1, .5, 1, 2, 5]) {
      renderer.camera.zoom = zoom;
      drawn.clear();
      renderer.draw(p);
      for (const [label, base] of [['bolt rear service bay', 14], ['25 mm', 12], ['length', 11]]) {
        const expected = base * (scaled ? zoom : 1);
        assert.ok(Math.abs(drawn.get(label) - expected) < 1e-9, label + ' at zoom ' + zoom);
        const position = labelPositions.get(label);
        const point = {x: position.x + (label === 'length' ? 0 : position.width * .8), y: position.y};
        assert.deepEqual(renderer.hit(point), label === 'bolt rear service bay' ? {subjectId: 's'} : {factId: 'f'},
          label + ' click at zoom ' + zoom);
      }
    }
  }
});
