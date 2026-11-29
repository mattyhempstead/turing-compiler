import assert from 'node:assert/strict';
import test from 'node:test';
import { toBinary } from '../src/binary.ts';
import { compile } from '../src/compiler.ts';
import { examples } from '../src/examples.ts';
import { Simulator, exportMachine } from '../src/machine.ts';

const word = (read, start, width) => Array.from({ length: width }, (_, i) => read(start + i)).join('');

test('exported rules alone turn raw signed-unary input into raw signed-unary output', () => {
  for (const mode of ['binary', 'multi']) for (const [source, input, expected] of [
    [examples[0].source, 2, 3], [examples[0].source, 0, 0], [examples[3].source, 3, 2],
    ['def main(amount):\n    return amount', -3, -3], ['def main(x):\n    return -x', 5, -5],
    ['def main(n):\n    return 0', -8, 0], ['def main(n):\n    return 21', 0, 21]
  ]) {
    const artifact = JSON.parse(JSON.stringify(exportMachine(compile(source, mode))));
    if (mode === 'binary') assert.deepEqual(artifact.alphabet, ['0', '1']);
    assert.equal(artifact.blank, '0');
    const enc = artifact.encoding;
    assert.equal(enc.format, 'signed-unary');
    assert.deepEqual([enc.signAddress, enc.dividerAddress, enc.magnitudeStart], [0, 1, 2]);
    assert.deepEqual([enc.negativeSign, enc.nonnegativeSign, enc.dividerSymbol, enc.tallySymbol, enc.terminator], ['1', '0', '0', '1', '0']);
    const table = new Map();
    for (const [q, read, write, move, next] of artifact.transitions) {
      assert.ok(artifact.alphabet.includes(read) && artifact.alphabet.includes(write));
      assert.ok(['L', 'S', 'R'].includes(move));
      table.set(q + '/' + read, [write, move, next]);
    }
    assert.equal(table.size, artifact.transitions.length);
    const tape = new Map();
    if (input < 0) tape.set(0, '1');
    for (let i = 0; i < Math.abs(input); i++) tape.set(2 + i, '1');
    const read = i => tape.get(i) ?? artifact.blank;
    let q = artifact.start, head = artifact.initialHead, steps = 0;
    while (q !== artifact.halt && steps++ < 1_000_000) {
      const rule = table.get(q + '/' + read(head));
      assert.ok(rule);
      const [write, move, next] = rule;
      if (write === artifact.blank) tape.delete(head); else tape.set(head, write);
      head += { L: -1, S: 0, R: 1 }[move];
      q = next;
    }
    assert.equal(q, artifact.halt);
    assert.equal(head, 0);
    assert.equal(head, enc.haltHead);
    assert.equal(read(0), expected < 0 ? '1' : '0');
    assert.equal(read(1), '0');
    const n = Math.abs(expected);
    assert.equal(word(read, 2, n + 1), '1'.repeat(n) + '0');
    assert.ok([...tape.keys()].every(pos => pos < 2 + n), 'no stray marks beyond the answer');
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
  const m = compile('def main(value):\n    subtotal = value + 1\n    return -subtotal'), sim = new Simulator(m, 2);
  const width = m.binary.width;
  let sawRewrite = false;
  for (let steps = 0; steps < 10_000; steps++) {
    const f = sim.frame(2), { first, codes, rewriting } = f.blocks;
    const read = i => sim.read(i);
    const actual = i => parseInt(word(read, i * width, width), 2);
    assert.deepEqual(f.symbolCounts, [Infinity, sim.tape.size]);
    assert.equal(f.io.tally, [...sim.tape.keys()].filter(pos => pos >= 2).length);
    assert.equal(f.io.sign, read(0));
    assert.deepEqual(f.io.bits, f.io.bits.map((_, i) => read(2 + i)));
    assert.ok(codes.every((_, i) => first + i < 0), 'only the workspace is block encoded');
    assert.deepEqual(codes, codes.map((_, i) => actual(first + i)));
    assert.equal(f.read, read(f.head));
    if (rewriting !== undefined) { sawRewrite = true; assert.equal(rewriting, Math.floor(f.head / width)); }
    if (f.halted) {
      assert.ok(sawRewrite);
      assert.equal(f.output, -3);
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
