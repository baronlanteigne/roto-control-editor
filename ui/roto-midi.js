// Roto's MIDI output through Web MIDI: only to find the control that was turned or pressed. Nothing is ever sent.

/** Roto's input among Web MIDI's: "Roto-Control" on Windows (measured 2026-12-19). */
export const isRotoInput = (port) => /roto/i.test(port.name ?? '');

export class RotoMidi {
  /** onMidi(data): a message. onState(text, bad): what to tell the person. */
  constructor({ onMidi, onState }) {
    Object.assign(this, { onMidi, onState, access: null, on: false });
  }

  async start() {
    if (!navigator.requestMIDIAccess) throw new Error('This browser has no Web MIDI: use Chrome or Edge on a computer');
    this.on = true;
    this.access ??= await navigator.requestMIDIAccess();
    this.access.onstatechange = (e) => { if (e.port.type === 'input' && isRotoInput(e.port)) this._attach(); };
    await this._attach();
  }

  stop() {
    this.on = false;
    for (const port of this.access?.inputs.values() ?? []) {
      port.onmidimessage = null;
      port.close();
    }
  }

  async _attach() {
    if (!this.on) return;
    const ports = [...this.access.inputs.values()].filter((p) => isRotoInput(p) && p.state === 'connected');
    if (!ports.length) return this.onState('No Roto MIDI port found', true);
    for (const port of ports) {
      try {
        await port.open();   // open already: does nothing
      } catch {
        this.onState(`Couldn't open "${port.name}": another program may hold it`, true);
        continue;
      }
      if (this.on) port.onmidimessage = (e) => this.onMidi(e.data);
    }
  }
}
