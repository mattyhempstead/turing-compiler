import { LEFT, RIGHT, negative, positive } from './compiler.ts';
import type { Machine } from './compiler.ts';
import { displaySymbol } from './inspect.ts';
import type { Frame } from './machine.ts';

function codeChip(m: Machine, id: number) {
  const symbol = displaySymbol(m, id);
  const span = document.createElement('span');
  span.className = 'io-' + symbol.kind;
  const code = document.createElement('b'), label = document.createElement('small');
  code.textContent = String(id);
  label.textContent = symbol.label;
  span.append(code, label);
  return span;
}

const cellCount = (n: number) => n.toLocaleString() + (n === 1 ? ' cell' : ' cells');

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
      const units = count > 5 ? [unit + ' repeated ' + count.toLocaleString() + ' times'] : Array(count).fill(unit);
      encoding.setAttribute('aria-label', 'Starting tape codes, in order, ' + [LEFT, ...units, RIGHT].join(', '));
      inputDescription.textContent = count === 0
        ? 'Zero puts the two boundary codes next to each other. The head starts at @0.'
        : 'Each cell with code ' + unit + ' contributes ' + (frame.input < 0 ? '−1' : '+1') + ' to ' + parameter +
          '. The head starts at @0 on boundary code ' + LEFT + '.';
      setText(posCode, 'Code ' + pos);
      setText(negCode, 'Code ' + neg);
    }

    setText(posCount, cellCount(frame.positiveReturnCells));
    setText(negCount, cellCount(frame.negativeReturnCells));
    if (!frame.halted) {
      setText(outputDescription, 'For [return], count cells with code ' + pos + ' as +1 and code ' + neg +
        ' as −1. At halt, their sum is the result.');
    } else {
      setText(outputDescription, 'Across the whole tape, cells with code ' + pos + ' count as +1 and code ' + neg +
        ' as −1. The result is ' + frame.positiveReturnCells.toLocaleString() + ' − ' + frame.negativeReturnCells.toLocaleString() + ' = ' + frame.output + '.');
    }
  };
}
