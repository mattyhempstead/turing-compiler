import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { compile, negative, positive } from '../src/compiler.ts';
import { Simulator, exportMachine } from '../src/machine.ts';
import { examples } from '../src/examples.ts';
import { alphabetRows, displaySymbol, inspectorIndex, nextTransition, pageRules, rulesPerPage } from '../src/inspect.ts';

function simulate(machine, input) {
  const sim = new Simulator(machine, input);
  while (!sim.halted && sim.steps < 2_000_000) sim.step();
  assert.ok(sim.halted, 'test program should halt');
  return sim.frame().output;
}

test('the same compiled machines agree with CPython across inputs and branches', () => {
  const cases = [
    ...examples.map(e => e.source),
    'def main(n):\n    v = n - 2\n    v += v\n    v -= (2 - v)\n    return -v + 9',
    'def main(n):\n    x = 0\n    if n < 0:\n        x = n\n    if x:\n        x += 3\n    return x',
    'def main(n):\n    i = -1\n    total = 0\n    for i in range(n):\n        n -= 2\n        total += i\n        i = 9\n    return total + i + n',
    'def main(n):\n    return -12 + 19 - n',
    ...['==', '!=', '<', '<=', '>', '>='].map(op =>
      `def main(n):\n    if n + 1 ${op} 2:\n        r = -1\n    else:\n        r = 1\n    return r`)
  ];
  const inputs = [-4, -1, 0, 1, 2, 4, 6];
  const reference = [
    'import json, sys',
    'cases, inputs = json.load(sys.stdin)',
    'answers = []',
    'for source in cases:',
    '    env = {}',
    '    exec(source, env)',
    '    answers.append([env["main"](n) for n in inputs])',
    'print(json.dumps(answers))'
  ].join('\n');
  const expected = JSON.parse(execFileSync('python3', ['-I', '-c', reference],
    { input: JSON.stringify([cases, inputs]), encoding: 'utf8' }));
  for (const [i, source] of cases.entries()) {
    for (const mode of ['binary', 'multi']) {
      const machine = compile(source, mode);
      assert.deepEqual(inputs.map(n => simulate(machine, n)), expected[i], mode + ' ' + source);
    }
  }
});

test('exported rules run in a separate symbol-only tape interpreter', () => {
  const artifact = JSON.parse(JSON.stringify(exportMachine(compile(examples[0].source, 'multi'))));
  const delta = new Map(artifact.transitions.map(([q, read, write, move, next]) =>
    [q + ':' + read, { write, move, next }]));
  assert.equal(delta.size, artifact.transitions.length, 'deterministic transition keys');
  const arg = artifact.encoding.registers.find(r => r.name === 'n');
  const result = artifact.encoding.registers.find(r => r.internal && r.name === 'return');
  const cells = new Map(['⊢', arg.positive, arg.positive, arg.positive, '⊣'].map((s,i) => [i,s]));
  let head = 0, state = artifact.start;
  for (let steps = 0; state !== artifact.halt && steps < 100_000; steps++) {
    const rule = delta.get(state + ':' + (cells.get(head) ?? artifact.blank));
    assert.ok(rule);
    cells.set(head, rule.write);
    head += { L: -1, S: 0, R: 1 }[rule.move];
    state = rule.next;
  }
  assert.equal(state, artifact.halt);
  assert.equal([...cells.values()].filter(s => s === result.positive).length, 6);
});

test('unsupported code and potentially unassigned variables get source diagnostics', () => {
  const invalid = [
    ['def main(n):\n    return n * 2', 2],
    ['def main(n):\n    while n:\n        x = 1\n        n -= 1\n    return x', 5],
    ['def main(n):\n    import sys\n    return n', 2],
    ['def main(n):\n    for i in range(n):\n        pass\n    range = 1\n    return n', 2],
    ['def main(n):\n    if n > 0\n        n = 1\n    return n', 2],
    ['def main(n):\n    return 2.5', 2]
  ];
  for (const [source, line] of invalid) assert.throws(() => compile(source), e => e.line === line, source);
});

test('an infinite loop remains independently steppable, and reset starts cleanly', () => {
  const m = compile('def main(n):\n    while True:\n        pass\n    return n');
  const sim = new Simulator(m, 0);
  for (let i = 0; i < 2000; i++) sim.step();
  assert.equal(sim.halted, false);
  assert.equal(sim.frame().trace.length, 40);
  assert.equal(new Simulator(m, -2).steps, 0);
  assert.throws(() => new Simulator(m, 1.5));
});

test('changing tape zoom reveals real cells and preserves the running or halted machine', () => {
  const m = compile('def main(n):\n    return 0', 'multi');
  const sim = new Simulator(m, -40);
  for (let i = 0; i < 7; i++) sim.step();
  const close = sim.frame(), wide = sim.frame(1024);
  assert.equal(wide.first, sim.head - 1024);
  assert.equal(wide.cells.length, 2049);
  assert.equal(wide.cells[1024], wide.read);
  assert.deepEqual(wide.cells, Array.from({ length: 2049 }, (_, i) => sim.read(wide.first + i)));
  assert.equal(m.alphabet[wide.cells[40 - wide.first]], 'r0−');
  assert.equal(m.alphabet[wide.cells[41 - wide.first]], '⊣');
  assert.deepEqual(sim.frame(), close);
  while (!sim.halted) sim.step();
  assert.equal(sim.frame(2).output, 0);
  assert.equal(sim.frame(1024).steps, sim.steps);
});

test('pages of transitions cover the entire exported table once, in order', () => {
  for (const mode of ['binary', 'multi']) for (const example of examples) {
    const m = compile(example.source, mode);
    const { pages } = inspectorIndex(m);
    const listed = pages.map(start => pageRules(m, start));
    assert.equal(pages.length, Math.ceil(m.transitions / rulesPerPage));
    assert.ok(listed.slice(0, -1).every(page => page.length === rulesPerPage));
    assert.deepEqual(listed.flat().map(({ state, read }) => ['q' + state, m.alphabet[read]]),
      exportMachine(m).transitions.map(rule => rule.slice(0, 2)));
  }
});

test('input snapshots and signed return counts describe the actual tape on every step', () => {
  const m = compile('def main(amount):\n    answer = -amount\n    amount = 0\n    return answer', 'multi');
  for (const input of [-4, 0, 4]) {
    const sim = new Simulator(m, input);
    const initial = sim.frame(8);
    const start = -initial.first;
    const sign = input < 0 ? negative(m.input) : positive(m.input);
    assert.deepEqual(initial.cells.slice(start, start + Math.abs(input) + 2),
      [1, ...Array(Math.abs(input)).fill(sign), 2]);
    let sawReturnBeforeHalt = false;
    for (;;) {
      const f = sim.frame(2);
      const units = [...sim.tape.values()];
      assert.equal(f.input, input);
      assert.deepEqual(f.symbolCounts, m.alphabet.map((_, id) => id === 0 ? Infinity : units.filter(unit => unit === id).length));
      assert.equal(f.positiveReturnCells, units.filter(id => id === positive(m.output)).length);
      assert.equal(f.negativeReturnCells, units.filter(id => id === negative(m.output)).length);
      if (sim.halted) {
        assert.equal(f.output, input === 0 ? 0 : -input);
        assert.equal(f.output, f.positiveReturnCells - f.negativeReturnCells);
        break;
      }
      assert.equal(f.output, null);
      sawReturnBeforeHalt ||= f.positiveReturnCells + f.negativeReturnCells > 0;
      assert.ok(sim.steps < 20_000);
      sim.step();
    }
    if (input !== 0) assert.ok(sawReturnBeforeHalt);
  }
});

test('cell details identify input, return, work, copy marks and boundaries by their symbols', () => {
  const m = compile('def main(work):\n    total = work\n    return total', 'multi');
  const temp = m.registers.findIndex(r => r.internal && r.name === 'work');
  const local = m.registers.findIndex(r => r.name === 'total');
  const meaning = id => displaySymbol(m, id).meaning;
  assert.equal(displaySymbol(m, negative(m.input)).kind, 'input');
  assert.match(meaning(negative(m.input)), /−1 to work, the input parameter/);
  assert.match(meaning(positive(m.output)), /1 to the value returned at halt/);
  assert.match(meaning(negative(temp)), /temporary storage/);
  assert.match(meaning(positive(local)), /program variable total/);
  assert.match(meaning(0), /Blank/);
  assert.match(meaning(1), /head starts here/);
  assert.match(meaning(2), /Right boundary/);
  assert.match(meaning(3), /positive unit marked/);
  assert.match(meaning(4), /negative unit marked/);
});

test('the symbol key decodes every tape code, including symbols absent at startup', () => {
  const m = compile(examples[0].source, 'multi');
  const sim = new Simulator(m, 2);
  assert.deepEqual([0, 1, 2, 3].map(address => sim.read(address)), [1, 5, 5, 2]);
  const labels = ['blank', 'start', 'end', 'mark+', 'mark−', '+1 n', '−1 n',
    '+1 [return]', '−1 [return]', '+1 [work]', '−1 [work]', '+1 total', '−1 total'];
  assert.deepEqual(m.alphabet.map((_, id) => displaySymbol(m, id).label), labels);
  const rows = alphabetRows(m).match(/<tr>.*?<\/tr>/g);
  assert.equal(rows.length, m.alphabet.length);
  for (const [id, raw] of exportMachine(m).alphabet.entries()) {
    assert.ok(rows[id].includes('<th scope="row">' + id + '</th>'));
    assert.ok(rows[id].includes('>' + labels[id] + '</code>'));
    assert.ok(rows[id].includes('<code>' + raw + '</code>'));
  }
});

test('the next transition describes the actual write, head movement and state change', () => {
  const m = compile(examples[0].source, 'multi'), sim = new Simulator(m, 2);
  while (!sim.halted) {
    const before = sim.frame(2), rule = nextTransition(m, before);
    sim.step();
    const after = sim.frame(2);
    const direction = ['move left', 'stay in place', 'move right'][after.head - before.head + 1];
    assert.equal(rule, 'In q' + before.state + ', read code ' + before.read + ' → write code ' +
      sim.read(before.head) + ', ' + direction + ', enter q' + after.state + '.');
  }
  assert.equal(nextTransition(m, sim.frame()), 'The machine has halted in q' + m.halt + '.');
});
