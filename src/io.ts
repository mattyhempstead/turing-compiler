import { LEFT, RIGHT, negative, positive } from './compiler.ts';
import type { Machine } from './compiler.ts';
import { unitSymbol } from './inspect.ts';
import { blockBits } from './binary.ts';
import type { Frame } from './machine.ts';

const encoded = (m: Machine, id: number) => m.binary ? blockBits(id, m.binary.width) : String(id);
function codeChip(m: Machine, id: number) {
  const symbol = unitSymbol(m, id);
  const span = document.createElement('span');
  span.className = 'io-' + symbol.kind;
  const code = document.createElement('b'), label = document.createElement('small');
  code.textContent = encoded(m, id);
  label.textContent = symbol.label;
  span.append(code, label);
  return span;
}

const quantity = (n: number, unit: string) => n.toLocaleString() + ' ' + unit + (n === 1 ? '' : 's');

export function setupTapeIO(root: HTMLElement) {
  const get = (id: string) => root.querySelector<HTMLElement>('#' + id)!;
  const binding = get('input-binding'), encoding = get('input-encoding');
  const inputDescription = get('input-description'), outputDescription = get('output-description');
  const counts = get('return-counts'), posCount = get('positive-count'), negCount = get('negative-count');
  const posCode = get('positive-code'), negCode = get('negative-code');
  const output = get('output'), call = get('result-call');
  let lastArgument: number | undefined, lastMachine: Machine | undefined;

  function setText(node: HTMLElement, text: string) {
    if (node.textContent !== text) node.textContent = text;
  }

  return (machine: Machine | undefined, frame: Frame | undefined, emptyMessage: string) => {
    counts.hidden = encoding.hidden = !machine || !frame;
    output.classList.toggle('has-output', frame?.output != null);
    setText(call, frame?.halted ? 'main(' + frame.input + ') =' : '');
    setText(output, frame?.output == null ? 'Pending' : String(frame.output));
    if (!machine || !frame) {
      lastArgument = undefined;
      binding.textContent = ''; encoding.replaceChildren();
      setText(inputDescription, emptyMessage);
      setText(outputDescription, 'The result appears when the machine halts.');
      return;
    }

    const pos = positive(machine.output), neg = negative(machine.output);
    const group = machine.binary ? 'block' : 'cell';
    const prefix = machine.binary ? 'Block ' : 'Code ';
    const plus = encoded(machine, pos), minus = encoded(machine, neg);
    if (frame.input !== lastArgument || machine !== lastMachine) {
      lastArgument = frame.input; lastMachine = machine;
      const parameter = machine.registers[machine.input].name;
      const count = Math.abs(frame.input), unit = frame.input < 0 ? negative(machine.input) : positive(machine.input);
      binding.textContent = parameter + ' = ' + frame.input;
      const preview = [codeChip(machine, LEFT)];
      if (count > 5) {
        const repeat = document.createElement('span');
        repeat.className = 'io-repeat';
        repeat.textContent = '× ' + count.toLocaleString();
        preview.push(codeChip(machine, unit), repeat);
      } else {
        for (let i = 0; i < count; i++) preview.push(codeChip(machine, unit));
      }
      preview.push(codeChip(machine, RIGHT));
      encoding.replaceChildren(...preview);
      const word = encoded(machine, unit);
      const units = count > 5 ? [word + ' repeated ' + count.toLocaleString() + ' times'] : Array(count).fill(word);
      encoding.setAttribute('aria-label', (machine.binary ? 'Starting bit blocks' : 'Starting tape codes') + ', in order, ' +
        [encoded(machine, LEFT), ...units, encoded(machine, RIGHT)].join(', '));
      inputDescription.textContent = count === 0
        ? 'Zero puts the two boundaries next to each other. The head starts at @0.'
        : 'Each ' + (machine.binary ? word + ' block' : 'cell with code ' + word) + ' contributes ' +
          (frame.input < 0 ? '−1' : '+1') + ' to ' + parameter + '. The head starts at @0.';
      setText(posCode, prefix + plus);
      setText(negCode, prefix + minus);
    }

    setText(posCount, quantity(frame.positiveReturnCells, group));
    setText(negCount, quantity(frame.negativeReturnCells, group));
    if (!frame.halted) {
      setText(outputDescription, 'For [return], count ' + (machine.binary ? 'completed blocks' : 'cells') + ' equal to ' + plus +
        ' as +1 and ' + minus + ' as −1. At halt, their sum is the result.');
    } else {
      setText(outputDescription, 'Across the whole tape, ' + group + 's equal to ' + plus + ' count as +1 and ' + minus +
        ' as −1. The result is ' + frame.positiveReturnCells.toLocaleString() + ' − ' + frame.negativeReturnCells.toLocaleString() + ' = ' + frame.output + '.');
    }
  };
}
