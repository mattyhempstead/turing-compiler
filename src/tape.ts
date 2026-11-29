import type { Machine } from './compiler.ts';
import { displaySymbol } from './inspect.ts';
import type { Frame } from './machine.ts';

// Odd window sizes put the read/write head exactly in the middle at every scale.
const windows = [2049, 1025, 513, 257, 129, 65, 41, 25, 17, 11, 7, 5];
const number = new Intl.NumberFormat();
const position = (n: number) => number.format(n).replace('-', '−');
const unitColors = ['#86bbae', '#beabd9', '#d6ad82', '#a4bdde', '#bed38f', '#d6a3a6'];

function ink(id: number) {
  if (id <= 2) return '#e2e9d5';
  if (id <= 4) return '#efc575';
  return unitColors[Math.floor((id - 5) / 2) % unitColors.length];
}

function makeCell() {
  const cell = document.createElement('div');
  cell.className = 'cell';
  cell.setAttribute('role', 'listitem');
  cell.innerHTML = '<span class="cell-index"></span><span class="cell-face"><span class="cell-symbol"></span><span class="cell-register"></span></span>';
  return { cell, index: cell.children[0], glyph: cell.querySelector('.cell-symbol')!, register: cell.querySelector('.cell-register')! };
}

export function setupTapeView(root: HTMLElement, requestRadius: (radius: number) => void) {
  const get = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const viewport = get('.tape-viewport');
  const grid = get('#tape');
  const canvas = get<HTMLCanvasElement>('#tape-overview');
  const ctx = canvas.getContext('2d');
  const zoom = get<HTMLInputElement>('#tape-zoom');
  const zoomIn = get<HTMLButtonElement>('#zoom-in');
  const zoomOut = get<HTMLButtonElement>('#zoom-out');
  const auto = get<HTMLButtonElement>('#zoom-auto');
  const countLabel = get('#visible-cells'), firstLabel = get('#tape-first');
  const lastLabel = get('#tape-last'), headLabel = get('#head-position');
  let cells: ReturnType<typeof makeCell>[] = [];
  let width = viewport.clientWidth;
  let level = -1, automatic = true;
  let machine: Machine | undefined, frame: Frame | undefined;
  zoom.max = String(windows.length - 1);

  function label(id: number) {
    return machine ? displaySymbol(machine, id) : { glyph: '□', name: '' };
  }

  function drawCells(count: number, first: number) {
    if (cells.length !== count) {
      cells = Array.from({ length: count }, makeCell);
      grid.replaceChildren(...cells.map(c => c.cell));
      grid.style.gridTemplateColumns = 'repeat(' + count + ', minmax(0, 1fr))';
    }
    cells.forEach(({ cell, index, glyph, register }, i) => {
      const id = frame?.cells[i] ?? 0;
      const data = label(id);
      const active = frame?.head === first + i;
      const description = 'Cell ' + position(first + i) + ', ' + data.glyph + (data.name ? ' ' + data.name : '') + (active ? ', under head' : '');
      cell.className = 'cell' + (id === 0 ? ' blank' : '') + (active ? ' active' : '');
      cell.setAttribute('aria-label', description);
      cell.title = description;
      index.textContent = position(first + i);
      glyph.textContent = data.glyph;
      register.textContent = data.name;
      register.toggleAttribute('hidden', !data.name);
    });
  }

  function drawOverview(context: CanvasRenderingContext2D, count: number, first: number) {
    const height = canvas.clientHeight, ratio = window.devicePixelRatio || 1;
    const w = Math.round(width * ratio), h = Math.round(height * ratio);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    context.setTransform(w / width, 0, 0, h / height, 0, 0);
    context.clearRect(0, 0, width, height);
    const pitch = width / count, top = 25, band = height - top;
    context.fillStyle = '#354437';
    context.fillRect(0, top, width, band);

    // Wide windows draw one band per run of identical symbols, even when individual cells are subpixel.
    const values = frame?.cells ?? [];
    for (let i = 0; i < values.length;) {
      const start = i, id = values[i++];
      while (i < values.length && values[i] === id) i++;
      if (id !== 0) {
        context.fillStyle = ink(id);
        context.fillRect(start * pitch, top, Math.max(1 / ratio, (i - start) * pitch), band);
      }
    }
    if (pitch >= 5) {
      context.fillStyle = '#1e2a23';
      for (let i = 1; i < count; i++) context.fillRect(i * pitch, top, 1, band);
    }
    // Absolute, evenly spaced ticks stay readable as the head moves.
    const target = 80 / pitch;
    const base = 10 ** Math.floor(Math.log10(target));
    const stride = base * [1, 2, 5, 10].find(n => base * n >= target)!;
    context.font = '11px "IBM Plex Mono", monospace';
    context.textAlign = 'center';
    context.fillStyle = '#b5c5b0';
    for (let n = Math.ceil(first / stride) * stride; n < first + count; n += stride) {
      const x = (n - first + 0.5) * pitch;
      if (x > 23 && x < width - 23) context.fillText(position(n), x, top - 9);
      context.fillRect(x, top - 5, 1, 5);
    }
    if (frame) {
      const headWidth = Math.max(2, pitch - 1);
      context.fillStyle = '#cef187';
      context.fillRect((width - headWidth) / 2, top, headWidth, band);
    }
  }

  function draw() {
    const count = windows[level];
    // An older worker frame may arrive while a wider tape window is on its way.
    if (!width || (frame && frame.cells.length !== count)) return;
    const first = frame?.first ?? -Math.floor(count / 2), last = first + count - 1;
    const head = frame?.head ?? 0, read = label(frame?.read ?? 0);
    const headText = 'Head @ ' + position(head) + (frame ? ' · ' + read.glyph + (read.name ? ' ' + read.name : '') : '');
    countLabel.textContent = number.format(count) + ' cells';
    firstLabel.textContent = position(first);
    lastLabel.textContent = position(last);
    headLabel.textContent = headText;
    const overview = width / count < 31 && !!ctx;
    grid.hidden = overview;
    canvas.hidden = !overview;
    if (overview && ctx) {
      drawOverview(ctx, count, first);
      canvas.setAttribute('aria-label', 'Tape overview from cell ' + first + ' to ' + last + '. ' + headText);
    } else {
      drawCells(count, first);
    }
  }

  function choose(next: number, useAuto: boolean) {
    automatic = useAuto;
    const changed = level !== next;
    level = next;
    const count = windows[level];
    zoom.value = String(level);
    zoom.setAttribute('aria-valuetext', number.format(count) + ' visible cells');
    zoomOut.disabled = level === 0;
    zoomIn.disabled = level === windows.length - 1;
    if (changed) requestRadius((count - 1) / 2);
    draw();
  }
  function fit() {
    const next = windows.findIndex(count => width / count >= 42);
    choose(next < 0 ? windows.length - 1 : next, true);
  }
  zoom.oninput = () => choose(Number(zoom.value), false);
  zoomOut.onclick = () => choose(level - 1, false);
  zoomIn.onclick = () => choose(level + 1, false);
  auto.onclick = fit;
  canvas.onpointermove = event => {
    if (!frame || frame.cells.length !== windows[level]) return;
    const i = Math.floor(event.offsetX / width * frame.cells.length);
    if (i < 0 || i >= frame.cells.length) return;
    const data = label(frame.cells[i]);
    canvas.title = 'Cell ' + position(frame.first + i) + ' · ' + data.glyph + (data.name ? ' ' + data.name : '');
  };
  fit();
  new ResizeObserver(([entry]) => {
    width = entry.contentRect.width;
    if (automatic) fit();
    else draw();
  }).observe(viewport);
  return (nextMachine?: Machine, nextFrame?: Frame) => {
    machine = nextMachine;
    frame = nextFrame;
    draw();
  };
}
