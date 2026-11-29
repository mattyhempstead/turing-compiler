import type { Machine, Rule } from './compiler.ts';
import { registerForSymbol } from './compiler.ts';
import type { Frame, TapeIO } from './machine.ts';
import { blockBits } from './binary.ts';
import { SIGN, DIVIDER, TALLY } from './unary.ts';

export type Tab = 'diagram' | 'table' | 'trace';
export const rulesPerPage = 25;
type RulePosition = { state: number; read: number };
export const escape = (s: string) => s.replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]!);
const dir = ['Left', 'Stay', 'Right'];
const moveLetter = ['L', 'S', 'R'];
const specialSymbols = [
  { label: 'blank', kind: 'blank', meaning: 'Blank cell. It holds no units.' },
  { label: 'origin', kind: 'boundary', meaning: 'Workspace boundary nearest the I/O field.' },
  { label: 'end', kind: 'boundary', meaning: 'Far end of the workspace. It moves left as the machine makes room.' },
  { label: 'mark+', kind: 'mark', meaning: 'A positive unit marked while the machine copies it.' },
  { label: 'mark−', kind: 'mark', meaning: 'A negative unit marked while the machine copies it.' }
];
const bits = [
  { label: 'blank bit', kind: 'blank', meaning: 'Blank cells hold 0. At @0 it means zero or positive. At @1 it is the divider. From @2 the first zero tells you to stop counting.' },
  { label: 'set bit', kind: 'bit', meaning: 'At @0 it means negative. From @2, count each 1 once. At negative addresses it is part of a workspace block.' }
];
export function displaySymbol(m: Machine, id: number) {
  if (m.binary) return bits[id];
  if (id === 1) return { label: 'one / origin', kind: 'bit', meaning: 'At @0 it means negative. From @2, count each 1 once. In the workspace it marks the origin.' };
  if (id === 0) return { ...bits[0], label: 'blank' };
  return unitSymbol(m, id);
}
export function publicCell(io: TapeIO, address: number, id: number) {
  const kind = io.phase === 'output' || io.phase === 'returning' ? 'return' : 'input';
  if (address === SIGN) return { kind, label: id ? 'sign −' : 'sign +',
    meaning: 'Read the sign here. A 1 means negative and a 0 means zero or positive. Start counting at @2.' };
  if (address === DIVIDER) return { kind: 'boundary', label: 'divider', meaning: 'Skip this fixed zero between the sign and the number of ones. Start counting at @2.' };
  if (id) return { kind, label: 'count 1', meaning: io.contiguous
    ? 'Count this cell once. It is number ' + (address - TALLY + 1) + ' in a row of ' + io.tally + '.'
    : 'A stored 1. The machine is copying these cells and will close the temporary gap.' };
  if (io.contiguous && address === TALLY + io.tally) return { kind: 'boundary', label: 'end', meaning: 'Stop counting here. This is the first zero after the row of ones.' };
  if (!io.contiguous && address <= TALLY + io.tally) return { kind: 'mark', label: 'copy gap', meaning: 'The machine moves this zero through the row to remember which ones it has copied.' };
  return { kind: 'blank', label: 'blank', meaning: 'Unused space beyond the number.' };
}
export function unitSymbol(m: Machine, id: number) {
  if (id < specialSymbols.length) return specialSymbols[id];
  const unit = id - specialSymbols.length;
  const reg = m.registers[registerForSymbol(id)];
  const name = reg.internal ? '[' + reg.name + ']' : reg.name;
  const sign = unit % 2 === 0 ? '+1' : '−1';
  const kind = reg.internal ? 'temporary' : 'local';
  const target = reg.internal ? name + ', temporary storage used while the program runs' : 'the program variable ' + name;
  return { label: sign + ' ' + name, kind, meaning: 'Contributes ' + sign + ' to ' + target + '.' };
}

export function blockSymbol(m: Machine, code: number, rewriting: boolean) {
  if (rewriting) return { label: 'writing…', kind: 'mark', meaning: 'The head is rewriting this block. Its meaning is available when the write finishes.' };
  if (m.binary && code >= m.binary.symbols.length) return { label: 'unused', kind: 'blank', meaning: 'This bit pattern has no assigned program meaning.' };
  return unitSymbol(m, code);
}

export function blockRows(m: Machine) {
  if (!m.binary) return '';
  const { width, symbols } = m.binary;
  return symbols.map((_, code) => {
    const s = unitSymbol(m, code);
    return '<tr><th scope="row">' + blockBits(code, width) + '</th><td><code class="alphabet-label" data-kind="' +
      s.kind + '">' + escape(s.label) + '</code></td><td>' + code + '</td></tr>';
  }).join('');
}

function symbol(m: Machine, id: number) {
  const s = displaySymbol(m, id);
  const label = m.binary ? '' : ' <small>' + escape(s.label) + '</small>';
  return '<span class="rule-symbol" title="' + escape(s.meaning) + '"><b>' + id + '</b>' + label + '</span>';
}

export function alphabetRows(m: Machine) {
  return m.alphabet.map((raw, code) => {
    const s = displaySymbol(m, code);
    return '<tr><th scope="row">' + code + '</th><td><code class="alphabet-label" data-kind="' + s.kind + '">' + escape(s.label) +
      '</code> <small>JSON <code>' + escape(raw) + '</code></small><span>' + escape(s.meaning) +
      '</span></td><td class="symbol-count">—</td></tr>';
  }).join('');
}

export function nextTransition(m: Machine, f: Frame) {
  if (f.halted) return 'The machine has halted in q' + f.state + '.';
  const rule = m.states[f.state].rules[f.read];
  if (!rule) return 'There is no rule for q' + f.state + ' reading code ' + f.read + '.';
  const [write, move, next] = rule;
  const unit = m.binary ? 'bit ' : 'code ';
  return 'In q' + f.state + ', read ' + unit + f.read + ' → write ' + unit + write + ', ' +
    ['move left', 'stay in place', 'move right'][move + 1] + ', enter q' + next + '.';
}
function edgeCodes(read: number, rule: Rule) {
  return read + ' → ' + rule[0] + ', ' + moveLetter[rule[1] + 1];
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
    return edgeCodes(selected, r) + (reads.length > 1 ? ' +' + (reads.length - 1) : '');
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
    edges += edge(`M${leftX + 26} 93 H${cx - 36}`, edgeCodes(read, m.states[previous].rules[read]!), incomingLabelX, 83);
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
  const unit = m.binary ? 'bit' : 'code';
  if (tab === 'trace') {
    if (!f.trace.length) return empty('Step or run the machine to see its recent transitions.');
    return table(['Step', 'State', 'Read ' + unit, 'Write ' + unit, 'Move', 'Next state'], f.trace.map(t => {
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
  return rows.length ? table(['State', 'Read ' + unit, 'Write ' + unit, 'Move', 'Next state'], rows) : empty('The machine halts in this state.');
}
