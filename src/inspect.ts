import type { Machine, Rule } from './compiler.ts';
import type { Frame } from './machine.ts';

export type Tab = 'diagram' | 'table' | 'trace';
export const rulesPerPage = 25;
type RulePosition = { state: number; read: number };
export const escape = (s: string) => s.replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]!);
const dir = ['Left', 'Stay', 'Right'];
export function displaySymbol(m: Machine, id: number) {
  if (id < 5) return { glyph: ['□', '⊢', '⊣', '·', '·'][id], name: ['', '', '', 'mark+', 'mark−'][id],
    kind: id === 0 ? 'blank' : id < 3 ? 'boundary' : 'mark' };
  const index = Math.floor((id - 5) / 2), reg = m.registers[index];
  return { glyph: (id - 5) % 2 === 0 ? '1' : '−1', name: reg.internal ? '[' + reg.name + ']' : reg.name,
    kind: index === m.input ? 'input' : index === m.output ? 'return' : reg.internal ? 'temporary' : 'local' };
}

export function cellMeaning(m: Machine, id: number) {
  const { glyph, name, kind } = displaySymbol(m, id);
  switch (kind) {
    case 'blank': return 'Blank cell. It holds no units.';
    case 'boundary': return id === 1 ? 'Left boundary of working storage. The head starts here.'
      : 'Right boundary of working storage. It moves as the machine makes room.';
    case 'mark': return 'A ' + (id === 3 ? 'positive' : 'negative') + ' unit marked while the machine copies it.';
    case 'input': return 'Contributes ' + glyph + ' to ' + name + ', the input parameter.';
    case 'return': return 'Contributes ' + glyph + ' to the value returned at halt.';
    case 'temporary': return 'Contributes ' + glyph + ' to ' + name + ', temporary storage used while the program runs.';
    default: return 'Contributes ' + glyph + ' to the program variable ' + name + '.';
  }
}
function symbol(m: Machine, id: number) {
  const { glyph, name } = displaySymbol(m, id);
  return escape(name ? glyph + ' ' + name : glyph);
}
function table(headers: string[], rows: { data: (number | string)[]; current?: boolean }[]) {
  return '<table class="rules"><thead><tr>' + headers.map(h => '<th scope="col">' + h + '</th>').join('') +
    '</tr></thead><tbody>' + rows.map(r => '<tr' + (r.current ? ' class="active-rule"' : '') + '>' +
      r.data.map(c => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
}
const empty = (message: string) => '<div class="empty">' + message + '</div>';

export function inspectorIndex(m: Machine) {
  const incoming: Map<number, number>[] = m.states.map(() => new Map());
  const pages: RulePosition[] = [];
  let count = 0;
  m.states.forEach((s, from) => s.rules.forEach((r, read) => {
    if (!r) return;
    if (count % rulesPerPage === 0) pages.push({ state: from, read });
    count++;
    if (r[2] !== from && !incoming[r[2]].has(from)) incoming[r[2]].set(from, read);
  }));
  return { incoming, pages };
}

export function pageRules(m: Machine, start?: RulePosition) {
  const result: RulePosition[] = [];
  if (!start) return result;
  for (let state = start.state; state < m.states.length; state++) {
    const rules = m.states[state].rules;
    for (let read = state === start.state ? start.read : 0; read < rules.length; read++) {
      if (rules[read]) result.push({ state, read });
      if (result.length === rulesPerPage) return result;
    }
  }
  return result;
}

function graph(m: Machine, frame: Frame, focus: number, incoming: Map<number, number>[], compact: boolean) {
  const s = m.states[focus];
  const node = (id: number, x: number, y: number, radius: number) =>
    `<g class="node ${id === frame.state ? 'current' : ''}" data-state="${id}" role="button" tabindex="0" aria-label="Inspect q${id}, ${escape(m.states[id].label)}">
      ${id === frame.state ? `<circle class="ring" cx="${x}" cy="${y}" r="${radius + 5}"/>` : ''}
      <circle cx="${x}" cy="${y}" r="${radius}"/><text class="node-id" x="${x}" y="${y + 5}" text-anchor="middle">q${id}</text>
      <text class="node-name" x="${x}" y="${y + radius + 20}" text-anchor="middle">${escape(m.states[id].label)}</text></g>`;
  const edge = (path: string, label: string, x: number, y: number) =>
    `<path class="edge" d="${path}" marker-end="url(#arrow)"/><text class="edge-label" x="${x}" y="${y}" text-anchor="middle">${label}</text>`;
  const exits = new Map<number, number[]>();
  s.rules.forEach((r, read) => { if (r) { const reads = exits.get(r[2]) ?? []; reads.push(read); exits.set(r[2], reads); } });
  function edgeLabel(reads: number[]) {
    const selected = focus === frame.state && reads.includes(frame.read) ? frame.read : reads[0];
    const r = s.rules[selected]!;
    return symbol(m, selected) + ' / ' + ['L', 'S', 'R'][r[1] + 1] + (reads.length > 1 ? ' +' + (reads.length - 1) : '');
  }
  const highlighted = focus === frame.state ? s.rules[frame.read]?.[2] : undefined;
  const ordered = [...exits.keys()].filter(id => id !== focus).sort((a,b) => Number(b === highlighted) - Number(a === highlighted));
  let edges = '', nodes = '';
  const width = compact ? 380 : 720, cx = compact ? 186 : 350, cy = 93;
  const leftX = compact ? 54 : 112, rightX = compact ? 316 : 590;
  const incomingLabelX = (leftX + cx) / 2, outgoingLabelX = (cx + rightX) / 2;
  const singleY = ordered.length <= 1;
  // Show one incoming edge and at most two outgoing neighbors; the table exposes every rule.
  const lastEntry = frame.trace.find(t => t.state !== focus && m.states[t.state].rules[t.read]?.[2] === focus);
  const previous = lastEntry?.state ?? incoming[focus].keys().next().value;
  if (previous !== undefined) {
    nodes += node(previous, leftX, cy, 24);
    const read = lastEntry?.read ?? incoming[focus].get(previous)!;
    edges += edge(`M${leftX + 26} 93 H${cx - 36}`, symbol(m, read), incomingLabelX, 83);
  } else if (focus === m.start) {
    nodes += `<circle class="origin" cx="${leftX}" cy="93" r="5"/><text class="node-name" x="${leftX}" y="121" text-anchor="middle">Start</text>`;
    edges += edge(`M${leftX + 6} 93 H${cx - 36}`, '', incomingLabelX, 82);
  }
  nodes += node(focus, cx, cy, 28);
  if (exits.has(focus)) edges += edge(`M${cx - 16} 67 C${cx - 40} 13 ${cx + 40} 13 ${cx + 18} 66`, edgeLabel(exits.get(focus)!), cx, 26);
  ordered.slice(0, 2).forEach((to, i) => {
    const y = singleY ? cy : (i === 0 ? 48 : 126);
    edges += edge(`M${cx + 32} 93 C${outgoingLabelX} 93 ${outgoingLabelX} ${y} ${rightX - 29} ${y}`,
      edgeLabel(exits.get(to)!), outgoingLabelX, (cy + y) / 2 - 8);
    nodes += node(to, rightX, y, 24);
  });
  if (ordered.length > 2) nodes += `<text class="node-name" x="12" y="173">+${ordered.length - 2} more in Transitions</text>`;
  return `<svg viewBox="0 0 ${width} 178" class="diagram" role="group" aria-label="States next to q${focus}">
    <defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path fill="#819071" d="M0 1L9 5L0 9z"/></marker></defs>${edges}${nodes}</svg>`;
}

export function inspectorView(m: Machine, f: Frame, tab: Tab, focus: number, index: ReturnType<typeof inspectorIndex>, compact: boolean, page?: number) {
  if (tab === 'diagram') return graph(m, f, focus, index.incoming, compact);
  if (tab === 'trace') {
    if (!f.trace.length) return empty('Step or run the machine to see its recent transitions.');
    return table(['Step', 'State', 'Read', 'Write', 'Move', 'Next state'], f.trace.map(t => {
      const [write, move, next] = m.states[t.state].rules[t.read] as Rule;
      return { data: [t.step, 'q' + t.state, symbol(m, t.read), symbol(m, write), dir[move + 1], 'q' + next] };
    }));
  }
  const positions = page !== undefined ? pageRules(m, index.pages[page])
    : m.states[focus].rules.flatMap((rule, read) => rule ? [{ state: focus, read }] : []);
  const rows = positions.map(({ state, read }) => {
    const [write, move, next] = m.states[state].rules[read]!;
    return { data: ['q' + state, symbol(m, read), symbol(m, write), dir[move + 1], 'q' + next],
      current: state === f.state && read === f.read };
  });
  return rows.length ? table(['State', 'Read', 'Write', 'Move', 'Next state'], rows) : empty('The machine halts in this state.');
}
