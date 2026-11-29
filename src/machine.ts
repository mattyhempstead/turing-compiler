import { BLANK, LEFT, RIGHT, negative, positive } from './compiler.ts';
import type { Machine } from './compiler.ts';
import { blockBits } from './binary.ts';

export type Frame = {
  state: number; steps: number; head: number; read: number; first: number;
  input: number; positiveReturnCells: number; negativeReturnCells: number;
  cells: number[]; symbolCounts: number[]; halted: boolean; output: number | null; trace: { step: number; state: number; read: number; head: number }[];
  blocks?: { first: number; codes: number[]; rewriting?: number };
};

export class Simulator {
  machine: Machine;
  readonly input: number;
  state: number;
  steps = 0;
  head = 0;
  tape = new Map<number, number>();
  counts: number[];
  // Output observation only. Neither decoded counts nor blocks select a transition.
  private positiveBlocks = 0;
  private negativeBlocks = 0;
  trace: Frame['trace'] = [];
  traceCursor = 0;

  constructor(machine: Machine, input: number) {
    if (!Number.isSafeInteger(input) || Math.abs(input) > 100_000) {
      throw new Error('Enter an integer between −100,000 and 100,000 for the interactive tape.');
    }
    this.machine = machine;
    this.input = input;
    this.state = machine.start;
    this.counts = Array(machine.alphabet.length).fill(0);
    this.counts[BLANK] = Infinity;
    const unit = input < 0 ? negative(machine.input) : positive(machine.input);
    const seed = (code: number) => machine.binary
      ? Array.from(blockBits(code, machine.binary.width), Number) : [code];
    let address = 0;
    const append = (symbols: number[]) => {
      for (const symbol of symbols) {
        if (symbol !== BLANK) { this.tape.set(address, symbol); this.counts[symbol]++; }
        address++;
      }
    };
    append(seed(LEFT));
    const units = seed(unit);
    for (let i = 0; i < Math.abs(input); i++) append(units);
    append(seed(RIGHT));
  }
  get halted() { return this.state === this.machine.halt; }
  read(position: number) { return this.tape.get(position) ?? BLANK; }
  private readBlock(block: number, width: number) {
    let code = 0;
    for (let i = 0; i < width; i++) code = code * 2 + this.read(block * width + i);
    return code;
  }
  step() {
    if (this.halted) return;
    const read = this.read(this.head);
    const rule = this.machine.states[this.state].rules[read];
    if (!rule) throw new Error(`Undefined transition at q${this.state} on ${this.machine.alphabet[read]}.`);
    this.trace[this.traceCursor] = { step: this.steps + 1, state: this.state, read, head: this.head };
    this.traceCursor = (this.traceCursor + 1) % 40;
    const [write, move, next] = rule;
    if (write !== read) {
      const binary = this.machine.binary;
      if (binary) {
        const block = Math.floor(this.head / binary.width);
        const before = this.readBlock(block, binary.width);
        const offset = this.head - block * binary.width;
        const after = before + (write - read) * 2 ** (binary.width - 1 - offset);
        const pos = positive(this.machine.output), neg = negative(this.machine.output);
        this.positiveBlocks += Number(after === pos) - Number(before === pos);
        this.negativeBlocks += Number(after === neg) - Number(before === neg);
      }
      if (write === BLANK) this.tape.delete(this.head);
      else this.tape.set(this.head, write);
      this.counts[read]--; this.counts[write]++;
    }
    this.head += move;
    this.state = next;
    this.steps++;
  }
  frame(radius = 5): Frame {
    const first = this.head - radius;
    const pos = positive(this.machine.output), neg = negative(this.machine.output);
    let positiveReturnCells = this.counts[pos], negativeReturnCells = this.counts[neg];
    let blocks: Frame['blocks'];
    if (this.machine.binary) {
      const { width } = this.machine.binary;
      const start = Math.floor(first / width), end = Math.floor((this.head + radius) / width);
      const codes = Array.from({ length: end - start + 1 }, (_, i) => this.readBlock(start + i, width));
      const rewriting = this.machine.states[this.state].writingBlock ? Math.floor(this.head / width) : undefined;
      const partial = rewriting === undefined ? undefined : codes[rewriting - start];
      positiveReturnCells = this.positiveBlocks - Number(partial === pos);
      negativeReturnCells = this.negativeBlocks - Number(partial === neg);
      blocks = { first: start, codes, rewriting };
    }
    return { state: this.state, head: this.head, steps: this.steps, first, read: this.read(this.head),
      input: this.input, positiveReturnCells, negativeReturnCells, symbolCounts: this.counts.slice(), blocks,
      cells: Array.from({ length: 2 * radius + 1 }, (_, i) => this.read(first + i)), halted: this.halted,
      output: this.halted ? positiveReturnCells - negativeReturnCells : null,
      trace: this.trace.slice(this.traceCursor).concat(this.trace.slice(0, this.traceCursor)).reverse() };
  }
}

export function exportMachine(m: Machine) {
  const encoded = (id: number) => m.binary ? blockBits(id, m.binary.width) : m.alphabet[id];
  const argument = m.registers[m.input].name;
  const inputUnit = encoded(positive(m.input)), negativeUnit = encoded(negative(m.input));
  const returnUnit = encoded(positive(m.output)), negativeReturn = encoded(negative(m.output));
  return {
    model: 'deterministic single-tape Turing machine', blank: m.alphabet[BLANK],
    alphabet: m.alphabet, start: 'q' + m.start, halt: 'q' + m.halt, initialHead: 0,
    encoding: {
      input: `At address 0 write ${encoded(LEFT)}, then |n| copies of ${inputUnit} for positive n or ${negativeUnit} for negative n, then ${encoded(RIGHT)}. All other cells are blank.`,
      output: `On halt, count ${m.binary ? 'aligned blocks' : 'cells'} equal to ${returnUnit} minus those equal to ${negativeReturn}.`,
      ...(m.binary && { blockWidth: m.binary.width, blockOrigin: 0, bitOrder: 'most significant first',
        boundaries: { left: encoded(LEFT), right: encoded(RIGHT) }, parameter: argument,
        blocks: m.binary.symbols.map((symbol, id) => ({ bits: encoded(id), symbol })) }),
      registers: m.registers.map((r, i) => ({ name: r.name, internal: r.internal, positive: encoded(positive(i)), negative: encoded(negative(i)) }))
    },
    // Each tuple is an ordinary transition; no register operations are needed to run it.
    columns: ['state', 'read', 'write', 'move', 'next'],
    transitions: m.states.flatMap((state, i) => state.rules.flatMap((rule, read) => rule
      ? [['q' + i, m.alphabet[read], m.alphabet[rule[0]], ['L', 'S', 'R'][rule[1] + 1], 'q' + rule[2]]] : []))
  };
}
