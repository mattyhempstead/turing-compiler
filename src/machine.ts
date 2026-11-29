import { BLANK, LEFT, RIGHT, negative, positive } from './compiler.ts';
import type { Machine } from './compiler.ts';

export type Frame = {
  state: number; steps: number; head: number; read: number; first: number;
  input: number; positiveReturnCells: number; negativeReturnCells: number;
  cells: number[]; symbolCounts: number[]; halted: boolean; output: number | null; trace: { step: number; state: number; read: number; head: number }[];
};

export class Simulator {
  machine: Machine;
  readonly input: number;
  state: number;
  steps = 0;
  head = 0;
  tape = new Map<number, number>();
  counts: number[];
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
    this.counts[LEFT] = this.counts[RIGHT] = 1;
    this.tape.set(0, LEFT);
    const unit = input < 0 ? negative(machine.input) : positive(machine.input);
    for (let i = 1; i <= Math.abs(input); i++) this.tape.set(i, unit);
    this.counts[unit] = Math.abs(input);
    this.tape.set(Math.abs(input) + 1, RIGHT);
  }
  get halted() { return this.state === this.machine.halt; }
  read(position: number) { return this.tape.get(position) ?? BLANK; }
  step() {
    if (this.halted) return;
    const read = this.read(this.head);
    const rule = this.machine.states[this.state].rules[read];
    if (!rule) throw new Error(`Undefined transition at q${this.state} on ${this.machine.alphabet[read]}.`);
    this.trace[this.traceCursor] = { step: this.steps + 1, state: this.state, read, head: this.head };
    this.traceCursor = (this.traceCursor + 1) % 40;
    const [write, move, next] = rule;
    if (write !== read) {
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
    const positiveReturnCells = this.counts[positive(this.machine.output)];
    const negativeReturnCells = this.counts[negative(this.machine.output)];
    return { state: this.state, head: this.head, steps: this.steps, first, read: this.read(this.head),
      input: this.input, positiveReturnCells, negativeReturnCells, symbolCounts: this.counts.slice(),
      cells: Array.from({ length: 2 * radius + 1 }, (_, i) => this.read(first + i)), halted: this.halted,
      output: this.halted ? positiveReturnCells - negativeReturnCells : null,
      trace: this.trace.slice(this.traceCursor).concat(this.trace.slice(0, this.traceCursor)).reverse() };
  }
}

export function exportMachine(m: Machine) {
  return {
    model: 'deterministic single-tape Turing machine', blank: m.alphabet[BLANK],
    alphabet: m.alphabet, start: 'q' + m.start, halt: 'q' + m.halt, initialHead: 0,
    encoding: {
      input: `⊢, then |n| copies of r${m.input}+ for positive n or r${m.input}− for negative n, then ⊣. All other cells are blank.`,
      output: `On halt, count r${m.output}+ minus r${m.output}− on the tape.`,
      registers: m.registers.map((r, i) => ({ name: r.name, internal: r.internal, positive: m.alphabet[positive(i)], negative: m.alphabet[negative(i)] }))
    },
    // Each tuple is an ordinary transition; no register operations are needed to run it.
    columns: ['state', 'read', 'write', 'move', 'next'],
    transitions: m.states.flatMap((state, i) => state.rules.flatMap((rule, read) => rule
      ? [['q' + i, m.alphabet[read], m.alphabet[rule[0]], ['L', 'S', 'R'][rule[1] + 1], 'q' + rule[2]]] : []))
  };
}
