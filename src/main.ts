import './style.css';
import { EditorState, StateEffect, StateField } from '@codemirror/state';
import { Decoration, drawSelection, EditorView, keymap, lineNumbers } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { bracketMatching, HighlightStyle, indentOnInput, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { python } from '@codemirror/lang-python';
import { tags } from '@lezer/highlight';
import type { Machine, TapeMode } from './compiler.ts';
import { examples } from './examples.ts';
import { alphabetRows, blockRows, inspectorIndex, inspectorView, nextTransition, rulesPerPage } from './inspect.ts';
import type { Tab } from './inspect.ts';
import { exportMachine } from './machine.ts';
import type { Frame } from './machine.ts';
import { icon } from './icons.ts';
import { setupTapeIO } from './io.ts';
import { setupTapeView } from './tape.ts';
import type { Command, Update } from './worker.ts';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
document.querySelectorAll<HTMLElement>('[data-icon]').forEach(i => i.outerHTML = icon(i.dataset.icon!));
const exampleChoice = el<HTMLSelectElement>('examples'), input = el<HTMLInputElement>('machine-input');
const run = el<HTMLButtonElement>('run'), step = el<HTMLButtonElement>('step'), reset = el<HTMLButtonElement>('reset');
const download = el<HTMLButtonElement>('export'), speed = el<HTMLSelectElement>('speed');
const inspectState = el<HTMLSelectElement>('inspect-state'), inspector = el('inspector-view');
const guide = el<HTMLDialogElement>('guide'), alphabet = el<HTMLDialogElement>('alphabet');
const alphabetBody = el<HTMLTableSectionElement>('alphabet-rows');
const alphabetButtons = document.querySelectorAll<HTMLButtonElement>('[data-open-alphabet]');
el('open-guide').onclick = () => guide.showModal();
el('close-guide').onclick = () => guide.close();
el('close-alphabet').onclick = () => alphabet.close();
for (const button of alphabetButtons) button.onclick = () => {
  if (!machine) return;
  const size = machine.alphabet.length;
  el('alphabet-description').textContent = machine.binary
    ? 'Each cell holds exactly one bit. Zero is the blank symbol. These counts cover the whole tape.'
    : 'Each cell stores one of ' + size + ' codes (0–' + (size - 1) +
      '). The counts show how many cells hold each code across the whole tape. There are always infinitely many blanks.';
  alphabetBody.innerHTML = alphabetRows(machine);
  el('block-key').hidden = !machine.binary;
  if (machine.binary) {
    el('block-description').textContent = 'Starting at @0, every ' + machine.binary.width + ' bits encode one multi-symbol cell. Read each block from left to right.';
    el('block-rows').innerHTML = blockRows(machine);
  }
  alphabet.showModal();
  showSymbolCounts();
  alphabet.scrollTop = 0;
};
for (const dialog of [guide, alphabet]) dialog.addEventListener('click', e => {
  if (e.target !== dialog) return;
  const b = dialog.getBoundingClientRect();
  if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) dialog.close();
});

let machine: Machine | undefined, frame: Frame | undefined;
let index: ReturnType<typeof inspectorIndex> | undefined;
let rulePage = 0, tableScope = 'all', diagramScope = '';
const allStates = new Option('All states', 'all');
const prevRules = el<HTMLButtonElement>('rules-prev'), nextRules = el<HTMLButtonElement>('rules-next');
let version = 0, running = false, loadingExample = false, invalidInput = false;
let mode: TapeMode = 'binary', compileAfterInput = false;
let phase: 'compiling' | 'dirty' | 'ready' | 'error' = 'compiling';
let tab: Tab = 'diagram', draft: { source: string; input: string } | undefined;
let lastInspector = '', lastHighlight = '';
const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const send = (cmd: Command) => worker.postMessage(cmd);
const drawTape = setupTapeView(el('instrument'), radius => send({ type: 'tape-window', radius }));
const drawIO = setupTapeIO(document.querySelector<HTMLElement>('.tape-io')!);

const highlightLine = StateEffect.define<{ n: number; error: boolean }>();
const highlight = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(ranges, tr) {
    if (tr.docChanged) ranges = Decoration.none;
    for (const e of tr.effects) if (e.is(highlightLine)) {
      ranges = e.value.n >= 1 && e.value.n <= tr.state.doc.lines
        ? Decoration.set([Decoration.line({ class: e.value.error ? 'cm-diagnostic' : 'cm-execution' }).range(tr.state.doc.line(e.value.n).from)])
        : Decoration.none;
    }
    return ranges;
  },
  provide: f => EditorView.decorations.from(f)
});
const editor = new EditorView({
  parent: el('editor'),
  state: EditorState.create({ doc: examples[0].source, extensions: [
    lineNumbers(), history(), drawSelection(), indentOnInput(), bracketMatching(), indentUnit.of('    '),
    python(), highlight, EditorState.tabSize.of(4),
    EditorView.contentAttributes.of({ 'aria-label': 'Python source code', spellcheck: 'false', autocapitalize: 'off' }),
    syntaxHighlighting(HighlightStyle.define([
      { tag: tags.keyword, color: '#83418a' }, { tag: tags.number, color: '#98521e' },
      { tag: tags.function(tags.variableName), color: '#206772' }, { tag: tags.operator, color: '#6e476d' },
      { tag: tags.comment, color: '#687665', fontStyle: 'italic' }, { tag: tags.string, color: '#426b40' }
    ])), keymap.of([{ key: 'Mod-Enter', run: () => { compileCurrent(); return true; } }, indentWithTab, ...defaultKeymap, ...historyKeymap]),
    EditorView.updateListener.of(update => {
      if (!update.docChanged || loadingExample) return;
      compileAfterInput = false;
      draft = { source: update.state.doc.toString(), input: input.value };
      if (!exampleChoice.querySelector('option[value="custom"]')) exampleChoice.add(new Option('Custom program', 'custom'));
      exampleChoice.value = 'custom'; el('filename').textContent = 'program.py';
      send({ type: 'pause', version }); version++;
      phase = 'dirty'; lastHighlight = ''; clearMachine(); clearError(); render();
    })
  ] })
});

function mark(n: number, error = false) {
  const key = n + '-' + error;
  if (key === lastHighlight) return;
  lastHighlight = key;
  editor.dispatch({ effects: highlightLine.of({ n, error }) });
}
function clearError() { el('diagnostic').hidden = true; el('diagnostic').textContent = ''; }
function showSymbolCounts() {
  if (!alphabet.open) return;
  for (const row of alphabetBody.rows) {
    const count = frame?.symbolCounts[row.sectionRowIndex];
    const text = count === Infinity ? '∞' : count?.toLocaleString() ?? '—';
    const cell = row.cells[2];
    if (cell.textContent !== text) cell.textContent = text;
  }
}
function showTotals(m?: Machine) {
  el('total-states').textContent = m?.states.length.toLocaleString() ?? '—';
  el('total-transitions').textContent = m?.transitions.toLocaleString() ?? '—';
  el('total-symbols').textContent = m?.alphabet.length.toLocaleString() ?? '—';
  for (const button of alphabetButtons) button.disabled = !m;
  if (!m && alphabet.open) alphabet.close();
  el('machine-stats').textContent = m ? '1 tape · Start q' + m.start + ' · Halt q' + m.halt : 'Deterministic single-tape machine';
  el('tape-hint').textContent = m?.binary
    ? 'Each cell holds one bit. Brackets group ' + m.binary.width + ' bits into a block. Hover or tap a bit to decode it.'
    : mode === 'multi' ? '@ marks the address. The large number is the stored code. Hover or tap a cell for its meaning.'
    : 'Each cell holds one bit. Hover or tap a bit to decode its block.';
}
function showScope() {
  if (tab === 'table') {
    inspectState.prepend(allStates);
    inspectState.value = tableScope;
  } else {
    allStates.remove();
    inspectState.value = diagramScope;
  }
}
function clearMachine() {
  machine = undefined; frame = undefined; running = false; index = undefined;
  rulePage = 0; tableScope = 'all'; diagramScope = '';
  lastInspector = ''; inspectState.replaceChildren(new Option('Follow tape head', ''));
  showTotals(); showScope();
}
function getInput(): number | undefined {
  const raw = input.value.trim();
  const value = Number(raw);
  invalidInput = !/^[+-]?\d+$/.test(raw) || !Number.isSafeInteger(value) || Math.abs(value) > 100_000;
  input.setAttribute('aria-invalid', String(invalidInput));
  el('input-error').hidden = !invalidInput;
  el('input-error').textContent = invalidInput ? 'Enter a whole number from −100,000 to 100,000.' : '';
  return invalidInput ? undefined : value;
}
function compileCurrent() {
  const n = getInput();
  if (n === undefined) { input.focus(); return; }
  compileAfterInput = false;
  version++; clearMachine(); clearError(); phase = 'compiling'; mark(0); render();
  send({ type: 'compile', source: editor.state.doc.toString(), input: n, mode, version });
}
function loadExample() {
  const ex = examples[Number(exampleChoice.value)];
  const source = ex?.source ?? draft?.source ?? examples[0].source;
  input.value = ex ? String(ex.input) : draft?.input ?? '4';
  el('filename').textContent = ex?.file ?? 'program.py';
  loadingExample = true;
  editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: source }, selection: { anchor: 0 } });
  loadingExample = false;
  compileCurrent();
}
for (const [i, ex] of examples.entries()) exampleChoice.add(new Option(ex.name, String(i)));
exampleChoice.onchange = loadExample;
el<HTMLInputElement>('binary-mode').checked = true;
for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="tape-mode"]')) {
  radio.onchange = () => {
    mode = radio.value === 'multi' ? 'multi' : 'binary';
    if (!invalidInput) { compileCurrent(); return; }
    version++; clearMachine(); clearError(); phase = 'dirty'; compileAfterInput = true; render();
  };
}
el('compile').onclick = compileCurrent;
input.oninput = () => {
  const n = getInput();
  frame = undefined;
  running = false;
  if (exampleChoice.value === 'custom' && draft) draft.input = input.value;
  if (n !== undefined && compileAfterInput) { compileCurrent(); return; }
  if (n === undefined) send({ type: 'pause', version });
  else if (phase === 'ready' || phase === 'compiling') send({ type: 'reset', version, input: n });
  render();
};
run.onclick = () => {
  if (!frame || invalidInput) return;
  if (running) send({ type: 'pause', version });
  else {
    if (frame.halted) send({ type: 'reset', input: Number(input.value), version });
    send({ type: 'run', rate: Number(speed.value), version });
  }
};
step.onclick = () => send({ type: 'step', version });
reset.onclick = () => send({ type: 'reset', input: Number(input.value), version });
speed.onchange = () => send({ type: 'speed', rate: Number(speed.value), version });
download.onclick = () => {
  if (!machine) return;
  const blob = new Blob([JSON.stringify(exportMachine(machine), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = el('filename').textContent!.replace(/\.py$/, '') + (machine.binary ? '.binary.tm.json' : '.tm.json');
  a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
};

function drawInspector() {
  el('state-select-wrap').hidden = tab === 'trace';
  el('diagram-key').hidden = tab !== 'diagram';
  inspectState.disabled = !machine;
  const all = tab === 'table' && inspectState.value === 'all';
  el('rule-pager').hidden = !(all && machine);
  if (all && machine && index) {
    const start = rulePage * rulesPerPage;
    const range = (start + 1).toLocaleString() + '–' + Math.min(start + rulesPerPage, machine.transitions).toLocaleString() + ' of ' + machine.transitions.toLocaleString();
    const label = el('rules-range');
    if (label.textContent !== range) label.textContent = range;
    prevRules.disabled = rulePage === 0;
    nextRules.disabled = rulePage + 1 >= index.pages.length;
  }
  const focus = !inspectState.value || all ? frame?.state ?? 0 : Number(inspectState.value);
  const html = machine && frame && index ? inspectorView(machine, frame, tab, focus, index, inspector.clientWidth < 560, all ? rulePage : undefined)
    : '<div class="empty">Compile a program to inspect its machine.</div>';
  if (lastInspector !== html) { inspector.innerHTML = html; lastInspector = html; }
}
function changeTab(value: Tab) {
  tab = value; inspector.scrollTop = 0; inspector.setAttribute('aria-labelledby', 'tab-' + tab);
  showScope();
  document.querySelectorAll<HTMLButtonElement>('[role=tab]').forEach(b => {
    const selected = b.dataset.tab === tab;
    b.setAttribute('aria-selected', String(selected)); b.tabIndex = selected ? 0 : -1;
  });
  drawInspector();
}
const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role=tab]')];
tabs.forEach((b, i) => {
  b.onclick = () => changeTab(b.dataset.tab as Tab);
  b.onkeydown = e => {
    const idx = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i + tabs.length - 1) % tabs.length : -1;
    if (idx >= 0) { e.preventDefault(); tabs[idx].click(); tabs[idx].focus(); }
  };
});
function inspectScope(scope: string) {
  tableScope = scope;
  if (scope !== 'all') diagramScope = scope;
  rulePage = 0;
  inspectState.value = scope;
  inspector.scrollTop = 0;
  drawInspector();
}
inspectState.onchange = () => inspectScope(inspectState.value);
function turnPage(delta: number) {
  if (!index) return;
  rulePage = Math.min(index.pages.length - 1, Math.max(0, rulePage + delta));
  inspector.scrollTop = 0;
  drawInspector();
}
prevRules.onclick = () => turnPage(-1);
nextRules.onclick = () => turnPage(1);
function selectNode(target: EventTarget | null) {
  const node = target instanceof Element ? target.closest<SVGElement>('[data-state]') : null;
  if (node) inspectScope(node.dataset.state!);
}
inspector.onclick = e => selectNode(e.target);
inspector.onkeydown = e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target instanceof Element && e.target.closest('[data-state]')) {
    e.preventDefault();
    selectNode(e.target);
  }
};
new ResizeObserver(() => { if (tab === 'diagram') drawInspector(); }).observe(inspector);

function render() {
  const ready = phase === 'ready' && !!machine && !!frame && !invalidInput;
  const status = invalidInput ? 'Check input' : phase === 'compiling' ? 'Compiling' : phase === 'error' ? 'Error' : phase === 'dirty' ? 'Modified'
    : !frame ? 'Loading input' : frame.halted ? 'Halted' : running ? 'Running' : frame.steps ? 'Paused' : 'Ready';
  const pill = el('status');
  pill.dataset.tone = invalidInput || phase === 'error' ? 'error' : phase === 'dirty' ? 'warning' : running ? 'running' : 'ready';
  if (pill.lastElementChild!.textContent !== status) pill.lastElementChild!.textContent = status;
  run.disabled = !ready; step.disabled = !ready || !!frame?.halted || running; reset.disabled = !ready; download.disabled = !machine;
  const playLabel = running ? 'Pause' : frame?.halted ? 'Replay' : 'Run';
  if (run.dataset.label !== playLabel) {
    run.dataset.label = playLabel; run.innerHTML = icon(running ? 'pause' : 'play') + '<span>' + playLabel + '</span>';
  }
  el('state').textContent = frame ? 'q' + frame.state : '—';
  el('steps').textContent = (frame?.steps ?? 0).toLocaleString();
  const emptyMessage = invalidInput ? 'Enter a valid whole number to load the tape.'
    : phase === 'dirty' || phase === 'error' ? 'Compile the program to see its starting tape.' : 'Preparing the starting tape…';
  const rule = el('next-rule');
  const ruleText = machine && frame ? nextTransition(machine, frame) : '—';
  if (rule.textContent !== ruleText) rule.textContent = ruleText;
  drawIO(machine, frame, emptyMessage);
  if (frame && machine) mark(machine.states[frame.state].line);
  drawTape(machine, frame); drawInspector(); showSymbolCounts();
}
worker.onmessage = ({ data }: MessageEvent<Update>) => {
  if (version !== data.version) return;
  switch (data.type) {
    case 'built':
      machine = data.machine; index = inspectorIndex(machine);
      showTotals(machine);
      const options = document.createDocumentFragment();
      options.append(new Option('Follow tape head', ''));
      for (const [i, state] of machine.states.entries()) options.append(new Option('q' + i + ' · ' + state.label, String(i)));
      inspectState.replaceChildren(options);
      showScope();
      break;
    case 'frame':
      if (invalidInput || data.frame.input !== Number(input.value)) break;
      frame = data.frame; running = data.running; phase = 'ready'; render(); break;
    case 'error':
      clearMachine(); phase = 'error';
      el('diagnostic').hidden = false;
      el('diagnostic').textContent = (data.line ? 'Line ' + data.line + ' · ' : '') + data.message;
      mark(data.line ?? 0, true); render(); break;
  }
};
worker.onerror = e => {
  clearMachine(); phase = 'error'; el('diagnostic').hidden = false;
  el('diagnostic').textContent = e.message || 'The compiler worker could not start. Serve the built files over HTTP.';
  render();
};
compileCurrent();
