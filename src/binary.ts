import type { Direction, Machine, Rule, State } from './compiler.ts';
import { SourceError } from './language.ts';

export function blockBits(code: number, width: number) {
  return code.toString(2).padStart(width, '0');
}

// At each original state the head is on the first (most significant) bit of a block.
// The generated states and their single-cell rules are all that the runner executes.
export function toBinary(original: Machine): Machine {
  const width = Math.max(1, Math.ceil(Math.log2(original.alphabet.length)));
  const last = width - 1;
  const bit = (code: number, offset: number) => (code >> (last - offset)) & 1;
  const states: State[] = original.states.map(s => ({ label: s.label, line: s.line, rules: [null, null] }));

  for (const [root, source] of original.states.entries()) {
    function add(label: string, rules: (Rule | null)[] = [null, null]) {
      if ((states.length + 1) * 2 > 600_000) {
        throw new SourceError(source.line, 'The binary table exceeds the interactive compiler capacity. Try Multi-symbol or a smaller program.');
      }
      states.push({ label, line: source.line, rules });
      return states.length - 1;
    }

    // Movement tails are shared by rules heading to the same state from the same offset.
    const moves = new Map<string, number>();
    function travel(distance: number, target: number): number {
      if (distance === 0) return target;
      const key = target + '/' + distance;
      const known = moves.get(key);
      if (known !== undefined) return known;
      const move = Math.sign(distance) as Direction;
      const next = travel(distance - move, target);
      const q = add('Align head ' + (move < 0 ? 'left' : 'right'), [[0, move, next], [1, move, next]]);
      moves.set(key, q);
      return q;
    }
    function finish(write: number, distance: number, target: number): Rule {
      const move = Math.sign(distance) as Direction;
      return [write, move, travel(distance - move, target)];
    }

    source.rules.forEach((rule, read) => {
      if (!rule) return;
      // Shared prefixes remember the bits read so far in the finite control.
      let q = root;
      for (let offset = 0; offset < last; offset++) {
        const b = bit(read, offset);
        const edge = states[q].rules[b] ??= [b, 1, add('Read bit ' + (offset + 2) + '/' + width)];
        q = edge[2];
      }
      const [write, move, target] = rule;
      const destination = move * width; // Relative to the first bit of this block.
      if (read === write) {
        states[q].rules[bit(read, last)] = finish(bit(write, last), destination - last, target);
        return;
      }
      // Build the write pass backwards. It executes from the last bit to the first.
      let action = finish(bit(write, 0), destination, target);
      for (let offset = 1; offset < width; offset++) {
        const back = add('Write bit ' + offset + '/' + width, [action, action]);
        states[back].writingBlock = true;
        action = [bit(write, offset), -1, back];
      }
      states[q].rules[bit(read, last)] = action;
    });
  }
  return { ...original, alphabet: ['0', '1'], binary: { width, symbols: original.alphabet }, states,
    transitions: states.reduce((sum, s) => sum + s.rules.filter(Boolean).length, 0) };
}
