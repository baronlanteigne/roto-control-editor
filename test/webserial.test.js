import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openTransport, connectRoto } from '../src/webserial.js';
import { RotoLink } from '../src/link.js';
import { cmd } from '../src/protocol.js';
import { FakeRoto } from '../src/demo.js';
import { readInfo, readSetupNames, readSetup } from '../src/device.js';
import { sampleSetup } from '../src/sample.js';

/**
 * A Web Serial port in Node: answers through a FakeRoto, or never (roto null).
 * Like Chrome, it writes through a ring of bufferSize bytes (default 255): a write that crosses the ring's end reaches
 * the device in two pieces. `pieces` records what the device received, write by write.
 */
class FakePort {
  constructor({ roto = null, openError = null, signalsError = null } = {}) {
    Object.assign(this, { roto, openError, signalsError, isOpen: false, closes: 0, readable: null, writable: null, pieces: [] });
  }

  getInfo() { return { usbVendorId: 0x2e8a, usbProductId: 0xf010 }; }

  async open({ bufferSize = 255 } = {}) {
    if (this.openError) throw this.openError;
    if (this.isOpen) throw new DOMException('The port is already open.', 'InvalidStateError');
    this.isOpen = true;
    this._newReadable();
    this.roto?.onData((bytes) => this.out?.enqueue(bytes));
    let written = 0;
    this.writable = new WritableStream({
      write: (bytes) => {
        for (let i = 0; i < bytes.length;) {
          const piece = bytes.slice(i, i + bufferSize - (written % bufferSize));
          this.pieces.push(piece);
          this.roto?.write(piece);
          i += piece.length;
          written += piece.length;
        }
      },
    });
  }

  _newReadable() {
    this.readable = new ReadableStream({ start: (c) => { this.out = c; } });
  }

  /** A framing error: the reader fails, and the port offers a new readable, as Chrome does. */
  glitch() {
    const old = this.out;
    this._newReadable();
    old.error(new DOMException('Framing error.', 'FramingError'));
  }

  /** The cable is pulled: the reader fails, and there's no readable any more. */
  unplug() {
    const old = this.out;
    this.readable = null;
    this.out = null;
    old.error(new DOMException('The device has been lost.', 'NetworkError'));
  }

  async setSignals() {
    if (this.signalsError) throw this.signalsError;
  }

  async close() {
    this.isOpen = false;
    this.closes++;
  }
}

test('keeps the port that answers, closes the silent one', async () => {
  const silent = new FakePort();
  const roto = new FakePort({ roto: new FakeRoto() });
  const got = await connectRoto([silent, roto], { timeoutMs: 30 });
  assert.equal(got.port, roto);
  assert.equal(got.firmware.version, '4.0.0');
  assert.equal(silent.isOpen, false);
  await got.transport.close();
  assert.equal(roto.isOpen, false);
});

test('a port that fails after opening is closed again, and the error says why', async () => {
  const port = new FakePort({ signalsError: new DOMException('Failed to set control signals.', 'NetworkError') });
  await assert.rejects(openTransport(port), /control signals/);
  assert.equal(port.isOpen, false);
});

test('a port that will not open: the message carries the browser\'s reason', async () => {
  const port = new FakePort({ openError: new DOMException('Failed to open serial port.', 'NetworkError') });
  await assert.rejects(connectRoto([port]), /Failed to open serial port\..*another program/s);
});

test('a request header never reaches Roto in pieces, wherever the browser\'s write ring ends', async () => {
  // Measured: Roto misreads a request whose 5-byte header arrives in two writes (FB, or the answer for another setup).
  // The check page's sequence put "get setup 40" at byte 254 of Chrome's 255-byte ring.
  const port = new FakePort({ roto: new FakeRoto({ withSample: true, fragile: true }) });
  const { link, transport } = await connectRoto([port]);
  await readInfo(link);
  for (let round = 0; round < 3; round++) assert.equal((await readSetupNames(link))[0], 'demo');
  assert.deepEqual(await readSetup(link, 0, 'demo'), { ...sampleSetup(), extra: {} });
  const padding = port.pieces.filter((p) => p.every((x) => x === 0));
  assert.ok(padding.length > 0 && padding.every((p) => p.length < 5), 'only short runs of zeros, only where needed');
  await transport.close();
});

/** Frame starts in what the device received (zeros between frames are padding), and the ring size used. */
function frameStarts(port, ring = 255) {
  const stream = port.pieces.flatMap((p) => [...p]);
  const starts = [];
  for (let i = 0; i < stream.length;) {
    if (stream[i] === 0) { i++; continue; }
    assert.equal(stream[i], 0x5a, `byte ${i} should start a frame`);
    starts.push(i);
    i += 5 + ((stream[i + 3] << 8) | stream[i + 4]);
  }
  return starts.map((s) => [s, Math.floor(s / ring) === Math.floor((s + 4) / ring)]);
}

function testFrame(length) {
  const data = new Uint8Array(length - 5).fill(0x11);
  return Uint8Array.from([0x5a, 0x02, 0x07, (length - 5) >> 8, (length - 5) & 0xff, ...data]);
}

test('headers stay whole for any frame length at any ring position, and for writes that overlap', async () => {
  const port = new FakePort();
  const transport = await openTransport(port);
  let seed = 7;
  const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const lengths = [];
  for (let i = 0; i < 3000; i++) {
    const a = 5 + random(238);
    const b = 5 + random(238);
    lengths.push(a, b);
    await Promise.all([transport.write(testFrame(a)), transport.write(testFrame(b))]);   // two at once
  }
  const starts = frameStarts(port);
  assert.equal(starts.length, lengths.length);
  assert.deepEqual(starts.filter(([, whole]) => !whole), []);
  await transport.close();
});

test('no answer: the message says to pick the other port', async () => {
  await assert.rejects(connectRoto([new FakePort()], { timeoutMs: 30 }), /No answer on that port/);
});

test('a read error the port survives: reading goes on', async () => {
  const port = new FakePort({ roto: new FakeRoto() });
  const transport = await openTransport(port);
  const link = new RotoLink(transport);
  assert.equal((await link.request(cmd.getFirmware())).version, '4.0.0');
  port.glitch();
  assert.equal((await link.request(cmd.getSetup(1))).name, 'SETUP 02');
  await transport.close();
});

test('closed says whether we closed the port or it went away', async () => {
  const ours = await openTransport(new FakePort({ roto: new FakeRoto() }));
  await ours.close();
  assert.deepEqual(await ours.closed, { byUs: true, error: null });
  const port = new FakePort({ roto: new FakeRoto() });
  const lost = await openTransport(port);
  port.unplug();
  const { byUs, error } = await lost.closed;
  assert.equal(byUs, false);
  assert.equal(error.name, 'NetworkError');
});
