import { BLANK, FIRST_PRIVATE, negative, positive } from './compiler.ts';
import type { Machine } from './compiler.ts';
import { blockBits } from './binary.ts';
import { SIGN, DIVIDER, TALLY } from './unary.ts';

export type TapeIO = {
  phase: 'input' | 'working' | 'returning' | 'output';
  sign: number; divider: number; bits: number[]; tally: number; contiguous: boolean;
};
export type Frame = {
  state: number; steps: number; head: number; read: number; first: number;
  input: number; io: TapeIO;
  cells: number[]; symbolCounts: number[]; halted: boolean; output: number | null; trace: { step: number; state: number; read: number; head: number }[];
  blocks?: { first: number; codes: number[]; rewriting?: number };
};

export class Simulator {
  machine: Machine;
  readonly input: number;
  state: number;
  steps = 0;
  head = SIGN;
  tape = new Map<number, number>();
  counts: number[];
  // These observers keep frames cheap even for long tallies. Only rules change the tape.
  private tally: number;
  private runs: number;
  private returning = false;
  trace: Frame['trace'] = [];
  traceCursor = 0;

  constructor(machine: Machine, input: number) {
    if (!Number.isSafeInteger(input) || Math.abs(input) > 100_000) {
      throw new Error('Enter an integer between −100,000 and 100,000 for the interactive tape.');
    }
    this.machine = machine;
    this.input = input;
    this.state = machine.start;
    this.tally = Math.abs(input);
    this.runs = Number(this.tally > 0);
    this.counts = Array(machine.alphabet.length).fill(0);
    this.counts[BLANK] = Infinity;
    this.counts[1] = this.tally + Number(input < 0);
    if (input < 0) this.tape.set(SIGN, 1);
    for (let i = 0; i < this.tally; i++) this.tape.set(TALLY + i, 1);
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
      if (this.head >= TALLY) {
        const delta = write - read;
        const left = this.head > TALLY ? this.read(this.head - 1) : 0;
        this.runs += delta * (1 - left - this.read(this.head + 1));
        this.tally += delta;
      }
      if (write === BLANK) this.tape.delete(this.head);
      else this.tape.set(this.head, write);
      this.counts[read]--; this.counts[write]++;
    }
    this.head += move;
    this.state = next;
    this.returning ||= next === this.machine.returnStart;
    this.steps++;
  }
  frame(radius = 5, center = this.head): Frame {
    const first = center - radius;
    let blocks: Frame['blocks'];
    if (this.machine.binary) {
      const { width } = this.machine.binary;
      const start = Math.floor(first / width), end = Math.min(-1, Math.floor((center + radius) / width));
      const codes = Array.from({ length: Math.max(0, end - start + 1) }, (_, i) => this.readBlock(start + i, width));
      const rewriting = this.machine.states[this.state].writingBlock ? Math.floor(this.head / width) : undefined;
      blocks = { first: start, codes, rewriting };
    }
    const sign = this.read(SIGN);
    const io: TapeIO = { sign, divider: this.read(DIVIDER), tally: this.tally,
      bits: Array.from({ length: 12 }, (_, i) => this.read(TALLY + i)),
      contiguous: this.runs === 0 || (this.runs === 1 && this.read(TALLY) === 1),
      phase: this.halted ? 'output' : this.steps === 0 ? 'input' : this.returning ? 'returning' : 'working' };
    return { state: this.state, head: this.head, steps: this.steps, first, read: this.read(this.head),
      input: this.input, io, symbolCounts: this.counts.slice(), blocks,
      cells: Array.from({ length: 2 * radius + 1 }, (_, i) => this.read(first + i)), halted: this.halted,
      output: this.halted ? (sign ? -this.tally : this.tally) : null,
      trace: this.trace.slice(this.traceCursor).concat(this.trace.slice(0, this.traceCursor)).reverse() };
  }
}

export function exportMachine(m: Machine) {
  const encoded = (id: number) => m.binary ? blockBits(id, m.binary.width) : m.alphabet[id];
  return {
    model: 'deterministic single-tape Turing machine', blank: m.alphabet[BLANK],
    alphabet: m.alphabet, start: 'q' + m.start, halt: 'q' + m.halt, initialHead: SIGN,
    encoding: {
      format: 'signed-unary', parameter: m.registers[m.input].name,
      signAddress: SIGN, negativeSign: '1', nonnegativeSign: '0', dividerAddress: DIVIDER, dividerSymbol: '0',
      magnitudeStart: TALLY, tallySymbol: '1', terminator: '0', haltHead: SIGN,
      input: 'At @0 write the sign (1 for negative, 0 otherwise). Leave @1 blank. From @2 write |n| consecutive ones. Every other cell starts blank.',
      output: 'At halt read the same cells that held the input. Count consecutive ones from @2 to the first zero and apply the sign at @0. All later cells are blank. For zero, @0 and @2 are both 0.',
      workspace: { addresses: 'negative', origin: -(m.binary?.width ?? 1),
        registers: m.registers.slice(FIRST_PRIVATE).map((r, i) => ({ name: r.name, internal: r.internal,
          positive: encoded(positive(i + FIRST_PRIVATE)), negative: encoded(negative(i + FIRST_PRIVATE)) })),
        ...(m.binary && { blockWidth: m.binary.width, bitOrder: 'most significant first',
          blocks: m.binary.symbols.map((symbol, id) => ({ bits: encoded(id), symbol })) }) }
    },
    columns: ['state', 'read', 'write', 'move', 'next'],
    transitions: m.states.flatMap((state, i) => state.rules.flatMap((rule, read) => rule
      ? [['q' + i, m.alphabet[read], m.alphabet[rule[0]], ['L', 'S', 'R'][rule[1] + 1], 'q' + rule[2]]] : []))
  };
}
