// Minecraft Java Edition Server List Ping (status protocol).
// Node.js standard library only. Nothing in this file knows about MISTL.
//
// Packet format: VarInt length, then VarInt packet id, then the packet data.
// Flow: Handshake (next state 1) + Status Request -> Status Response (JSON)
//       Ping Request (8-byte payload)             -> Pong Response (same payload)

import { createConnection } from 'node:net';
import { performance } from 'node:perf_hooks';

export const DEFAULT_MAX_PACKET_BYTES = 262144;

/** Error with a short, fixed code. The code is the only thing that ends up in reports. */
export class ProtocolError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

// ---------- VarInt ----------

export function encodeVarInt(value) {
  if (!Number.isInteger(value) || value < -2147483648 || value > 2147483647) {
    throw new RangeError('VarInt must be a 32-bit integer');
  }
  let v = value >>> 0;
  const bytes = [];
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    bytes.push(b);
  } while (v !== 0);
  return Buffer.from(bytes);
}

/**
 * Decode a VarInt at `offset`.
 * @returns {{value: number, size: number} | null} null if more bytes are needed.
 * @throws {ProtocolError} 'bad_varint' if it is longer than 5 bytes.
 */
export function decodeVarInt(buf, offset = 0) {
  let result = 0;
  for (let i = 0; i < 5; i++) {
    if (offset + i >= buf.length) return null;
    const b = buf[offset + i];
    result |= (b & 0x7f) << (7 * i);
    if ((b & 0x80) === 0) return { value: result | 0, size: i + 1 };
  }
  throw new ProtocolError('bad_varint');
}

// ---------- Building packets ----------

export function encodeString(text) {
  const bytes = Buffer.from(String(text), 'utf8');
  return Buffer.concat([encodeVarInt(bytes.length), bytes]);
}

export function encodePacket(id, ...parts) {
  const body = Buffer.concat([encodeVarInt(id), ...parts]);
  return Buffer.concat([encodeVarInt(body.length), body]);
}

/** Handshake with next state 1 (status). Protocol version -1 is the usual value for pinging. */
export function buildHandshake({ host, port, protocolVersion = -1 }) {
  const portBuf = Buffer.alloc(2);
  portBuf.writeUInt16BE(port);
  return encodePacket(0x00, encodeVarInt(protocolVersion), encodeString(host), portBuf, encodeVarInt(1));
}

export function buildStatusRequest() {
  return encodePacket(0x00);
}

export function buildPingRequest(payload) {
  const buf = Buffer.alloc(8);
  buf.writeBigInt64BE(BigInt.asIntN(64, BigInt(payload)));
  return encodePacket(0x01, buf);
}

// ---------- Reading packets ----------

/**
 * Collects received chunks and returns complete packets.
 * Handles packets split across chunks and several packets in one chunk.
 */
export class PacketReader {
  constructor(maxPacketBytes = DEFAULT_MAX_PACKET_BYTES) {
    this.max = maxPacketBytes;
    this.buf = Buffer.alloc(0);
  }

  /** @returns {{id: number, data: Buffer}[]} @throws {ProtocolError} */
  push(chunk) {
    this.buf = this.buf.length === 0 ? Buffer.from(chunk) : Buffer.concat([this.buf, chunk]);
    const packets = [];
    for (;;) {
      const len = decodeVarInt(this.buf, 0);
      if (!len) break;
      if (len.value <= 0) throw new ProtocolError('bad_length');
      if (len.value > this.max) throw new ProtocolError('packet_too_large');
      if (this.buf.length < len.size + len.value) break;
      const body = this.buf.subarray(len.size, len.size + len.value);
      this.buf = this.buf.subarray(len.size + len.value);
      const id = decodeVarInt(body, 0);
      if (!id) throw new ProtocolError('bad_packet');
      packets.push({ id: id.value, data: body.subarray(id.size) });
    }
    return packets;
  }
}

/**
 * Check a Status Response. Returns only the size of the JSON text, never its content
 * (it contains the server description and may contain player names).
 */
export function parseStatusResponse(packet) {
  if (packet.id !== 0x00) throw new ProtocolError('unexpected_packet');
  const len = decodeVarInt(packet.data, 0);
  if (!len || len.value < 0 || len.size + len.value > packet.data.length) throw new ProtocolError('bad_length');
  const text = packet.data.subarray(len.size, len.size + len.value).toString('utf8');
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    throw new ProtocolError('bad_json');
  }
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) throw new ProtocolError('bad_json');
  return { jsonBytes: len.value };
}

export function parsePong(packet, expectedPayload) {
  if (packet.id !== 0x01) throw new ProtocolError('unexpected_packet');
  if (packet.data.length !== 8) throw new ProtocolError('bad_pong');
  if (packet.data.readBigInt64BE(0) !== BigInt.asIntN(64, BigInt(expectedPayload))) {
    throw new ProtocolError('bad_pong');
  }
}

/** Reduce any error to a short code. Messages (which can contain addresses) are dropped. */
export function errorCode(error) {
  if (error instanceof ProtocolError) return error.code;
  if (error && typeof error.code === 'string' && /^E[A-Z0-9_]+$/.test(error.code)) return error.code;
  return 'error';
}

function round(ms) {
  return Math.round(ms * 100) / 100;
}

let payloadCounter = 0;

/**
 * One Server List Ping attempt. Never rejects; always ends within `timeoutMs`.
 *
 * @returns {Promise<{result: 'ok'|'failed'|'timeout', connect_ms: number|null, status_ms: number|null,
 *   ping_ms: number|null, error: string|null, failed_at: string|null}>}
 */
export function probe({
  host = '127.0.0.1',
  port = 25565,
  timeoutMs = 5000,
  maxPacketBytes = DEFAULT_MAX_PACKET_BYTES,
  connect = createConnection,
  now = () => performance.now(),
  pingPayload,
} = {}) {
  return new Promise((resolve) => {
    const out = { result: 'failed', connect_ms: null, status_ms: null, ping_ms: null, error: null, failed_at: null };
    const reader = new PacketReader(maxPacketBytes);
    const payload = pingPayload ?? BigInt(Date.now()) * 1000n + BigInt(payloadCounter++ % 1000);
    let stage = 'connect';
    let done = false;
    let socket = null;
    let tStage = 0;

    const finish = (result, error = null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      out.result = result;
      if (result !== 'ok') {
        out.error = error;
        out.failed_at = stage;
      }
      if (socket) {
        try {
          socket.destroy();
        } catch {
          // ignore
        }
      }
      resolve(out);
    };

    const timer = setTimeout(() => finish('timeout', 'timeout'), timeoutMs);
    const t0 = now();

    try {
      socket = connect({ host, port });
    } catch (e) {
      finish('failed', errorCode(e));
      return;
    }

    socket.on('connect', () => {
      if (done) return;
      out.connect_ms = round(now() - t0);
      stage = 'status';
      tStage = now();
      socket.setNoDelay?.(true);
      socket.write(Buffer.concat([buildHandshake({ host, port }), buildStatusRequest()]));
    });

    socket.on('data', (chunk) => {
      if (done) return;
      let packets;
      try {
        packets = reader.push(chunk);
      } catch (e) {
        finish('failed', errorCode(e));
        return;
      }
      for (const packet of packets) {
        if (done) return;
        try {
          if (stage === 'status') {
            parseStatusResponse(packet);
            out.status_ms = round(now() - tStage);
            stage = 'ping';
            tStage = now();
            socket.write(buildPingRequest(payload));
          } else if (stage === 'ping') {
            parsePong(packet, payload);
            out.ping_ms = round(now() - tStage);
            finish('ok');
            return;
          } else {
            throw new ProtocolError('unexpected_packet');
          }
        } catch (e) {
          finish('failed', errorCode(e));
          return;
        }
      }
    });

    socket.on('error', (e) => finish('failed', errorCode(e)));
    socket.on('end', () => finish('failed', 'closed'));
    socket.on('close', () => finish('failed', 'closed'));
  });
}
