import {formatValue, factFieldKey, matchesFactFilters, tableColumnEntries, statementEntries, factsForSelection} from './engine.js';

export function createUI(host, {onViewChange = () => {}, onExpandChange = () => {}} = {}) {
  const filterMenu = (id, label, description = '') => `
    <details id="${id}" class="filter-menu">
      <summary><span>${label}</span><span class="filter-summary">All</span></summary>
      <div class="filter-popover">
        ${description ? '<p>' + description + '</p>' : ''}
        <div class="filter-actions"><button type="button" data-filter-action="all">All</button><button type="button" data-filter-action="none">None</button></div>
        <div class="filter-options" role="group" aria-label="${label}"></div>
      </div>
    </details>`;
  host.innerHTML = `
    <header class="header">
      <div class="brand">TN <span>/ Workbench</span></div>
    </header>
    <main>
      <section class="sources-bar" aria-label="Data sources">
        <strong>Sources</strong>
        <div id="datasets">No datasets loaded</div>
        <div class="actions">
          <button id="sample" type="button">Load sample</button>
          <button id="add-data" class="primary" type="button">Add data</button>
          <input id="files" type="file" accept=".json,.tn,application/json" multiple hidden>
        </div>
      </section>

      <section class="toolbar" aria-label="Views and filters">
        <div class="tabs" role="tablist" aria-label="View">
          <button id="network-tab" class="active" role="tab" aria-selected="true" aria-controls="network" type="button">Network</button>
          <button id="table-tab" role="tab" aria-selected="false" aria-controls="table" tabindex="-1" type="button">Table</button>
        </div>
        <input id="query" type="search" placeholder="Search facts…" aria-label="Search facts">
        ${filterMenu('property', 'Properties')}
        ${filterMenu('tag', 'Tags')}
        ${filterMenu('references', 'References')}
        <button id="reset" type="button">Reset filters</button>
      </section>

      <section class="workspace" aria-label="Workbench">
        <div class="primary-view">
          <div class="graph-header" aria-hidden="true"></div>
          <div class="network-tools">
            <button id="fit" type="button">Fit view</button>
            <button id="expand-graph" type="button" aria-pressed="false" aria-controls="network">Expand</button>
            <button id="export-graph" type="button">Export</button>
          </div>

          <div id="network" class="view-panel" role="tabpanel" aria-labelledby="network-tab">
            <div class="empty-state"><strong>No network to display</strong><p>Your network will appear here.</p></div>
          </div>
          <div id="table" class="view-panel" role="tabpanel" aria-labelledby="table-tab" hidden>
            <div class="table-filter-tools"></div>
            <table>
              <thead><tr><th scope="col">Subject</th><th scope="col">Property</th><th scope="col">Value</th><th scope="col">Tags</th><th scope="col">Dataset</th></tr></thead>
              <tbody><tr><td colspan="5" class="empty-table">No facts to display.</td></tr></tbody>
            </table>
            <div class="pagination"><button type="button" disabled>Previous</button><button type="button" disabled>Next</button><span>Page 1 of 1 · 0 facts</span></div>
          </div>
          <footer><span id="counts">0 / 0 statements · 0 subjects · 0 properties · 0 values</span></footer>
        </div>
        <aside class="sidebar" aria-label="Workbench options">
          <div class="sidebar-selector">
            <select id="network-view" aria-label="Network view">
              <option value="references">Reference connectivity</option>
              <option value="all" selected>All values</option>
              <option value="facts">Fact graph</option>
              <option value="facts-references">Fact graph + references</option>
            </select>
            <button id="layout-toggle" type="button" aria-label="Layout and appearance" title="Layout and appearance" aria-pressed="false" aria-controls="layout-panel"><span aria-hidden="true">&#9881;</span></button>
          </div>
          <div class="sidebar-inspection-selector">
            <select id="sidebar-view" aria-label="Side panel view">
              <option value="inspector" selected>Inspector</option>
              <option value="statements">Statements</option>
            </select>
          </div>
          <div class="sidebar-content">
            <section id="statements-panel" aria-label="Statements" hidden>
              <div id="statements"></div>
              <div id="statement-modes" class="statement-modes" role="group" aria-label="Statement display">
                <button type="button" data-field="" aria-pressed="true">All</button>
                <button type="button" data-field="subject" aria-pressed="false">Subject</button>
                <button type="button" data-field="property" aria-pressed="false">Property</button>
                <button type="button" data-field="value" aria-pressed="false">Value</button>
              </div>
            </section>
            <section id="inspector-panel" aria-label="Inspector">
              <p id="inspection-hint">Click a node, label, or edge to inspect. Ctrl-click adds or removes selections.</p>
              <div id="inspector"></div>
            </section>
          <section id="layout-panel" class="layout-panel" aria-label="Layout" hidden>
            <div class="layout-scroll">
            <h2>Layout &amp; appearance</h2><p id="layout-summary">Sugiyama · top to bottom</p>
            <form id="layout-form">
              <div class="layout-grid">
                <label>Layout<select id="layout"><option value="sugiyama">Sugiyama — layered</option><option value="zherebko">Zherebko — linear</option></select></label>
                <label>Direction<select id="direction"><option value="TB">Top to bottom</option><option value="LR">Left to right</option></select></label>
                <label>Node separation<input id="node-gap" type="number" required min="0" max="300" value="45" step="5"></label>
                <label>Rank separation<input id="rank-gap" type="number" required min="0" max="300" value="70" step="5"></label>
              </div>
              <label class="check-option"><input id="auto-rank-gap" type="checkbox" checked> Automatic rank separation</label>
              <p id="rank-gap-status" class="option-help">Adjusts layered spacing to the graph and available space.</p>
              <fieldset id="sugiyama-options"><legend>Sugiyama stages</legend>
                <div class="layout-grid">
                  <label>Layering<select id="layering"><option value="simplex">Simplex — shorter edges</option><option value="longest-path">Longest path — fewer ranks</option><option value="topological">Topological — one node per rank</option></select></label>
                  <label>Crossing reduction<select id="decross"><option value="two-layer">Two-layer heuristic</option><option value="dfs">Depth-first — fast</option><option value="optimal">Optimal — small graphs</option></select></label>
                  <label>Coordinates<select id="coord"><option value="simplex">Simplex — straighter edges</option><option value="greedy" selected>Greedy — fast</option><option value="quadratic">Quadratic</option><option value="topological" disabled>Topological</option></select></label>
                  <label>Crossing passes<input id="passes" type="number" required min="1" max="48" value="24"></label>
                </div>
                <label class="check-option" id="longest-option"><input id="longest-top-down" type="checkbox" checked> Place longest-path ranks from the top</label>
              </fieldset>
              <fieldset id="grid-options" hidden disabled><legend>Grid lanes</legend>
                <div class="layout-grid"><label>Lane assignment<select id="lane"><option value="greedy">Greedy — fast</option><option value="optimal">Optimal — small graphs</option></select></label></div>
                <div class="check-options">
                  <label><input id="compressed" type="checkbox" checked> Compress lanes</label>
                  <label><input id="bidirectional" type="checkbox"> Expand lanes both ways</label>
                  <label><input id="lane-top-down" type="checkbox" checked> Assign lanes from the top</label>
                </div>
              </fieldset>
              <fieldset><legend>Drawing</legend><div class="layout-grid">
                <label>Edges<select id="edge-style"><option value="curved">Curved routes</option><option value="routed">Routed segments</option><option value="straight">Direct connections</option></select></label>
                <label>Subject label size<input id="subject-label-size" type="number" required min="7" max="32" value="12"></label>
                <label>Value label size<input id="value-label-size" type="number" required min="7" max="32" value="12"></label>
                <label>Property label size<input id="property-label-size" type="number" required min="7" max="32" value="12"></label>
              </div><label class="check-option"><input id="scale-labels-with-zoom" type="checkbox"> Scale labels with zoom</label></fieldset>
              <fieldset><legend>Export</legend><div class="layout-grid">
                <label>Type<select id="export-type"><option value="svg">SVG</option><option value="tn">TrueNumbers</option></select></label>
                <label>SVG interactivity<select id="svg-interactivity"><option value="static">Static</option><option value="interactive" selected>Interactive</option><option value="js-interactive">JS interactive</option></select></label>
              </div></fieldset>
            </form>
            </div>
            <div class="layout-actions"><button id="layout-reset" type="button">Reset layout</button></div>
          </section>
          </div>
        </aside>
      </section>
      <div id="layout-status" role="status" aria-live="polite"></div>
      <div id="notice" role="status"></div>
      <div id="error" role="alert" hidden></div>
    </main>
  `;

  const get = id => host.querySelector('#' + id);
  const controls = Object.fromEntries([
    'sample', 'add-data', 'files', 'datasets', 'query', 'property', 'tag', 'references',
    'reset', 'layout', 'network-view', 'fit', 'expand-graph', 'export-graph', 'network', 'table',
    'counts', 'notice', 'error', 'inspector', 'inspection-hint',
    'sidebar-view', 'layout-toggle', 'statements', 'statement-modes',
    'layout-panel', 'layout-form', 'layout-summary', 'layout-status', 'layout-reset',
    'direction', 'layering', 'decross', 'coord', 'passes', 'node-gap', 'rank-gap', 'auto-rank-gap', 'rank-gap-status',
    'sugiyama-options', 'grid-options', 'longest-option', 'longest-top-down',
    'lane', 'compressed', 'bidirectional', 'lane-top-down', 'edge-style', 'subject-label-size', 'value-label-size', 'property-label-size', 'scale-labels-with-zoom',
    'export-type', 'svg-interactivity',
  ].map(id => [id, get(id)]));

  function setView(view) {
    if (view !== 'network' && host.classList.contains('graph-expanded')) setExpanded(false);
    const network = view === 'network';
    get('network').hidden = !network;
    get('table').hidden = network;
    host.querySelector('.network-tools').hidden = !network;
    host.querySelector('.graph-header').hidden = !network;
    for (const name of ['network', 'table']) {
      const tab = get(name + '-tab');
      const active = name === view;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    }
    onViewChange(view);
  }

  let scrollTop = 0;
  function setExpanded(expanded) {
    if (expanded === host.classList.contains('graph-expanded')) return;
    if (expanded) scrollTop = window.scrollY;
    host.classList.toggle('graph-expanded', expanded);
    document.documentElement.classList.toggle('graph-expanded-active', expanded);
    controls['expand-graph'].textContent = expanded ? 'Collapse' : 'Expand';
    controls['expand-graph'].setAttribute('aria-pressed', String(expanded));
    for (const name of ['property', 'tag', 'references']) controls[name].open = false;
    if (!expanded) window.scrollTo(0, scrollTop);
    onExpandChange(expanded);
  }
  controls['expand-graph'].addEventListener('click', () => setExpanded(!host.classList.contains('graph-expanded')));

  for (const name of ['network', 'table']) {
    const tab = get(name + '-tab');
    tab.addEventListener('click', () => setView(name));
    tab.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 'network' : event.key === 'End' ? 'table' : name === 'network' ? 'table' : 'network';
      setView(next);
      get(next + '-tab').focus();
    });
  }
  function setSidebar(view) {
    if (view !== 'layout') controls['sidebar-view'].value = view;
    controls['layout-toggle'].setAttribute('aria-pressed', String(view === 'layout'));
    for (const name of ['inspector', 'layout', 'statements']) {
      get(name + '-panel').hidden = name !== view;
    }
  }
  controls['sidebar-view'].addEventListener('change', () => setSidebar(controls['sidebar-view'].value));
  controls['layout-toggle'].addEventListener('click', () => {
    setSidebar(controls['layout-toggle'].getAttribute('aria-pressed') === 'true'
      ? controls['sidebar-view'].value : 'layout');
  });

  controls['add-data'].addEventListener('click', () => controls.files.click());
  controls.reset.addEventListener('click', () => {
    controls.query.value = '';
  });
  const menus = ['property', 'tag', 'references'].map(name => controls[name]);
  for (const menu of menus) menu.addEventListener('toggle', () => {
    if (menu.open) for (const other of menus) if (other !== menu) other.open = false;
  });
  document.addEventListener('click', event => {
    for (const menu of menus) if (!event.composedPath().includes(menu)) menu.open = false;
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (host.classList.contains('graph-expanded')) {
      setExpanded(false);
      controls['expand-graph'].focus();
      event.preventDefault();
      return;
    }
    for (const menu of menus) if (menu.open) {
      menu.open = false;
      menu.querySelector('summary').focus();
      event.preventDefault();
    }
  });

  function updateLayoutFields() {
    const sugiyama = controls.layout.value === 'sugiyama';
    const grid = controls.layout.value === 'grid';
    controls['sugiyama-options'].hidden = !sugiyama;
    controls['sugiyama-options'].disabled = !sugiyama;
    controls['grid-options'].hidden = !grid;
    controls['grid-options'].disabled = !grid;
    controls['auto-rank-gap'].disabled = !sugiyama;
    controls['rank-gap'].disabled = sugiyama && controls['auto-rank-gap'].checked;
    const topological = controls.layering.value === 'topological';
    controls.coord.querySelector('[value="topological"]').disabled = !topological;
    if (topological) controls.coord.value = 'topological';
    else if (controls.coord.value === 'topological') controls.coord.value = 'greedy';
    controls.coord.disabled = topological;
    controls.passes.disabled = controls.decross.value !== 'two-layer';
    controls['longest-option'].hidden = controls.layering.value !== 'longest-path';
    const greedy = controls.lane.value === 'greedy';
    controls.bidirectional.disabled = !greedy;
    controls['lane-top-down'].disabled = !greedy;
  }
  for (const name of ['layout', 'layering', 'decross', 'lane']) controls[name].addEventListener('change', updateLayoutFields);
  updateLayoutFields();
  return {...controls, setView, setSidebar, setExpanded, updateLayoutFields};
}

export function renderSources(host, sources, onRemove) {
  host.replaceChildren();
  if (!sources.length) host.textContent = 'No datasets loaded';
  for (const source of sources) {
    const item = document.createElement('span');
    item.className = 'source';
    item.append(document.createTextNode(source.name + ' · ' + source.facts));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', 'Remove ' + source.name);
    remove.addEventListener('click', () => onRemove(source.id));
    item.append(remove);
    host.append(item);
  }
}

export function renderFilterOptions(menu, values, selected) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  const options = menu.querySelector('.filter-options');
  const focused = options.contains(document.activeElement) ? document.activeElement.value : null;
  options.replaceChildren();
  menu.querySelector('.filter-summary').textContent = selected === null ? 'All' : selected.size ? selected.size + ' selected' : 'None';
  menu.querySelector('summary').classList.toggle('filtered', selected !== null);
  for (const [value, count] of [...counts].sort(([a], [b]) => a.localeCompare(b))) {
    const label = document.createElement('label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = value;
    checkbox.checked = selected === null || selected.has(value);
    const text = document.createElement('span');
    text.textContent = value;
    const number = document.createElement('small');
    number.textContent = count;
    label.append(checkbox, text, number);
    options.append(label);
    if (value === focused) checkbox.focus();
  }
  if (!counts.size) {
    const empty = document.createElement('p');
    empty.textContent = 'No available choices.';
    options.append(empty);
  }
}

export function renderTable(host, facts, {page = 0, selection = [], onSelect, onPage,
  filters = {subject: null, property: null, value: null, tag: null}, onFilter, onClearFilters, onClearField,
  tableField = null, onColumn}) {
  const tools = host.querySelector('.table-filter-tools');
  tools.replaceChildren();
  const hint = document.createElement('p');
  hint.textContent = 'Click a column header to list its unique entries. Click entries to filter; Ctrl-click adds or removes choices. Dimmed rows do not match.';
  tools.append(hint);
  const chips = document.createElement('div');
  chips.className = 'table-filter-chips';
  const names = {subject: 'Subject', property: 'Property', value: 'Value', tag: 'Tag'};
  function filterButton(field, key, label) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'table-filter-cell';
    button.textContent = label;
    button.setAttribute('aria-pressed', String(Boolean(filters[field]?.has(key))));
    button.title = 'Filter by ' + field + '; Ctrl-click to select multiple';
    button.addEventListener('click', event => {
      event.stopPropagation();
      onFilter(field, key, event.ctrlKey || event.metaKey);
    });
    button.addEventListener('keydown', event => event.stopPropagation());
    return button;
  }
  for (const field of ['subject', 'property', 'value', 'tag']) {
    if (filters[field]?.size === 0) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.textContent = names[field] + ': None ×';
      chip.setAttribute('aria-label', 'Clear ' + names[field] + ' filter');
      chip.addEventListener('click', () => onClearField(field));
      chips.append(chip);
    }
    for (const key of filters[field] ?? []) {
      const fact = field === 'value' ? facts.find(fact => factFieldKey(fact, field) === key) : null;
      const label = field === 'value' ? (fact ? formatValue(fact.value) : JSON.parse(key).slice(1, 3).join(' ')) : key;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.textContent = names[field] + ': ' + label + ' ×';
      chip.setAttribute('aria-label', 'Remove ' + names[field] + ' filter: ' + label);
      chip.addEventListener('click', () => onFilter(field, key, true));
      chips.append(chip);
    }
  }
  if (chips.childElementCount) {
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.textContent = 'Clear filters';
    clear.className = 'clear-table-selections';
    clear.addEventListener('click', onClearFilters);
    chips.append(clear);
  }
  tools.append(chips);
  const head = host.querySelector('thead');
  head.replaceChildren();
  const header = head.insertRow();
  function columnButton(field) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'table-column-button';
    button.textContent = names[field];
    button.setAttribute('aria-pressed', String(tableField === field));
    button.title = 'Show unique ' + field + ' entries';
    button.addEventListener('click', () => onColumn(tableField === field ? null : field));
    return button;
  }
  if (tableField) {
    const title = document.createElement('th');
    title.colSpan = 2;
    title.className = 'table-column-navigation';
    const all = document.createElement('button');
    all.type = 'button';
    all.className = 'table-column-button';
    all.textContent = 'All facts';
    all.addEventListener('click', () => onColumn(null));
    title.append(all);
    for (const field of ['subject', 'property', 'value']) title.append(columnButton(field));
    header.append(title);
  } else {
    for (const field of ['subject', 'property', 'value', 'tags', 'dataset']) {
      const title = document.createElement('th');
      title.scope = 'col';
      if (field in names) title.append(columnButton(field));
      else title.textContent = field === 'tags' ? 'Tags' : 'Dataset';
      header.append(title);
    }
  }
  const entries = tableField ? tableColumnEntries(facts, tableField) : facts;
  const pageSize = 100;
  const pages = Math.max(1, Math.ceil(entries.length / pageSize));
  page = Math.min(page, pages - 1);
  const body = host.querySelector('tbody');
  body.replaceChildren();
  if (!facts.length) {
    const cell = body.insertRow().insertCell();
    cell.colSpan = tableField ? 2 : 5;
    cell.className = 'empty-table';
    cell.textContent = 'No facts to display.';
  }
  if (tableField) {
    const matchingKeys = new Set(facts.filter(fact => matchesFactFilters(fact, filters)).map(fact => factFieldKey(fact, tableField)));
    for (const entry of entries.slice(page * pageSize, (page + 1) * pageSize)) {
      const row = body.insertRow();
      row.classList.toggle('filtered-out', !matchingKeys.has(entry.key));
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'table-filter-cell';
      button.textContent = entry.label;
      button.setAttribute('aria-pressed', String(Boolean(filters[tableField]?.has(entry.key))));
      button.addEventListener('click', event => onFilter(tableField, entry.key, event.ctrlKey || event.metaKey));
      row.insertCell().append(button);
      const count = row.insertCell();
      count.className = 'column-entry-count';
      count.textContent = entry.count + (entry.count === 1 ? ' fact' : ' facts');
    }
  }
  for (const fact of (tableField ? [] : facts.slice(page * pageSize, (page + 1) * pageSize))) {
    const row = body.insertRow();
    row.tabIndex = 0;
    const selected = selection.some(item => fact.id === item.factId || Boolean(item.subjectId && [fact.subjectId, fact.targetId].includes(item.subjectId)));
    row.classList.toggle('selected', selected);
    row.setAttribute('aria-selected', String(selected));
    row.classList.toggle('filtered-out', !matchesFactFilters(fact, filters));
    for (const field of ['subject', 'property', 'value']) {
      const cell = row.insertCell();
      const key = factFieldKey(fact, field);
      cell.append(filterButton(field, key, field === 'value' ? formatValue(fact.value) : fact[field]));
    }
    const tags = row.insertCell();
    for (const tag of fact.tags) tags.append(filterButton('tag', tag, tag));
    row.insertCell().textContent = fact.sourceName;
    row.addEventListener('click', event => onSelect(fact.id, event.ctrlKey || event.metaKey));
    row.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onSelect(fact.id, event.ctrlKey || event.metaKey);
      }
    });
  }
  const nav = host.querySelector('.pagination');
  nav.replaceChildren();
  for (const [label, delta] of [['Previous', -1], ['Next', 1]]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.disabled = page + delta < 0 || page + delta >= pages;
    button.addEventListener('click', () => onPage(page + delta));
    nav.append(button);
  }
  nav.append(document.createTextNode('Page ' + (page + 1) + ' of ' + pages + ' · ' + (tableField
    ? entries.length + ' unique ' + ({subject: 'subjects', property: 'properties', value: 'values'})[tableField]
    : facts.filter(fact => matchesFactFilters(fact, filters)).length + ' / ' + facts.length + ' matching facts')));
}

export function renderInspector(host, fact) {
  host.replaceChildren();
  if (!fact) return;
  const table = document.createElement('table');
  table.className = 'inspection-details';
  table.setAttribute('aria-label', 'Selected fact details');
  const body = table.createTBody();
  for (const [label, value] of [
    ['Subject', fact.subject], ['Property', fact.property], ['Value', formatValue(fact.value)],
    ['Value type', fact.value.type], ['Tags', fact.tags.join(', ') || 'None'],
    ['Occurrences', fact.occurrenceCount ?? 1],
    ['Source', fact.occurrences ? [...new Set(fact.occurrences.map(item => item.sourceName))].join(', ') : fact.sourceName], ['Source ID', fact.sourceId],
    ['Original fact ID', fact.originalId], ['Original subject ID', fact.subject_id],
    ['Original statement', fact.statement ?? 'Not supplied'],
  ]) {
    const row = body.insertRow();
    const title = document.createElement('th');
    title.scope = 'row';
    title.textContent = label;
    row.append(title);
    row.insertCell().textContent = value;
  }
  host.append(table);
}

export function renderSubjectInspector(host, subject, snapshot, onSelect) {
  host.replaceChildren();
  const heading = document.createElement('h3');
  heading.textContent = subject.phrase;
  const incident = snapshot.facts.filter(fact => fact.subjectId === subject.id || fact.targetId === subject.id);
  const summary = document.createElement('p');
  const sources = new Set(subject.contributions.map(item => item.sourceId)).size;
  summary.textContent = incident.length + ' incident facts · ' + sources + ' sources';
  const table = document.createElement('table');
  table.className = 'inspection-facts';
  table.setAttribute('aria-label', 'Facts involving ' + subject.phrase);
  const head = table.createTHead().insertRow();
  for (const label of ['Direction', 'Property', 'Value']) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = label;
    head.append(cell);
  }
  const body = table.createTBody();
  for (const fact of incident) {
    const row = body.insertRow();
    row.tabIndex = 0;
    row.title = 'Inspect fact from ' + fact.sourceName;
    const outgoing = fact.subjectId === subject.id;
    row.insertCell().textContent = outgoing ? 'Outgoing' : 'Incoming';
    const property = row.insertCell();
    property.append(document.createTextNode(fact.property));
    if (!outgoing) {
      const from = document.createElement('small');
      from.textContent = 'from ' + fact.subject;
      property.append(from);
    }
    const value = row.insertCell();
    value.append(document.createTextNode(formatValue(fact.value)));
    const source = document.createElement('small');
    source.textContent = fact.sourceName;
    value.append(source);
    row.addEventListener('click', event => onSelect({factId: fact.id}, event.ctrlKey || event.metaKey));
    row.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onSelect({factId: fact.id}, event.ctrlKey || event.metaKey);
      }
    });
  }
  host.append(heading, summary, table);
}

export function renderSelectionInspector(host, selection, snapshot, {inspectedFactId, onRemove, onClear, onInspect, onBack}) {
  host.replaceChildren();
  const facts = factsForSelection(snapshot.facts, selection);
  const summary = document.createElement('p');
  summary.textContent = selection.length + ' selected · ' + facts.length + ' facts';
  const chips = document.createElement('div');
  chips.className = 'inspection-selection';
  for (const item of selection) {
    const fact = snapshot.facts.find(fact => fact.id === item.factId);
    const subject = snapshot.subjects.find(subject => subject.id === item.subjectId);
    const label = subject ? 'Subject: ' + subject.phrase
      : 'Fact: ' + fact.subject + ' · ' + fact.property + ' · ' + formatValue(fact.value);
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.textContent = label + ' ×';
    chip.setAttribute('aria-label', 'Remove ' + label);
    chip.addEventListener('click', () => onRemove(item));
    chips.append(chip);
  }
  const clear = document.createElement('button');
  clear.type = 'button';
  clear.textContent = 'Clear selection';
  clear.className = 'clear-inspection-selection';
  clear.addEventListener('click', onClear);
  chips.append(clear);
  host.append(summary, chips);
  if (inspectedFactId) {
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'inspection-back';
    back.textContent = 'Back to selection';
    back.addEventListener('click', onBack);
    const details = document.createElement('div');
    renderInspector(details, snapshot.facts.find(fact => fact.id === inspectedFactId));
    host.append(back, details);
    return;
  }
  const table = document.createElement('table');
  table.className = 'inspection-facts';
  table.setAttribute('aria-label', 'Facts involving the selection');
  const head = table.createTHead().insertRow();
  for (const label of ['Subject', 'Property', 'Value']) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = label;
    head.append(cell);
  }
  const body = table.createTBody();
  for (const fact of facts) {
    const row = body.insertRow();
    row.tabIndex = 0;
    row.title = 'Inspect fact';
    for (const value of [fact.subject, fact.property, formatValue(fact.value)]) row.insertCell().textContent = value;
    row.addEventListener('click', event => onInspect(fact.id, event.ctrlKey || event.metaKey));
    row.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onInspect(fact.id, event.ctrlKey || event.metaKey);
      }
    });
  }
  if (!facts.length) {
    const cell = body.insertRow().insertCell();
    cell.colSpan = 3;
    cell.textContent = 'No facts involve these subjects.';
  }
  host.append(table);
}

export function renderStatements(host, facts, {selection = [], fields = [], onSelect}) {
  const focusedId = host.contains(document.activeElement) ? document.activeElement.dataset?.statementKey : null;
  host.replaceChildren();
  if (!facts.length) {
    const empty = document.createElement('p');
    empty.textContent = 'No statements to display.';
    host.append(empty);
    return;
  }
  const table = document.createElement('table');
  table.className = 'statement-list';
  table.setAttribute('aria-label', fields.length ? 'Statements by ' + fields.join(', ') : 'Raw Statements');
  const body = table.createTBody();
  const selectedIds = new Set(factsForSelection(facts, selection).map(fact => fact.id));
  const entries = statementEntries(facts, fields);
  for (const entry of entries) {
    const ids = entry.facts.map(fact => fact.id);
    const selectedCount = ids.filter(id => selectedIds.has(id)).length;
    const row = body.insertRow();
    row.tabIndex = 0;
    row.dataset.statementKey = entry.key;
    row.title = 'Select associated statements; Ctrl-click to add or remove from selection';
    row.classList.toggle('selected', selectedCount === ids.length);
    row.classList.toggle('partially-selected', selectedCount > 0 && selectedCount < ids.length);
    row.setAttribute('aria-selected', String(selectedCount === ids.length));
    row.addEventListener('click', event => onSelect(ids, event.ctrlKey || event.metaKey));
    row.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onSelect(ids, event.ctrlKey || event.metaKey);
      }
    });
    const cell = row.insertCell();
    cell.append(document.createTextNode(entry.label));
    if (fields.length) {
      const count = document.createElement('small');
      count.className = 'statement-entry-count';
      count.textContent = ids.length + (ids.length === 1 ? ' statement' : ' statements') +
        (selectedCount > 0 && selectedCount < ids.length ? ' · ' + selectedCount + ' selected' : '');
      cell.append(count);
    } else if (entry.facts[0].occurrenceCount > 1) {
      const fact = entry.facts[0];
      const count = document.createElement('span');
      count.className = 'occurrence-count';
      count.textContent = ' (' + fact.occurrenceCount + ')';
      count.title = fact.occurrenceCount + ' imported occurrences';
      cell.append(count);
    }
  }
  host.append(table);
  if (focusedId) for (const row of body.rows) {
    if (row.dataset.statementKey === focusedId) row.focus({preventScroll: true});
  }
}
