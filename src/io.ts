import type { Machine } from './compiler.ts';
import type { Frame } from './machine.ts';
import { TALLY } from './unary.ts';

const phaseLabels = { input: 'Input', working: 'Working tape', returning: 'Writing output', output: 'Output' };
const decimal = (value: number) => value.toLocaleString().replace('-', '−');
const ones = (count: number) => decimal(count) + (count === 1 ? ' one' : ' ones');

function rawWord(value: number) {
  const magnitude = Math.abs(value);
  const marks = '1'.repeat(Math.min(12, magnitude)) + (magnitude > 12 ? '…' : '');
  return [value < 0 ? '1' : '0', '0', marks, '0…'].filter(Boolean).join('  ');
}

export function setupTapeIO(root: HTMLElement) {
  const get = (id: string) => root.querySelector<HTMLElement>('#' + id)!;
  const live = get('live-io'), phase = get('io-phase'), value = get('io-value'), count = get('io-count');
  const sign = get('live-sign'), divider = get('live-divider'), bits = get('live-bits'), end = get('live-end');
  const binding = get('input-binding'), inputEncoding = get('input-encoding'), outputEncoding = get('output-encoding');
  const inputDescription = get('input-description'), outputDescription = get('output-description');
  const output = get('output'), call = get('result-call');

  function show(node: HTMLElement, text: string) {
    if (node.textContent !== text) node.textContent = text;
  }

  return (machine: Machine | undefined, frame: Frame | undefined, emptyMessage: string) => {
    live.hidden = inputEncoding.hidden = !machine || !frame;
    outputEncoding.hidden = frame?.output == null;
    output.classList.toggle('has-output', frame?.output != null);
    show(call, frame?.halted ? 'main(' + frame.input + ') =' : '');
    show(output, frame?.output == null ? 'Pending' : decimal(frame.output));
    if (!machine || !frame) {
      show(binding, '');
      show(inputDescription, emptyMessage);
      show(outputDescription, 'The result appears when the machine halts.');
      return;
    }

    const { io, input } = frame;
    const extent = io.tally + (io.contiguous ? 0 : 2);
    const length = Math.min(io.bits.length, extent);
    const preview = io.bits.slice(0, length).join('');
    live.dataset.phase = io.phase;
    show(phase, phaseLabels[io.phase]);
    show(sign, String(io.sign));
    sign.title = io.sign ? 'Negative sign' : 'Nonnegative sign';
    show(divider, String(io.divider));
    show(bits, preview + (extent > length ? '…' : ''));
    show(end, io.contiguous ? '0…' : '');
    end.title = io.contiguous ? 'First blank at @' + (TALLY + io.tally) : '';
    show(value, io.contiguous ? '= ' + decimal(io.sign && io.tally ? -io.tally : io.tally) : 'Copy in progress');
    show(count, ones(io.tally) + (io.contiguous ? '' : ' · temporary gap'));

    show(binding, machine.registers[machine.input].name + ' = ' + decimal(input));
    show(inputEncoding, rawWord(input));
    show(inputDescription, 'At @0 the sign is ' + (input < 0 ? '1 (negative)' : '0 (nonnegative)') +
      '. After the divider, ' + ones(Math.abs(input)) + ' ' + (Math.abs(input) === 1 ? 'gives' : 'give') + ' the magnitude.');
    if (frame.output == null) {
      show(outputDescription, 'The return value uses these same cells. At halt, read the sign at @0 and count ones from @2 to the first zero.');
    } else {
      show(outputEncoding, rawWord(frame.output));
      show(outputDescription, 'The head has returned to @0. The tally ends at the first zero, @' +
        decimal(TALLY + io.tally) + '.');
    }
  };
}
