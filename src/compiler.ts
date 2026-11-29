import { parseProgram, SourceError } from './language.ts';
import type { Comparison, Expr, Statement, Test } from './language.ts';
import { toBinary } from './binary.ts';
import { installUnaryIO } from './unary.ts';
import type { UnaryOperation } from './unary.ts';

export const BLANK = 0, LEFT = 1, RIGHT = 2;
const MARK_POS = 3, MARK_NEG = 4;
// The parameter and return value share the public tally. Only private registers have tags.
export const FIRST_PRIVATE = 2;
export const positive = (register: number) => 5 + 2 * (register - FIRST_PRIVATE);
export const negative = (register: number) => positive(register) + 1;
export const registerForSymbol = (id: number) => FIRST_PRIVATE + Math.floor((id - 5) / 2);
export type Direction = -1 | 0 | 1;
export type Rule = [write: number, move: Direction, next: number];
export type State = { label: string; line: number; rules: (Rule | null)[]; writingBlock?: true };
export type TapeMode = 'binary' | 'multi';
export type Register = { name: string; internal: boolean };
export type Machine = {
  alphabet: string[]; registers: Register[]; states: State[]; start: number; halt: number;
  input: number; output: number; transitions: number;
  binary?: { width: number; symbols: string[] };
  returnStart?: number;
};
type Label = { pc: number };
type Action =
  | { op: 'clear'; reg: number }
  | { op: 'move'; src: number; dst: number }
  | { op: 'unit'; reg: number; sign: number }
  | { op: 'add'; src: number; dst: number; sign: number }
  | { op: 'branch'; reg: number; minus: Label; zero: Label; plus: Label }
  | { op: 'jump'; target: Label }
  | { op: 'halt' };
type Instruction = { action: Action; line: number };
const label = (): Label => ({ pc: -1 });

function lower(source: string) {
  const program = parseProgram(source);
  const registers: Register[] = [];
  const locals = new Map<string, number>();
  function allocate(name: string, internal = true) {
    registers.push({ name, internal });
    return registers.length - 1;
  }
  function variable(name: string): number {
    if (!locals.has(name)) locals.set(name, allocate(name, false));
    return locals.get(name)!;
  }
  const input = variable(program.parameter);
  const output = allocate('return');
  const acc = allocate('work');
  let literal: number | undefined;
  let double: number | undefined;
  const instructions: Instruction[] = [];
  const emit = (action: Action, line: number) => instructions.push({ action, line });
  const bind = (target: Label) => { target.pc = instructions.length; };

  function addExpr(dst: number, expr: Expr, sign: number, line: number) {
    if (expr.kind === 'sum') {
      addExpr(dst, expr.left, sign, line);
      addExpr(dst, expr.right, sign * expr.sign, line);
    } else if (expr.kind === 'var') {
      emit({ op: 'add', src: variable(expr.name), dst, sign }, line);
    } else {
      const magnitude = expr.value < 0n ? -expr.value : expr.value;
      const delta = expr.value < 0n ? -sign : sign;
      if (magnitude <= 8n) {
        for (let i = 0n; i < magnitude; i++) emit({ op: 'unit', reg: dst, sign: delta }, line);
      } else {
        literal ??= allocate('literal');
        double ??= allocate('double');
        emit({ op: 'clear', reg: literal }, line);
        // Build a large literal in logarithmically many instructions.
        for (const bit of magnitude.toString(2)) {
          emit({ op: 'clear', reg: double }, line);
          emit({ op: 'add', src: literal, dst: double, sign: 1 }, line);
          emit({ op: 'add', src: double, dst: literal, sign: 1 }, line);
          if (bit === '1') emit({ op: 'unit', reg: literal, sign: 1 }, line);
        }
        emit({ op: 'add', src: literal, dst, sign: delta }, line);
        emit({ op: 'clear', reg: literal }, line);
        emit({ op: 'clear', reg: double }, line);
      }
    }
  }

  function store(dst: number, expr: Expr, line: number) {
    if (expr.kind === 'num') {
      emit({ op: 'clear', reg: dst }, line);
      addExpr(dst, expr, 1, line);
    } else {
      emit({ op: 'clear', reg: acc }, line);
      addExpr(acc, expr, 1, line);
      emit({ op: 'move', src: acc, dst }, line);
    }
  }
  const matches: Record<Comparison, (sign: number) => boolean> = {
    '==': n => n === 0, '!=': n => n !== 0, '<': n => n < 0,
    '<=': n => n <= 0, '>': n => n > 0, '>=': n => n >= 0
  };
  function branch(reg: number, op: Comparison, yes: Label, no: Label, line: number) {
    const dest = (sign: number) => matches[op](sign) ? yes : no;
    emit({ op: 'branch', reg, minus: dest(-1), zero: dest(0), plus: dest(1) }, line);
  }
  function test(expr: Test, yes: Label, no: Label, line: number) {
    if (expr.left.kind === 'var' && expr.right.kind === 'num' && expr.right.value === 0n) {
      branch(variable(expr.left.name), expr.op, yes, no, line);
    } else {
      emit({ op: 'clear', reg: acc }, line);
      addExpr(acc, expr.left, 1, line);
      addExpr(acc, expr.right, -1, line);
      branch(acc, expr.op, yes, no, line);
    }
  }
  function statements(list: Statement[]) {
    for (const stmt of list) {
      const line = stmt.line;
      switch (stmt.kind) {
        case 'pass': break;
        case 'set': {
          const dst = variable(stmt.name);
          if (stmt.op === '=') store(dst, stmt.expr, line);
          else if (stmt.expr.kind === 'num' || (stmt.expr.kind === 'var' && stmt.expr.name !== stmt.name)) {
            addExpr(dst, stmt.expr, stmt.op === '+=' ? 1 : -1, line);
          } else {
            emit({ op: 'clear', reg: acc }, line);
            addExpr(acc, stmt.expr, stmt.op === '+=' ? 1 : -1, line);
            emit({ op: 'add', src: acc, dst, sign: 1 }, line);
          }
          break;
        }
        case 'if': {
          const end = label();
          for (const arm of stmt.arms) {
            const yes = label(), next = label();
            test(arm.test, yes, next, arm.line);
            bind(yes); statements(arm.body);
            emit({ op: 'jump', target: end }, arm.line);
            bind(next);
          }
          statements(stmt.otherwise); bind(end);
          break;
        }
        case 'while': {
          const start = label(), body = label(), end = label();
          bind(start); test(stmt.test, body, end, line);
          bind(body); statements(stmt.body);
          emit({ op: 'jump', target: start }, line);
          bind(end);
          break;
        }
        case 'for': {
          const index = allocate('index ' + line), stop = allocate('limit ' + line);
          const iterator = variable(stmt.name);
          const start = label(), body = label(), end = label();
          store(stop, stmt.stop, line);
          emit({ op: 'clear', reg: index }, line);
          bind(start);
          emit({ op: 'clear', reg: acc }, line);
          emit({ op: 'add', src: index, dst: acc, sign: 1 }, line);
          emit({ op: 'add', src: stop, dst: acc, sign: -1 }, line);
          branch(acc, '<', body, end, line);
          bind(body);
          emit({ op: 'clear', reg: iterator }, line);
          emit({ op: 'add', src: index, dst: iterator, sign: 1 }, line);
          statements(stmt.body);
          emit({ op: 'unit', reg: index, sign: 1 }, line);
          emit({ op: 'jump', target: start }, line);
          bind(end);
          break;
        }
      }
    }
  }
  statements(program.body);
  const returnStart = instructions.length;
  if (program.result.kind === 'var') {
    const src = variable(program.result.name);
    if (src !== input) emit({ op: 'move', src, dst: output }, program.returnLine);
  } else {
    store(output, program.result, program.returnLine);
  }
  emit({ op: 'halt' }, program.returnLine);
  return { instructions, registers, input, output, returnStart };
}

// Private units carry register tags. Instructions meet at the workspace boundary.
export function compile(source: string, mode: TapeMode = 'binary'): Machine {
  const { instructions, registers, input, output, returnStart } = lower(source);
  const alphabet = ['0', '1', '⊣', 'mark+', 'mark−',
    ...registers.slice(FIRST_PRIVATE).flatMap((_, i) => ['r' + (i + FIRST_PRIVATE) + '+', 'r' + (i + FIRST_PRIVATE) + '−'])];
  const states: State[] = [];
  const ports: UnaryOperation[] = [];
  const external = (reg: number) => reg === input || reg === output;
  let line = 1;
  function state(name: string) {
    if ((states.length + 1) * alphabet.length > 600_000) {
      throw new SourceError(line, 'This table exceeds the interactive compiler capacity. Try a smaller expression or program.');
    }
    states.push({ label: name, line, rules: Array(alphabet.length).fill(null) });
    return states.length - 1;
  }
  const rule = (q: number, read: number, write: number, move: Direction, next: number) => {
    // Working storage grows towards negative addresses. Public I/O grows right.
    states[q].rules[read] = [write, move === 0 ? 0 : move === 1 ? -1 : 1, next];
  };
  const keep = (q: number, read: number, move: Direction, next: number) => rule(q, read, read, move, next);
  function scan(q: number, direction: Direction) {
    for (let i = 0; i < alphabet.length; i++) keep(q, i, direction, q);
  }
  const homes = new Map<number, number>();
  function home(next: number) {
    const found = homes.get(next);
    if (found !== undefined) return found;
    const q = state('Return to origin');
    scan(q, -1); keep(q, LEFT, 0, next);
    homes.set(next, q);
    return q;
  }
  function unit(entry: number, reg: number, sign: number, next: number) {
    if (external(reg)) { ports.push({ op: 'unit', entry, sign, next }); return; }
    const add = sign > 0 ? positive(reg) : negative(reg);
    const cancel = sign > 0 ? negative(reg) : positive(reg);
    const seek = state('Find opposite unit'), insert = state('Insert unit');
    const space = state('Find free cell'), extend = state('Extend tape');
    const done = home(next);
    keep(entry, LEFT, 1, seek);
    scan(seek, 1); rule(seek, cancel, BLANK, -1, done); keep(seek, RIGHT, -1, home(insert));
    keep(insert, LEFT, 1, space);
    scan(space, 1); rule(space, BLANK, add, -1, done); rule(space, RIGHT, add, 1, extend);
    rule(extend, BLANK, RIGHT, -1, done);
  }
  const titles: Record<Action['op'], string> = { clear: 'Clear register', move: 'Store value',
    add: 'Copy units', unit: 'Update register', branch: 'Test condition', jump: 'Jump', halt: 'Halt' };
  for (const inst of instructions) { line = inst.line; state(titles[inst.action.op]); }
  for (const [entry, inst] of instructions.entries()) {
    line = inst.line;
    const a = inst.action, next = entry + 1;
    switch (a.op) {
      case 'halt': break;
      case 'jump': keep(entry, LEFT, 0, a.target.pc); break;
      case 'unit': unit(entry, a.reg, a.sign, next); break;
      case 'clear':
      case 'move': {
        const dst = a.op === 'clear' ? a.reg : a.dst;
        if (external(dst)) {
          if (a.op === 'clear') { ports.push({ op: 'clear', entry, next }); break; }
          // Consume the source and append each unit straight to the public tally.
          const loop = state('Find return unit'), find = state('Read source unit');
          const plus = state('Append positive unit'), minus = state('Append negative unit');
          ports.push({ op: 'clear', entry, next: loop });
          keep(loop, LEFT, 1, find); scan(find, 1);
          rule(find, positive(a.src), BLANK, -1, home(plus));
          rule(find, negative(a.src), BLANK, -1, home(minus));
          keep(find, RIGHT, -1, home(next));
          ports.push({ op: 'append', entry: plus, sign: 1, next: loop },
            { op: 'append', entry: minus, sign: -1, next: loop });
          break;
        }
        const q = state(a.op === 'clear' ? 'Erase register units' : 'Relabel register units');
        keep(entry, LEFT, 1, q); scan(q, 1);
        rule(q, positive(dst), BLANK, 1, q); rule(q, negative(dst), BLANK, 1, q);
        if (a.op === 'move') {
          rule(q, positive(a.src), positive(dst), 1, q);
          rule(q, negative(a.src), negative(dst), 1, q);
        }
        keep(q, RIGHT, -1, home(next));
        break;
      }
      case 'add': {
        if (external(a.src)) {
          const plus = state('Add input unit'), minus = state('Subtract input unit');
          ports.push({ op: 'copy', entry, plus, minus, next });
          unit(plus, a.dst, a.sign, entry); unit(minus, a.dst, -a.sign, entry);
          break;
        }
        const q = state('Find source unit'), restore = state('Restore source units');
        const plus = state('Add copied unit'), minus = state('Subtract copied unit');
        keep(entry, LEFT, 1, q); scan(q, 1);
        rule(q, positive(a.src), MARK_POS, -1, home(plus));
        rule(q, negative(a.src), MARK_NEG, -1, home(minus));
        keep(q, RIGHT, -1, restore);
        scan(restore, -1);
        rule(restore, MARK_POS, positive(a.src), -1, restore);
        rule(restore, MARK_NEG, negative(a.src), -1, restore);
        keep(restore, LEFT, 0, next);
        unit(plus, a.dst, a.sign, entry);
        unit(minus, a.dst, -a.sign, entry);
        break;
      }
      case 'branch': {
        if (external(a.reg)) {
          ports.push({ op: 'branch', entry, minus: a.minus.pc, zero: a.zero.pc, plus: a.plus.pc });
          break;
        }
        const q = state('Read register sign');
        keep(entry, LEFT, 1, q); scan(q, 1);
        keep(q, positive(a.reg), -1, home(a.plus.pc)); keep(q, negative(a.reg), -1, home(a.minus.pc));
        keep(q, RIGHT, -1, home(a.zero.pc));
        break;
      }
    }
  }
  const machine = { alphabet, registers, states, input, output, returnStart, start: 0, halt: instructions.length - 1,
    transitions: states.reduce((total, s) => total + s.rules.filter(Boolean).length, 0) };
  return installUnaryIO(mode === 'binary' ? toBinary(machine) : machine, ports);
}
