import type { Machine } from './compiler.ts';
import type { Frame } from './machine.ts';

function chip(text: string, kind: string) {
  const span = document.createElement('span');
  span.className = 'io-' + kind;
  span.textContent = text;
  return span;
}

export function setupTapeIO(root: HTMLElement) {
  const get = (id: string) => root.querySelector<HTMLElement>('#' + id)!;
  const binding = get('input-binding'), encoding = get('input-encoding');
  const inputDescription = get('input-description'), outputDescription = get('output-description');
  const counts = get('return-counts'), positive = get('positive-count'), negative = get('negative-count');
  const output = get('output'), call = get('result-call');
  let lastArgument: number | undefined, lastParameter = '';

  function setText(node: HTMLElement, text: string) {
    if (node.textContent !== text) node.textContent = text;
  }

  return (machine: Machine | undefined, frame: Frame | undefined, emptyMessage: string) => {
    counts.hidden = !frame;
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

    const parameter = machine.registers[machine.input].name;
    if (frame.input !== lastArgument || parameter !== lastParameter) {
      lastArgument = frame.input; lastParameter = parameter;
      const count = Math.abs(frame.input), unit = frame.input < 0 ? '−1' : '1';
      binding.textContent = parameter + ' = ' + frame.input;
      const preview = [chip('⊢', 'boundary')];
      if (count > 5) preview.push(chip(unit, 'unit'), chip('× ' + count.toLocaleString(), 'repeat'));
      else for (let i = 0; i < count; i++) preview.push(chip(unit, 'unit'));
      preview.push(chip('⊣', 'boundary'));
      encoding.replaceChildren(...preview);
      inputDescription.textContent = count === 0
        ? 'Zero needs no input cells. The two boundary markers start next to each other.'
        : count.toLocaleString() + (count === 1 ? ' cell tagged ' : ' cells tagged ') + parameter +
          (count === 1 ? ' holds ' : ' each hold ') + unit + '. The head starts at ⊢.';
    }

    setText(positive, frame.positiveReturnCells.toLocaleString());
    setText(negative, frame.negativeReturnCells.toLocaleString());
    if (!frame.halted) {
      setText(outputDescription, 'Run or step to the end. Each cell tagged [return] adds 1 or subtracts 1 from the result.');
    } else if (frame.positiveReturnCells === 0 && frame.negativeReturnCells === 0) {
      setText(outputDescription, 'The machine halted with no [return] cells, so the result is 0.');
    } else {
      setText(outputDescription, 'At halt, the [return] cells across the whole tape give ' +
        frame.positiveReturnCells.toLocaleString() + ' − ' + frame.negativeReturnCells.toLocaleString() + ' = ' + frame.output + '.');
    }
  };
}
