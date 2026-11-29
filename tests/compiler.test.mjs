import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { compile, negative, positive } from '../src/compiler.ts';
import { Simulator, exportMachine } from '../src/machine.ts';
import { examples } from '../src/examples.ts';
import { alphabetRows, displaySymbol, publicCell, inspectorIndex, nextTransition, pageRules, rulesPerPage } from '../src/inspect.ts';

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
    'def main(n):\n    n += n\n    n -= 3\n    n = 1 - n\n    n += -1\n    return n',
    'def main(n):\n    for n in range(n):\n        n += 2\n    return n',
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

test('all built-in two-symbol examples stay within their former machine and trace sizes', () => {
  const baselines = [
    [950, 1744, 10400], [1305, 2402, 3634], [2242, 4108, 2350],
    [5818, 10938, 183540], [1422, 2666, 7790]
  ];
  for (const [i, example] of examples.entries()) {
    const [states, rules, steps] = baselines[i];
    const m = compile(example.source), sim = new Simulator(m, example.input);
    assert.ok(m.states.length <= states && m.transitions <= rules, example.name);
    while (!sim.halted && sim.steps < steps) sim.step();
    assert.ok(sim.halted, example.name + ' at its default input');
  }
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
  assert.equal(wide.cells[41 - wide.first], 1);
  assert.equal(wide.cells[42 - wide.first], 0);
  assert.deepEqual(sim.frame(), close);
  while (!sim.halted) sim.step();
  assert.equal(sim.frame(2).output, 0);
  assert.equal(sim.frame(1024).steps, sim.steps);
});

test('a pinned window reads its own cells while the head moves and the program returns', () => {
  for (const mode of ['binary', 'multi']) {
    const m = compile(examples[0].source, mode), sim = new Simulator(m, 2);
    for (;;) {
      const following = sim.frame(3);
      for (const center of [-18, -2, 3, 40]) {
        const pinned = sim.frame(3, center);
        assert.equal(pinned.first, center - 3);
        assert.deepEqual(pinned.cells, Array.from({ length: 7 }, (_, i) => sim.read(center - 3 + i)));
        assert.equal(pinned.head, following.head);
        assert.equal(pinned.read, sim.read(sim.head));
        assert.equal(pinned.steps, following.steps);
        assert.deepEqual(pinned.io, following.io);
        if (m.binary) {
          const width = m.binary.width;
          const firstBlock = Math.floor(pinned.first / width), lastBlock = Math.min(-1, Math.floor((center + 3) / width));
          const words = [];
          for (let b = firstBlock; b <= lastBlock; b++) {
            const bits = Array.from({ length: width }, (_, offset) => sim.read(b * width + offset));
            words.push(parseInt(bits.join(''), 2));
          }
          assert.deepEqual(pinned.blocks.codes, words);
        }
      }
      if (sim.halted) break;
      sim.step();
    }
    assert.equal(sim.frame(3, 3).output, 3);
    assert.equal(sim.frame(3).first, sim.head - 3);
  }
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

test('live annotations read the actual I/O cells even when the head and viewport are elsewhere', () => {
  for (const mode of ['binary', 'multi']) {
    const m = compile('def main(amount):\n    answer = -amount\n    amount = 0\n    return answer', mode);
    for (const input of [-4, 0, 4]) {
      const sim = new Simulator(m, input);
      const initial = sim.frame(8);
      assert.equal(initial.head, 0);
      assert.equal(initial.io.phase, 'input');
      assert.ok([...sim.tape.keys()].every(pos => pos >= 0));
      assert.deepEqual(initial.cells.slice(-initial.first, -initial.first + Math.abs(input) + 3),
        [Number(input < 0), 0, ...Array(Math.abs(input)).fill(1), 0]);
      let sawGap = false, sawReturn = false, sawWorkspace = false;
      for (;;) {
        const f = sim.frame(2), units = [...sim.tape.values()];
        const tally = [...sim.tape].filter(([position, symbol]) => position >= 2 && symbol === 1).length;
        let prefix = 0;
        while (sim.read(2 + prefix) === 1) prefix++;
        assert.equal(f.input, input);
        assert.deepEqual(f.symbolCounts, m.alphabet.map((_, id) => id === 0 ? Infinity : units.filter(unit => unit === id).length));
        assert.equal(f.io.sign, sim.read(0));
        assert.equal(f.io.divider, 0);
        assert.deepEqual(f.io.bits, f.io.bits.map((_, i) => sim.read(2 + i)));
        assert.equal(f.io.tally, tally);
        assert.equal(f.io.contiguous, tally === prefix);
        sawWorkspace ||= f.first + f.cells.length <= 0;
        sawReturn ||= f.io.phase === 'returning';
        if (!f.io.contiguous) {
          sawGap = true;
          assert.equal(publicCell(f.io, 2 + prefix, 0).label, 'copy gap');
        }
        if (sim.halted) {
          assert.equal(f.head, 0);
          assert.equal(f.io.phase, 'output');
          assert.ok(f.io.contiguous);
          assert.equal(f.output, input === 0 ? 0 : -input);
          assert.equal(f.output, f.io.sign ? -prefix : prefix);
          break;
        }
        assert.equal(f.output, null);
        assert.ok(sim.steps < 20_000);
        sim.step();
      }
      assert.ok(sawReturn);
      if (input !== 0) assert.ok(sawGap && sawWorkspace);
    }
  }
});

test('cell details distinguish the public field from private scratch symbols', () => {
  const m = compile('def main(work):\n    total = work\n    return total', 'multi');
  const temp = m.registers.findIndex(r => r.internal && r.name === 'work');
  const local = m.registers.findIndex(r => r.name === 'total');
  const meaning = id => displaySymbol(m, id).meaning;
  const io = new Simulator(m, -2).frame().io;
  assert.match(publicCell(io, 0, 1).meaning, /negative/);
  assert.equal(publicCell(io, 1, 0).label, 'divider');
  assert.equal(publicCell(io, 3, 1).label, 'count 1');
  assert.match(publicCell(io, 3, 1).meaning, /number 2 in a row of 2/);
  assert.equal(publicCell(io, 4, 0).label, 'end');
  assert.equal(publicCell(io, 5, 0).label, 'blank');
  assert.match(meaning(negative(temp)), /temporary storage/);
  assert.match(meaning(positive(local)), /program variable total/);
  assert.match(meaning(0), /Blank/);
  assert.match(meaning(1), /count each 1 once/);
  assert.match(meaning(2), /end of the workspace/);
  assert.match(meaning(3), /positive unit marked/);
  assert.match(meaning(4), /negative unit marked/);
});

test('the symbol key explains every physical symbol, including unused-at-start workspace tags', () => {
  const m = compile(examples[0].source, 'multi');
  const sim = new Simulator(m, 2);
  assert.deepEqual([0, 1, 2, 3, 4].map(address => sim.read(address)), [0, 0, 1, 1, 0]);
  const labels = ['blank', 'one / origin', 'end', 'mark+', 'mark−', '+1 [work]', '−1 [work]', '+1 total', '−1 total'];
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
