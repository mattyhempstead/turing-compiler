import { compile } from './compiler.ts';
import type { Machine, TapeMode } from './compiler.ts';
import { SourceError } from './language.ts';
import { Simulator } from './machine.ts';
import type { Frame } from './machine.ts';

export type Command =
  | { type: 'tape-window'; radius: number; center: number | null }
  | { type: 'compile'; version: number; source: string; input: number; mode: TapeMode }
  | { type: 'reset'; version: number; input: number }
  | { type: 'run' | 'speed'; version: number; rate: number }
  | { type: 'step' | 'pause'; version: number };
export type Update =
  | { type: 'built'; version: number; machine: Machine }
  | { type: 'frame'; version: number; frame: Frame; running: boolean }
  | { type: 'error'; version: number; message: string; line?: number };

let machine: Machine | undefined;
let sim: Simulator | undefined;
let version = 0;
let running = false;
let rate = 1;
let tapeRadius = 5;
let tapeCenter: number | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const send = (msg: Update) => self.postMessage(msg);
function stop() { running = false; clearTimeout(timer); }
function publish() { if (sim) send({ type: 'frame', version, frame: sim.frame(tapeRadius, tapeCenter ?? sim.head), running }); }
function error(e: unknown) {
  stop();
  send({ type: 'error', version, message: e instanceof Error ? e.message : String(e),
    line: e instanceof SourceError ? e.line : undefined });
}
function tick() {
  if (!running || !sim) return;
  try {
    const until = performance.now() + 12;
    // Slow modes expose individual moves. Fast modes still yield to Pause and Reset.
    const batch = [1, 16, 240, 12000][rate];
    for (let i = 0; i < batch && !sim.halted; i++) {
      sim.step();
      if ((i & 127) === 127 && performance.now() > until) break;
    }
    if (sim.halted) stop();
    publish();
    if (running) timer = setTimeout(tick, [140, 35, 16, 8][rate]);
  } catch (e) { error(e); }
}
self.onmessage = ({ data: cmd }: MessageEvent<Command>) => {
  try {
    if (cmd.type === 'tape-window') {
      tapeRadius = cmd.radius;
      tapeCenter = cmd.center;
      publish();
      return;
    }
    if (cmd.type === 'compile') {
      stop(); version = cmd.version; sim = undefined; machine = undefined;
      machine = compile(cmd.source, cmd.mode);
      sim = new Simulator(machine, cmd.input);
      send({ type: 'built', version, machine }); publish();
      return;
    }
    if (cmd.version !== version || !machine || !sim) return;
    switch (cmd.type) {
      case 'reset': stop(); sim = new Simulator(machine, cmd.input); publish(); break;
      case 'step': stop(); sim.step(); publish(); break;
      case 'run': rate = cmd.rate; if (!running && !sim.halted) { running = true; tick(); } break;
      case 'speed': rate = cmd.rate; break;
      case 'pause': stop(); publish(); break;
    }
  } catch (e) { error(e); }
};
