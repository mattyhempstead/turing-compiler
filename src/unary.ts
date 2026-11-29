import type { Direction, Machine, Rule } from './compiler.ts';
import { blockBits } from './binary.ts';
import { SourceError } from './language.ts';

export const SIGN = 0, DIVIDER = 1, TALLY = 2;

export type UnaryOperation = { entry: number } & (
  | { op: 'clear'; next: number }
  | { op: 'unit' | 'append'; sign: number; next: number }
  | { op: 'branch'; plus: number; minus: number; zero: number }
  | { op: 'copy'; plus: number; minus: number; next: number }
);

// The public register stays on the raw tape for the entire computation.
// Internal operations enter/leave at the first bit of the workspace origin.
export function installUnaryIO(m: Machine, operations: UnaryOperation[]): Machine {
  const width = m.binary?.width ?? 1, origin = -width;
  const { states } = m;
  let line = 1;
  const shared = new Map<string, number>();
  function allocate(label: string) {
    if ((states.length + 1) * m.alphabet.length > 600_000) {
      throw new SourceError(line, 'This table exceeds the interactive compiler capacity. Try a smaller program.');
    }
    states.push({ label, line, rules: Array(m.alphabet.length).fill(null) });
    return states.length - 1;
  }
  function state(label: string, zero: Rule | null, one: Rule | null) {
    const key = line + ':' + zero + '/' + one;
    const existing = shared.get(key);
    if (existing !== undefined) return existing;
    const q = allocate(label);
    states[q].rules[0] = zero; states[q].rules[1] = one;
    shared.set(key, q);
    return q;
  }
  function scan(label: string, symbol: 0 | 1, write: number, direction: Direction, exit: Rule) {
    const key = [line, 'scan', symbol, write, direction, ...exit].join('/');
    const existing = shared.get(key);
    if (existing !== undefined) return existing;
    const q = allocate(label);
    states[q].rules[symbol] = [write, direction, q]; states[q].rules[1 - symbol] = exit;
    shared.set(key, q);
    return q;
  }
  function walk(distance: number, target: number): number {
    if (distance === 0) return target;
    const move = Math.sign(distance) as Direction;
    const next = walk(distance - move, target);
    return state('Align with I/O', [0, move, next], [1, move, next]);
  }
  function jump(write: number, distance: number, target: number): Rule {
    const move = Math.sign(distance) as Direction;
    return [write, move, walk(distance - move, target)];
  }
  function enter(entry: number, address: number, target: number) {
    const first = m.binary ? 0 : 1;
    states[entry].rules[first] = jump(first, address - origin, target);
  }
  function setSign(sign: number, target: number) {
    const rule = jump(sign, origin - SIGN, target);
    return state('Set unary sign', rule, rule);
  }

  for (const op of operations) {
    line = states[op.entry].line;
    switch (op.op) {
      case 'branch': {
        const zero = jump(0, origin - TALLY, op.zero);
        const inspect = (target: number) => state('Test unary magnitude', zero, jump(1, origin - TALLY, target));
        const sign = state('Read unary sign', jump(0, TALLY, inspect(op.plus)), jump(1, TALLY, inspect(op.minus)));
        enter(op.entry, SIGN, sign);
        break;
      }
      case 'clear': {
        const erase = scan('Erase tally', 1, 0, -1, jump(0, origin - DIVIDER, op.next));
        const end = scan('Find end of tally', 1, 1, 1, [0, -1, erase]);
        const start = jump(0, TALLY, end);
        enter(op.entry, SIGN, state('Clear unary sign', start, start));
        break;
      }
      case 'unit':
      case 'append': {
        const sign = op.sign < 0 ? 1 : 0;
        const resetSign = (s: number): Rule => [0, -1, setSign(s, op.next)];
        const back = scan('Return along tally', 1, 1, -1, resetSign(sign));
        const append = scan('Append tally', 1, 1, 1, [1, -1, back]);
        if (op.op === 'append') { enter(op.entry, TALLY, append); break; }
        // Removing a negative unit can leave either a negative value or canonical zero.
        let afterTrim = resetSign(0);
        if (sign === 0) {
          const normalize = state('Check for zero', jump(0, -TALLY, setSign(0, op.next)), jump(1, -TALLY, setSign(1, op.next)));
          afterTrim = [0, 1, normalize];
        }
        const trimBack = scan('Return along tally', 1, 1, -1, afterTrim);
        const erase = state('Remove last tally', null, [0, -1, trimBack]);
        const trim = scan('Find last tally', 1, 1, 1, [0, -1, erase]);
        const opposite = state('Test unary magnitude', [1, -1, back], [1, 1, trim]);
        const choose = state('Read unary sign', jump(0, TALLY, sign === 0 ? append : opposite),
          jump(1, TALLY, sign === 1 ? append : opposite));
        enter(op.entry, SIGN, choose);
        break;
      }
      case 'copy': {
        // Move a single zero left through the run. The suffix after that zero
        // holds the units already copied. Restore the run before returning.
        const choose = state('Copy signed tally', jump(0, origin, op.plus), jump(1, origin, op.minus));
        const back = scan('Return from tally', 1, 1, -1, [0, -1, choose]);
        const mark = state('Mark copied tally', null, [0, -1, back]);
        const find = scan('Find next tally', 1, 1, 1, [1, -1, mark]);
        const done = scan('Return from tally', 1, 1, -1, jump(0, origin - DIVIDER, op.next));
        const shorten = state('Restore last tally', null, [0, -1, done]);
        const end = scan('Find end of tally', 1, 1, 1, [0, -1, shorten]);
        const fill = state('Restore first tally', [1, 1, end], null);
        const suffix = state('Check copied tallies', jump(0, origin - TALLY - 1, op.next), [1, -1, fill]);
        const first = state('Read next tally', [0, 1, suffix], [1, 1, find]);
        enter(op.entry, TALLY, first);
        break;
      }
    }
  }

  // The input tape contains only the signed unary number. The machine writes
  // its two workspace boundaries on the blank left half during startup.
  line = states[m.start].line;
  const word = (id: number) => m.binary ? [...blockBits(id, width)].reverse().map(Number) : [id];
  const symbols = [...word(1), ...word(2)];
  let init = m.start;
  for (let i = symbols.length - 1; i >= 0; i--) {
    const rule: Rule = i === symbols.length - 1 ? jump(symbols[i], width, m.start) : [symbols[i], -1, init];
    init = state('Set up workspace', rule, null);
  }
  const start = state('Enter workspace', [0, -1, init], [1, -1, init]);
  line = states[m.halt].line;
  const halt = allocate('Halt');
  states[m.halt].label = 'Return to output';
  enter(m.halt, SIGN, halt);
  return { ...m, start, halt, transitions: states.reduce((n, s) => n + s.rules.filter(Boolean).length, 0) };
}
