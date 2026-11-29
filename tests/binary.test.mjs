import assert from 'node:assert/strict';
import test from 'node:test';
import { toBinary } from '../src/binary.ts';
import { compile, positive, negative } from '../src/compiler.ts';
import { examples } from '../src/examples.ts';
import { Simulator, exportMachine } from '../src/machine.ts';

const word = (read, start, width) => Array.from({ length: width }, (_, i) => read(start + i)).join('');

test('the default export runs in an independent two-symbol interpreter', () => {
  for (const [source, input, expected] of [
    [examples[0].source, 2, 3], [examples[0].source, 0, 0], [examples[3].source, 3, 2],
    ['def main(amount):\n    return amount', -3, -3]
  ]) {
    const artifact = JSON.parse(JSON.stringify(exportMachine(compile(source))));
    const { encoding } = artifact, width = encoding.blockWidth;
    assert.deepEqual(artifact.alphabet, ['0', '1']);
    assert.equal(artifact.blank, '0');
    const table = new Map();
    for (const [q, read, write, move, next] of artifact.transitions) {
      assert.ok(artifact.alphabet.includes(read) && artifact.alphabet.includes(write));
      assert.ok(['L', 'S', 'R'].includes(move));
      table.set(q + '/' + read, [write, move, next]);
    }
    assert.equal(table.size, artifact.transitions.length);
    const arg = encoding.registers.find(r => r.name === encoding.parameter && !r.internal);
    const result = encoding.registers.find(r => r.internal && r.name === 'return');
    const units = (input < 0 ? arg.negative : arg.positive).repeat(Math.abs(input));
    const start = encoding.boundaries.left + units + encoding.boundaries.right;
    const ones = new Set();
    for (const [i, b] of [...start].entries()) if (b === '1') ones.add(i);
    const read = i => ones.has(i) ? '1' : '0';
    let q = artifact.start, head = artifact.initialHead, steps = 0;
    while (q !== artifact.halt && steps++ < 1_000_000) {
      const rule = table.get(q + '/' + read(head));
      assert.ok(rule);
      const [write, move, next] = rule;
      if (write === '1') ones.add(head); else ones.delete(head);
      head += { L: -1, S: 0, R: 1 }[move];
      q = next;
    }
    assert.equal(q, artifact.halt);
    const blocks = new Set([...ones].map(i => Math.floor((i - encoding.blockOrigin) / width)));
    const words = [...blocks].map(i => word(read, encoding.blockOrigin + i * width, width));
    assert.equal(words.filter(s => s === result.positive).length - words.filter(s => s === result.negative).length, expected);
  }
});

test('binary rules implement every read, write and movement at negative block addresses', () => {
  const alphabet = ['a', 'b', 'c', 'd', 'e'];
  for (const move of [-1, 0, 1]) for (let write = 0; write < alphabet.length; write++) {
    const states = [{ label: 'Rewrite', line: 1, rules: alphabet.map(() => [write, move, 1]) },
      { label: 'Halt', line: 1, rules: alphabet.map(() => null) }];
    const m = toBinary({ alphabet, registers: [], states, input: 0, output: 0, start: 0, halt: 1, transitions: alphabet.length });
    for (let code = 0; code < alphabet.length; code++) {
      const tape = new Map(), start = -6, width = m.binary.width;
      const initial = '011' + code.toString(2).padStart(width, '0') + '001';
      [...initial].forEach((b, i) => tape.set(start - width + i, Number(b)));
      const read = i => tape.get(i) ?? 0;
      let head = start, state = m.start, steps = 0;
      while (state !== m.halt && steps++ < 30) {
        const [b, delta, next] = m.states[state].rules[read(head)];
        tape.set(head, b); head += delta; state = next;
      }
      assert.equal(state, m.halt);
      assert.equal(head, start + width * move);
      assert.equal(word(read, start - width, 3 * width), '011' + write.toString(2).padStart(width, '0') + '001');
    }
  }
});

test('physical counts and decoded output follow the actual bits, including partial writes', () => {
  const m = compile('def main(value):\n    return -value'), sim = new Simulator(m, 2);
  const width = m.binary.width, pos = positive(m.output), neg = negative(m.output);
  let sawRewrite = false;
  for (let steps = 0; steps < 10_000; steps++) {
    const f = sim.frame(2), { first, codes, rewriting } = f.blocks;
    const read = i => sim.read(i);
    const blocks = [...new Set([...sim.tape.keys()].map(i => Math.floor(i / width)))];
    const actual = i => parseInt(word(read, i * width, width), 2);
    const completed = blocks.filter(i => i !== rewriting).map(actual);
    assert.deepEqual(f.symbolCounts, [Infinity, sim.tape.size]);
    assert.equal(f.positiveReturnCells, completed.filter(code => code === pos).length);
    assert.equal(f.negativeReturnCells, completed.filter(code => code === neg).length);
    assert.deepEqual(codes, codes.map((_, i) => actual(first + i)));
    assert.equal(f.read, read(f.head));
    if (rewriting !== undefined) { sawRewrite = true; assert.equal(rewriting, Math.floor(f.head / width)); }
    if (f.halted) {
      assert.ok(sawRewrite);
      assert.equal(f.output, -2);
      return;
    }
    const [write, move, next] = m.states[f.state].rules[f.read];
    sim.step();
    assert.equal(sim.steps, f.steps + 1);
    assert.equal(read(f.head), write);
    assert.equal(sim.head, f.head + move);
    assert.equal(sim.state, next);
  }
  assert.fail('the binary program should halt');
});
