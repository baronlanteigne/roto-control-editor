import { RotoLink } from './link.js';
import { cmd } from './protocol.js';

export const ROTO_FILTER = { usbVendorId: 0x2e8a, usbProductId: 0xf010 };

export function isRotoPort(port) {
  const info = port.getInfo();
  return info.usbVendorId === ROTO_FILTER.usbVendorId && info.usbProductId === ROTO_FILTER.usbProductId;
}

// Chrome writes through a ring of bufferSize bytes, and a write that crosses the ring's end reaches Roto in two pieces.
// Roto misreads a request whose 5-byte header comes in two pieces (measured: FB, or the answer for another setup), but
// is fine with a split after the header and ignores zero bytes between requests. So when fewer than 5 bytes are left
// before the ring's end, the transport sends that many zeros first and the request starts a fresh lap.
const WRITE_RING = 255;   // bufferSize, passed explicitly: Chrome's default, measured
const HEADER = 5;

/** A Web Serial port as a transport { write, onData, close, closed }. */
export async function openTransport(port) {
  await port.open({ baudRate: 115200, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none', bufferSize: WRITE_RING });
  let writer;
  let reader;
  try {
    await port.setSignals({ dataTerminalReady: true, requestToSend: true });
    writer = port.writable.getWriter();
    reader = port.readable.getReader();
  } catch (e) {
    writer?.releaseLock();
    await port.close().catch(() => {});   // don't leave it open: the next try would find it "in use"
    throw e;
  }
  let listener = () => {};
  let closing = false;
  /** Resolves when reading stops: { byUs: true, error: null } after close(), or { byUs: false, error } (unplugged). */
  const closed = (async () => {
    for (;;) {
      let error = null;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (!value?.length) continue;
          try {
            listener(value);
          } catch (e) {
            console.error(e);   // a bug upstream must not stop reading the port
          }
        }
      } catch (e) {
        error = e;
      } finally {
        reader.releaseLock();
      }
      if (closing) return { byUs: true, error: null };
      // A framing or parity error, a break or an overrun leaves the port open with a new readable: read on.
      if (!error || !port.readable) return { byUs: false, error };
      try {
        reader = port.readable.getReader();
      } catch (e) {
        return { byUs: false, error: e };
      }
    }
  })();
  let offset = 0;   // where the next byte lands in the write ring
  function write(bytes) {
    // Position and both writes are settled before any await: the writer queues them in call order, so writes that
    // overlap (a request sent while a timed-out one is still being written) keep the count right.
    const room = WRITE_RING - offset;
    const pad = room < HEADER ? writer.write(new Uint8Array(room)) : null;
    offset = (offset + (pad ? room : 0) + bytes.length) % WRITE_RING;
    return Promise.all([pad, writer.write(bytes)]);
  }
  return {
    write,
    onData: (fn) => { listener = fn; },
    closed,
    async close() {
      closing = true;
      await reader.cancel().catch(() => {});
      await closed;
      writer.releaseLock();
      await port.close().catch(() => {});
    },
  };
}

/** Tries each port; keeps the first that answers GET FW. Roto's second port stays silent and gets that one probe only. */
export async function connectRoto(ports, { timeoutMs = 500, onMessage } = {}) {
  let openError = null;
  for (const port of ports) {
    let transport = null;
    try {
      transport = await openTransport(port);
      const link = new RotoLink(transport, { timeoutMs, onMessage });
      const firmware = await link.request(cmd.getFirmware());
      return { port, transport, link, firmware };
    } catch (e) {
      if (!transport) openError = e;   // it didn't open (or set up): say why
      await transport?.close();
    }
  }
  if (openError) {
    throw new Error(`Couldn't open the port: ${openError.message} If another program holds it (ROTO-SETUP, or this page `
      + 'in another tab), close it, then Connect again.');
  }
  throw new Error('No answer on that port. ROTO-CONTROL shows two ports: Connect again and choose the other one.');
}
