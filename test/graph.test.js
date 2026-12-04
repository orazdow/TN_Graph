import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Engine, selectFacts, groupFacts} from '../src/engine.js';
import {createGraph, distanceToRoute} from '../src/graph-render.js';
import {circularLayout, layeredLayout, computeLayout} from '../src/layout.js';

function fixture() {
  return [
    ...['ab1', 'ab2'].map(_id => ({_id, subject: 'Aurora:ship', property: 'owner', value: {type: 'srd', value: 'Meridian:company'}, tags: []})),
    {_id: 'ba', subject: 'Meridian:company', property: 'fleet', value: {type: 'srd', value: 'Aurora:ship'}, tags: []},
    {_id: 'aa', subject: 'Aurora:ship', property: 'self', value: {type: 'srd', value: 'Aurora:ship'}, tags: []},
    ...['mass1', 'mass2'].map(_id => ({_id, subject: 'Aurora:ship', property: 'mass', value: {type: 'numeric', magnitude: '1200', unitPowers: [{u: 'tonnes', p: 1}]}, tags: []})),
    {_id: 'isolated', subject: 'subject:unconnected', property: 'status', value: {type: 'string', value: 'idle'}, tags: []},
  ];
}
function snapshot() { const engine = new Engine(); engine.add(fixture()); return engine.getCollection(); }

test('reference-property choices reduce connectivity while retaining local values and facts', () => {
  const data = snapshot(), before = structuredClone(data);
  for (const referenceProperties of [new Set(['owner']), new Set()]) {
    for (const view of ['references', 'all', 'facts']) {
      const graph = createGraph(data, data.facts, {view, includeLiterals: view === 'all', referenceProperties});
      const allowed = data.facts.filter(fact => fact.targetId && referenceProperties.has(fact.property));
      if (view === 'references') {
        assert.deepEqual(graph.edges.map(edge => edge.factId), allowed.map(fact => fact.id));
      } else {
        const assertions = graph.edges;
        assert.deepEqual(assertions.map(edge => edge.factId), data.facts.map(fact => fact.id));
        const roots = new Set(graph.nodes.filter(node => node.kind === 'subject').map(node => node.id));
        if (view === 'all') assert.equal(assertions.filter(edge => roots.has(edge.target)).length, allowed.length);
        if (view === 'facts') assert.equal(graph.edges.length, data.facts.length);
      }
      const ids = new Set(graph.nodes.map(node => node.id));
      assert.ok(graph.edges.every(edge => ids.has(edge.source) && ids.has(edge.target)));
      const geometry = computeLayout(graph);
      assert.equal(geometry.routes.size, graph.edges.length);
      for (const point of geometry.positions.values()) assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y));
    }
  }
  assert.deepEqual(data, before);
});

test('reference-only entities disappear when no displayed edge needs them', () => {
  const engine = new Engine();
  engine.add(`house has pet = harriet;
house has pet = pauline;
pauline has type = dog;
harriet has type = cat;
pauline has genus = mammal;
harriet has genus = mammal;`);
  const data = engine.getCollection(), before = structuredClone(data);
  const subjectLabels = graph => graph.nodes.filter(node => node.kind === 'subject').map(node => node.label).sort();
  const owners = ['harriet', 'house', 'pauline'];
  for (const view of ['references', 'all', 'facts']) {
    for (const referenceProperties of [null, new Set(['pet', 'type']), new Set()]) {
      const graph = createGraph(data, data.facts, {view, includeLiterals: view === 'all', referenceProperties});
      const targets = view === 'facts' ? [] : referenceProperties === null ? ['cat', 'dog', 'mammal']
        : referenceProperties.size ? ['cat', 'dog'] : [];
      assert.deepEqual(subjectLabels(graph), [...owners, ...targets].sort());
      const nodes = new Set(graph.nodes.map(node => node.id));
      assert.ok(graph.edges.every(edge => nodes.has(edge.source) && nodes.has(edge.target)));
      const geometry = computeLayout(graph);
      assert.equal(geometry.positions.size, graph.nodes.length);
      assert.equal(geometry.routes.size, graph.edges.length);
      if (view !== 'references') {
        assert.equal(graph.edges.length, 6);
      }
      if (view === 'all' && referenceProperties?.size === 2) {
        assert.equal(graph.nodes.filter(node => node.kind === 'literal' && node.label === 'mammal').length, 2);
      }
      if (view === 'facts') assert.equal(graph.nodes.filter(node => node.kind === 'literal').length, 6);
    }
  }
  assert.equal(createGraph(data, []).nodes.length, 0);
  assert.deepEqual(data, before);
});

test('reference view retains parallel edges, cycles, self-links, and disconnected subjects', () => {
  const data = snapshot(), before = structuredClone(data), graph = createGraph(data, data.facts);
  assert.equal(graph.nodes.length, 3);
  assert.equal(graph.edges.length, 4);
  assert.deepEqual(graph.edges.map(edge => edge.factId), data.facts.slice(0, 4).map(fact => fact.id));
  assert.deepEqual(data, before);
});

test('literal nodes are fact-specific and toggling them never changes visible facts', () => {
  const data = snapshot(), graph = createGraph(data, data.facts, {includeLiterals: true});
  const literalNodes = graph.nodes.filter(node => node.kind === 'literal');
  assert.equal(literalNodes.length, 3);
  assert.notEqual(literalNodes[0].id, literalNodes[1].id);
  assert.equal(literalNodes[0].label, literalNodes[1].label);
  assert.equal(graph.edges.length, data.facts.length);
  assert.equal(createGraph(data, data.facts).edges.length, 4);
  assert.equal(data.facts.length, 7);
});

test('filtered graph contains matching subjects and targets, including literal-only subjects', () => {
  const data = snapshot();
  const owners = createGraph(data, selectFacts(data, {property: 'owner'}));
  assert.equal(owners.nodes.length, 2);
  assert.equal(owners.edges.length, 2);
  const masses = createGraph(data, selectFacts(data, {property: 'mass'}));
  assert.equal(masses.nodes.length, 1);
  assert.equal(masses.edges.length, 0);
  assert.equal(createGraph(data, []).nodes.length, 0);
});

for (const [name, compute] of [['layered', layeredLayout], ['circular', circularLayout]]) {
  test(name + ' geometry preserves every edge, endpoint direction, and independent parallel routes', () => {
    const data = snapshot(), graph = createGraph(data, data.facts), before = structuredClone(graph);
    const result = compute(graph);
    assert.equal(result.positions.size, graph.nodes.length);
    assert.equal(result.routes.size, graph.edges.length);
    assert.deepEqual(graph, before);
    for (const edge of graph.edges) {
      const route = result.routes.get(edge.id);
      assert.ok(route.length >= 2);
      for (const point of route) assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y));
      const source = result.positions.get(edge.source), target = result.positions.get(edge.target);
      assert.ok(Math.abs(route[0].x - source.x) < 1e-6);
      assert.ok(Math.abs(route.at(-1).x - target.x) < 1e-6);
      assert.ok(Math.abs(route[0].y - source.y) <= 25);
      assert.ok(Math.abs(route.at(-1).y - target.y) <= 25);
    }
    assert.notDeepEqual(result.routes.get(graph.edges[0].id), result.routes.get(graph.edges[1].id));
    assert.notDeepEqual(result.routes.get(graph.edges[0].id), result.routes.get(graph.edges[2].id));
    assert.equal(compute({nodes: [], edges: []}).positions.size, 0);
    assert.equal(compute({nodes: [{id: 'alone', label: 'alone'}], edges: []}).positions.size, 1);
  });
}

test('route hit distance follows bends and handles degenerate segments', () => {
  const route = [{x: 0, y: 0}, {x: 10, y: 10}, {x: 20, y: 0}];
  assert.equal(distanceToRoute({x: 10, y: 10}, route), 0);
  assert.ok(distanceToRoute({x: 10, y: 0}, route) > 7);
  assert.equal(distanceToRoute({x: 3, y: 4}, [{x: 0, y: 0}, {x: 0, y: 0}]), 5);
});

test('bundled sample lays out all filtered facts and literal edges', () => {
  const engine = new Engine();
  const data = JSON.parse(readFileSync(new URL('../samples/navy/navy-fleet.json', import.meta.url)));
  engine.add(data);
  const collection = engine.getCollection();
  const graph = createGraph(collection, collection.facts, {includeLiterals: true});
  const result = layeredLayout(graph);
  assert.equal(graph.edges.length, data.length);
  assert.equal(result.routes.size, data.length);
  assert.equal(result.positions.size, graph.nodes.length);
});

test('fact graph keeps every assertion local to its subject, including references and duplicates', () => {
  const data = snapshot(), before = structuredClone(data);
  const graph = createGraph(data, data.facts, {view: 'facts'});
  assert.equal(graph.projection, 'facts');
  assert.equal(graph.edges.length, data.facts.length);
  assert.equal(graph.nodes.length, data.subjects.length + data.facts.length);
  const roots = new Set(graph.nodes.filter(node => node.kind === 'subject').map(node => node.id));
  const targets = new Set();
  for (const fact of data.facts) {
    const edge = graph.edges.find(edge => edge.factId === fact.id);
    const value = graph.nodes.find(node => node.id === edge.target);
    assert.equal(edge.source, fact.subjectId);
    assert.equal(edge.label, fact.property);
    assert.ok(!roots.has(edge.target), 'reference values must not join a subject root');
    assert.equal(value.groupId, fact.subjectId);
    assert.equal(value.factId, fact.id, 'value selection must inspect its original assertion');
    assert.ok(!targets.has(value.id), 'duplicate assertions retain separate values');
    targets.add(value.id);
    if (fact.targetId) assert.equal(value.label, fact.value.subject);
  }
  const owners = createGraph(data, selectFacts(data, {property: 'owner'}), {view: 'facts'});
  assert.equal(owners.nodes.filter(node => node.kind === 'subject').length, 1);
  assert.deepEqual(data, before);
  for (const algorithm of ['sugiyama', 'zherebko', 'grid']) {
    for (const direction of ['TB', 'BT', 'LR', 'RL']) {
      const geometry = computeLayout(graph, {algorithm, direction});
      assert.equal(geometry.positions.size, graph.nodes.length);
      assert.equal(geometry.routes.size, graph.edges.length);
      assert.equal(geometry.cyclic, false);
      for (const point of geometry.positions.values()) assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y));
    }
  }
});

test('reimporting a sample adds occurrences without adding displayed edges or value nodes in any view', () => {
  const engine = new Engine();
  const sample = JSON.parse(readFileSync(new URL('../samples/construction/engineering-smallest-2.json', import.meta.url)));
  engine.add(sample);
  const first = engine.getCollection(); first.facts = groupFacts(first.facts);
  engine.add(sample);
  const repeated = engine.getCollection(); repeated.facts = groupFacts(repeated.facts);
  assert.equal(repeated.facts.length, 4);
  assert.ok(repeated.facts.every(fact => fact.occurrenceCount === 2));
  for (const view of ['references', 'all', 'facts']) {
    const options = {view, includeLiterals: view === 'all'};
    const original = createGraph(first, first.facts, options);
    const duplicate = createGraph(repeated, repeated.facts, options);
    assert.deepEqual(duplicate, original, view);
    assert.equal(computeLayout(duplicate).routes.size, original.edges.length);
  }
});
