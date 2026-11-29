import type { Machine } from './compiler.ts';
import type { Frame } from './machine.ts';
import { displaySymbol } from './inspect.ts';

export function setupCellInspection(viewport: HTMLElement) {
  const surface = viewport.parentElement!;
  const cursor = viewport.querySelector<HTMLElement>('#cell-cursor')!;
  const tip = surface.querySelector<HTMLElement>('#cell-tip')!;
  const address = tip.querySelector<HTMLElement>('#tip-position')!;
  const symbol = tip.querySelector<HTMLElement>('#tip-symbol')!;
  const label = tip.querySelector<HTMLElement>('#tip-label')!;
  const raw = tip.querySelector<HTMLElement>('#tip-raw')!;
  const meaning = tip.querySelector<HTMLElement>('#tip-meaning')!;
  const announce = document.getElementById('cell-announcement')!;
  const instructions = viewport.getAttribute('aria-describedby')!;
  let machine: Machine | undefined, frame: Frame | undefined;
  let hoverFraction: number | undefined, selectedPosition: number | undefined;

  function show(readAloud = false) {
    const count = frame?.cells.length ?? 0;
    const pos = hoverFraction !== undefined && frame ? frame.first + Math.floor(hoverFraction * count) : selectedPosition;
    if (!machine || !frame || pos === undefined || pos < frame.first || pos >= frame.first + count) {
      if (!tip.hidden) {
        tip.hidden = cursor.hidden = true;
        announce.textContent = '';
        viewport.setAttribute('aria-describedby', instructions);
      }
      return;
    }
    const i = pos - frame.first, id = frame.cells[i];
    const cell = displaySymbol(machine, id);
    const x = (i + 0.5) * 100 / count + '%';
    cursor.style.left = x;
    cursor.style.width = 'max(3px, ' + 100 / count + '%)';
    tip.style.setProperty('--cell-x', x);
    address.textContent = 'Address @' + pos.toLocaleString().replace('-', '−') + (pos === frame.head ? ' · under head' : '');
    symbol.textContent = 'Code ' + id;
    symbol.dataset.kind = cell.kind;
    label.textContent = cell.label;
    raw.textContent = 'JSON ' + machine.alphabet[id];
    meaning.textContent = cell.meaning;
    if (tip.hidden) {
      tip.hidden = cursor.hidden = false;
      viewport.setAttribute('aria-describedby', instructions + ' cell-tip');
    }
    if (readAloud) announce.textContent = address.textContent + '. ' + symbol.textContent + '. ' + cell.label + '. ' + cell.meaning;
  }

  function clear() {
    hoverFraction = selectedPosition = undefined;
    show();
  }
  function slot(event: MouseEvent) {
    const cell = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-slot]') : null;
    if (cell) return Number(cell.dataset.slot);
    const rect = viewport.getBoundingClientRect();
    const count = frame!.cells.length;
    return Math.max(0, Math.min(count - 1, Math.floor((event.clientX - rect.left) / rect.width * count)));
  }
  viewport.onpointermove = event => {
    if (event.pointerType === 'touch' || !frame) return;
    const index = slot(event);
    if (frame.first + index === selectedPosition) return;
    hoverFraction = (index + 0.5) / frame.cells.length;
    selectedPosition = undefined;
    show();
  };
  surface.onpointerleave = () => {
    hoverFraction = undefined;
    show();
  };
  viewport.onclick = event => {
    if (!frame) return;
    const position = frame.first + slot(event);
    hoverFraction = undefined;
    selectedPosition = selectedPosition === position ? undefined : position;
    show(true);
  };
  viewport.onfocus = () => {
    if (frame && viewport.matches(':focus-visible')) {
      selectedPosition = frame.head;
      show(true);
    }
  };
  viewport.onblur = clear;
  viewport.onkeydown = event => {
    if (!frame || !['ArrowLeft', 'ArrowRight', 'Home'].includes(event.key)) return;
    event.preventDefault();
    const pos = selectedPosition ?? frame.head;
    const next = event.key === 'Home' ? frame.head : pos + (event.key === 'ArrowRight' ? 1 : -1);
    selectedPosition = Math.max(frame.first, Math.min(frame.first + frame.cells.length - 1, next));
    hoverFraction = undefined;
    show(true);
  };
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !tip.hidden) clear(); });
  document.addEventListener('pointerdown', event => {
    if (!tip.hidden && event.target instanceof Node && !surface.contains(event.target)) clear();
  });

  return (nextMachine?: Machine, nextFrame?: Frame) => {
    if (machine !== nextMachine || frame?.input !== nextFrame?.input) hoverFraction = selectedPosition = undefined;
    machine = nextMachine;
    frame = nextFrame;
    show();
  };
}
