import type { Machine } from './compiler.ts';
import type { Frame } from './machine.ts';
import { TALLY } from './unary.ts';

const phaseLabels = { input: 'Input on tape', working: 'Working cells', returning: 'Preparing output', output: 'Output on tape' };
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
  const liveCall = get('io-call'), caption = get('io-caption');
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
    const argument = decimal(input), functionCall = 'main(' + argument + ')';
    const extent = io.tally + (io.contiguous ? 0 : 2);
    const length = Math.min(io.bits.length, extent);
    const preview = io.bits.slice(0, length).join('');
    live.dataset.phase = io.phase;
    show(phase, phaseLabels[io.phase]);
    show(liveCall, functionCall);
    show(sign, String(io.sign));
    sign.title = io.sign ? 'Negative sign' : 'Nonnegative sign';
    show(divider, String(io.divider));
    show(bits, preview + (extent > length ? '…' : ''));
    show(end, io.contiguous ? '0…' : '');
    end.title = io.contiguous ? 'First blank at @' + (TALLY + io.tally) : '';
    if (io.phase === 'input' || frame.output !== null) {
      show(value, '= ' + decimal(frame.output ?? input));
      show(count, ones(io.tally) + (io.sign ? ' · negative' : ''));
      show(caption, frame.output === null
        ? 'You entered ' + argument + ', so the browser ' + (input === 0 ? 'left the cells from @2 blank.'
          : 'wrote ' + ones(Math.abs(input)) + ' starting at @2.') + ' The answer will use these same cells.'
        : 'These cells started with ' + argument + '. They now hold ' + decimal(frame.output) + ', the number returned by ' + functionCall + '.');
    } else {
      show(value, io.contiguous ? ones(io.tally) : 'Copy in progress');
      show(count, io.contiguous ? 'Output pending' : ones(io.tally) + ' · temporary gap');
      let action = 'The machine is using these cells while it works.';
      if (!io.contiguous) action = 'The machine leaves a temporary gap to remember which ones it has copied.';
      else if (io.phase === 'returning') action = 'The machine is preparing the return value.';
      show(caption, action + ' When it stops, these same cells hold the output.');
    }

    show(binding, machine.registers[machine.input].name + ' = ' + decimal(input));
    show(inputEncoding, rawWord(input));
    show(inputDescription, input === 0 ? 'At @2 the first cell is already 0, so the number is zero.'
      : 'Skip the divider at @1. From @2, count ' + ones(Math.abs(input)) + ' before the first 0. ' +
        (input < 0 ? 'The 1 at @0 makes the number negative.' : 'The 0 at @0 gives it a positive sign.'));
    if (frame.output == null) {
      show(outputDescription, 'Run until the machine stops. The browser will read the answer from the same cells that started with ' + argument + '.');
    } else {
      show(outputEncoding, rawWord(frame.output));
      show(outputDescription, 'Read the sign at @0, then count from @2. The first zero is at @' +
        decimal(TALLY + io.tally) + ', so there ' + (io.tally === 1 ? 'is ' : 'are ') + ones(io.tally) + '.');
    }
  };
}
