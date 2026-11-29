import type { Machine } from './compiler.ts';
import { registerForSymbol } from './compiler.ts';
import { blockSymbol, displaySymbol, publicCell, unitSymbol } from './inspect.ts';
import { blockBits } from './binary.ts';
import type { Frame } from './machine.ts';
import { setupCellInspection } from './tape-inspection.ts';

// An odd window has one middle cell in both follow and manual views.
const windows = [2049, 1025, 513, 257, 129, 65, 41, 25, 17, 11, 7, 5];
const number = new Intl.NumberFormat();
const position = (n: number) => number.format(n).replace('-', '−');
const workColors = ['#d6ad82', '#a4bdde', '#bed38f', '#d6a3a6'];

function ink(m: Machine, id: number) {
  if (m.binary) return '#9bcbb4';
  if (id <= 2) return '#e2e9d5';
  if (id <= 4) return '#efc575';
  const register = registerForSymbol(id);
  return workColors[register % workColors.length];
}

function makeCell() {
  const cell = document.createElement('div');
  cell.className = 'cell';
  cell.setAttribute('role', 'listitem');
  cell.innerHTML = '<span class="cell-index"></span><span class="cell-face"><b class="cell-code"></b><span class="cell-label"></span></span>';
  return { cell, index: cell.children[0], code: cell.querySelector('.cell-code')!, label: cell.querySelector('.cell-label')! };
}

export function setupTapeView(root: HTMLElement, requestWindow: (radius: number, center: number | null) => void) {
  const get = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const viewport = get('.tape-viewport');
  const grid = get('#tape');
  const strip = get('#block-strip');
  const canvas = get<HTMLCanvasElement>('#tape-overview');
  const ctx = canvas.getContext('2d');
  const zoom = get<HTMLInputElement>('#tape-zoom');
  const zoomIn = get<HTMLButtonElement>('#zoom-in');
  const zoomOut = get<HTMLButtonElement>('#zoom-out');
  const auto = get<HTMLButtonElement>('#zoom-auto');
  const countLabel = get('#visible-cells'), firstLabel = get('#tape-first');
  const lastLabel = get('#tape-last'), headLabel = get('#head-position');
  const marker = get('#head-marker');
  const left = get<HTMLButtonElement>('#pan-left'), right = get<HTMLButtonElement>('#pan-right');
  const follow = get<HTMLButtonElement>('#follow-head'), showIO = get<HTMLButtonElement>('#show-io');
  let cells: ReturnType<typeof makeCell>[] = [];
  let width = viewport.clientWidth;
  let level = -1, automatic = true;
  let machine: Machine | undefined, frame: Frame | undefined;
  let anchor: 'head' | 'io' | number = 'head';
  const radius = () => (windows[level] - 1) / 2;
  const viewCenter = () => anchor === 'head' ? null : anchor === 'io' ? radius() : anchor;
  function setAnchor(next: typeof anchor) {
    if (anchor === next) return;
    anchor = next;
    follow.setAttribute('aria-pressed', String(anchor === 'head'));
    requestWindow(radius(), viewCenter());
  }
  function panBy(distance: number) {
    if (frame) setAnchor((viewCenter() ?? frame.head) + distance);
  }
  const inspectCell = setupCellInspection(viewport, setAnchor, panBy);
  left.onclick = () => panBy(-radius());
  right.onclick = () => panBy(radius());
  follow.onclick = () => { if (frame) setAnchor(anchor === 'head' ? frame.head : 'head'); };
  // Put @0 at the left edge so the full visible width can show the number.
  showIO.onclick = () => setAnchor('io');
  zoom.max = String(windows.length - 1);

  function drawCells(count: number, first: number) {
    if (cells.length !== count) {
      cells = Array.from({ length: count }, makeCell);
      cells.forEach(({ cell }, i) => { cell.dataset.slot = String(i); });
      grid.replaceChildren(...cells.map(c => c.cell));
      grid.style.gridTemplateColumns = 'repeat(' + count + ', minmax(0, 1fr))';
    }
    cells.forEach(({ cell, index, code, label }, i) => {
      const id = frame?.cells[i];
      const pos = first + i;
      const data = machine && frame && id !== undefined ? pos >= 0 ? publicCell(frame.io, pos, id)
        : machine.binary ? displaySymbol(machine, id) : unitSymbol(machine, id) : undefined;
      const active = frame?.head === pos;
      const address = '@' + position(pos);
      const contents = data ? (machine?.binary ? ', bit ' : ', code ') + id + ', ' + data.label : ', unloaded';
      cell.className = 'cell' + (active ? ' active' : '');
      cell.dataset.kind = data?.kind ?? 'blank';
      cell.setAttribute('aria-label', 'Cell ' + address + contents + (active ? ', under head' : ''));
      index.textContent = address;
      code.textContent = id === undefined ? '—' : String(id);
      label.textContent = data?.label ?? '';
    });
  }

  function drawGroups(m: Machine, f: Frame) {
    const width = m.binary!.width, blocks = f.blocks!;
    const first = f.first, end = first + f.cells.length;
    strip.style.gridTemplateColumns = grid.style.gridTemplateColumns;
    const groups: { start: number; stop: number; label: string; kind: string }[] = [];
    blocks.codes.forEach((code, i) => {
      const block = blocks.first + i, start = block * width;
      const { kind, label } = blockSymbol(m, code, block === blocks.rewriting);
      groups.push({ start, stop: start + width, kind, label: blockBits(code, width) + ' · ' + label });
    });
    for (let pos = Math.max(first, 0); pos < end; pos++) {
      const { label, kind } = publicCell(f.io, pos, f.cells[pos - first]);
      const previous = groups.at(-1);
      if (previous && previous.label === label) previous.stop++;
      else groups.push({ start: pos, stop: pos + 1, label, kind });
    }
    if (strip.children.length !== groups.length) strip.replaceChildren(...groups.map(() => document.createElement('span')));
    groups.forEach(({ start, stop, kind, label }, i) => {
      const item = strip.children[i] as HTMLElement;
      item.style.gridColumn = 'span ' + (Math.min(stop, end) - Math.max(start, first));
      item.classList.toggle('continues-left', start < first);
      item.classList.toggle('continues-right', stop > end);
      item.dataset.kind = kind;
      item.textContent = label;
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
      while (i < values.length && values[i] === id && first + i !== 0) i++;
      if (id !== 0 && machine && frame) {
        context.fillStyle = first + start < 0 ? ink(machine, id)
          : frame.io.phase === 'output' || frame.io.phase === 'returning' ? '#c7b1e4' : '#86c5b6';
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
      if (x > 23 && x < width - 23) context.fillText('@' + position(n), x, top - 9);
      context.fillRect(x, top - 5, 1, 5);
    }
    if (frame) {
      const headWidth = Math.max(2, pitch - 1);
      const headSlot = frame.head - first;
      if (headSlot >= 0 && headSlot < count) {
        context.fillStyle = '#cef187';
        context.fillRect((headSlot + 0.5) * pitch - headWidth / 2, top, headWidth, band);
      }
      if (machine && pitch >= String(machine.alphabet.length - 1).length * 8 + 6) {
        context.font = '500 13px "IBM Plex Mono", monospace';
        values.forEach((id, i) => {
          context.fillStyle = id === 0 && i !== headSlot ? '#bfcdba' : '#203329';
          context.fillText(String(id), (i + 0.5) * pitch, top + band / 2 + 5);
        });
      }
    }
  }

  function draw() {
    const count = windows[level];
    for (const button of [left, right, follow, showIO]) button.disabled = !frame;
    // A run can publish an older window while a pan or zoom request is in flight.
    const first = (viewCenter() ?? frame?.head ?? 0) - radius(), last = first + count - 1;
    if (!width || (frame && (frame.cells.length !== count || frame.first !== first))) return;
    const offscreen = frame && (frame.head < first ? 'left' : frame.head > last ? 'right' : '');
    const headText = frame ? 'Head @' + position(frame.head) + ' · reads ' + (machine?.binary ? 'bit ' : 'code ') + frame.read +
      (offscreen ? ' · offscreen ' + offscreen : '') : 'Head —';
    marker.hidden = !frame || !!offscreen;
    if (frame && !offscreen) marker.style.left = (frame.head - first + 0.5) * 100 / count + '%';
    countLabel.textContent = number.format(count) + ' cells';
    firstLabel.textContent = '@' + position(first);
    lastLabel.textContent = '@' + position(last);
    headLabel.textContent = headText;
    const overview = width / count < 31 && !!ctx;
    grid.hidden = overview;
    canvas.hidden = !overview;
    const grouped = !!machine?.binary && !!frame?.blocks && !overview;
    viewport.classList.toggle('grouped', grouped);
    strip.hidden = !grouped;
    if (overview && ctx) {
      drawOverview(ctx, count, first);
      canvas.setAttribute('aria-label', 'Tape overview from cell ' + first + ' to ' + last + '. ' + headText);
    } else {
      drawCells(count, first);
      if (machine?.binary && frame?.blocks) drawGroups(machine, frame);
    }
    inspectCell(machine, frame);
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
    if (changed) requestWindow(radius(), viewCenter());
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
