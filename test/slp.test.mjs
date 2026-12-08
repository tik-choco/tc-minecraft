import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import {
  PacketReader,
  ProtocolError,
  buildHandshake,
  buildPingRequest,
  buildStatusRequest,
  decodeVarInt,
  encodePacket,
  encodeString,
  encodeVarInt,
  errorCode,
  parsePong,
  parseStatusResponse,
  probe,
} from '../src/slp.mjs';

const hex = (b) => Buffer.from(b).toString('hex');

// ---------- VarInt ----------

const VARINTS = [
  [0, '00'],
  [1, '01'],
  [127, '7f'],
  [128, '8001'],
  [255, 'ff01'],
  [25565, 'ddc701'],
  [2097151, 'ffff7f'],
  [2147483647, 'ffffffff07'],
  [-1, 'ffffffff0f'],
  [-2147483648, '8080808008'],
];

test('VarInt encodes known values', () => {
  for (const [value, expected] of VARINTS) assert.equal(hex(encodeVarInt(value)), expected, String(value));
});

test('VarInt decodes known values and reports the size', () => {
  for (const [value, encoded] of VARINTS) {
    const buf = Buffer.from(encoded + 'aa', 'hex');
    assert.deepEqual(decodeVarInt(buf, 0), { value, size: encoded.length / 2 });
  }
  assert.deepEqual(decodeVarInt(Buffer.from('ff8001', 'hex'), 1), { value: 128, size: 2 });
});

test('VarInt returns null when more bytes are needed', () => {
  assert.equal(decodeVarInt(Buffer.alloc(0)), null);
  assert.equal(decodeVarInt(Buffer.from('80', 'hex')), null);
  assert.equal(decodeVarInt(Buffer.from('ffffffff', 'hex')), null);
});

test('VarInt longer than 5 bytes is rejected', () => {
  assert.throws(() => decodeVarInt(Buffer.from('ffffffffff01', 'hex')), (e) => e.code === 'bad_varint');
});

test('VarInt rejects values outside 32 bits', () => {
  assert.throws(() => encodeVarInt(2 ** 31), RangeError);
  assert.throws(() => encodeVarInt(1.5), RangeError);
});

// ---------- Building packets ----------

test('handshake packet has the expected bytes', () => {
  const p = buildHandshake({ host: 'a', port: 25565 });
  // length 11 | id 00 | protocol -1 (5 bytes) | "a" | port 63dd | next state 1
  assert.equal(hex(p), '0b' + '00' + 'ffffffff0f' + '0161' + '63dd' + '01');
});

test('status request and ping request', () => {
  assert.equal(hex(buildStatusRequest()), '0100');
  assert.equal(hex(buildPingRequest(1n)), '0901' + '0000000000000001');
  assert.equal(hex(buildPingRequest(-1n)), '0901' + 'ffffffffffffffff');
});

test('string uses the UTF-8 byte length', () => {
  assert.equal(hex(encodeString('é')), '02c3a9');
});

// ---------- Reading packets ----------

function statusPacket(json) {
  return encodePacket(0x00, encodeString(typeof json === 'string' ? json : JSON.stringify(json)));
}

test('reader handles a packet split into single bytes', () => {
  const json = JSON.stringify({ version: { name: 'x', protocol: 1 } });
  const packet = statusPacket(json);
  const reader = new PacketReader();
  const got = [];
  for (const byte of packet) got.push(...reader.push(Buffer.from([byte])));
  assert.equal(got.length, 1);
  assert.equal(got[0].id, 0);
  assert.deepEqual(parseStatusResponse(got[0]), { jsonBytes: Buffer.byteLength(json) });
});

test('reader returns several packets from one chunk and keeps the remainder', () => {
  const a = encodePacket(0x01, Buffer.alloc(8));
  const b = statusPacket({});
  const reader = new PacketReader();
  const got = reader.push(Buffer.concat([a, b, b.subarray(0, 2)]));
  assert.deepEqual(
    got.map((p) => p.id),
    [1, 0],
  );
  assert.deepEqual(reader.push(b.subarray(2)).map((p) => p.id), [0]);
});

test('reader rejects zero length', () => {
  assert.throws(() => new PacketReader().push(Buffer.from('00', 'hex')), (e) => e.code === 'bad_length');
});

test('reader rejects negative length', () => {
  assert.throws(() => new PacketReader().push(encodeVarInt(-5)), (e) => e.code === 'bad_length');
});

test('reader rejects a declared length over the limit before receiving it', () => {
  const reader = new PacketReader(100);
  assert.throws(() => reader.push(encodeVarInt(101)), (e) => e.code === 'packet_too_large');
  assert.deepEqual(new PacketReader(100).push(Buffer.concat([encodeVarInt(100), Buffer.alloc(100)])).length, 1);
});

test('reader rejects a broken length VarInt', () => {
  assert.throws(() => new PacketReader().push(Buffer.from('ffffffffff', 'hex')), (e) => e.code === 'bad_varint');
});

test('status response: wrong id, bad string length, bad JSON', () => {
  assert.throws(() => parseStatusResponse({ id: 1, data: Buffer.alloc(0) }), (e) => e.code === 'unexpected_packet');
  assert.throws(
    () => parseStatusResponse({ id: 0, data: Buffer.concat([encodeVarInt(50), Buffer.from('{}')]) }),
    (e) => e.code === 'bad_length',
  );
  assert.throws(() => parseStatusResponse({ id: 0, data: encodeString('{not json') }), (e) => e.code === 'bad_json');
  assert.throws(() => parseStatusResponse({ id: 0, data: encodeString('[1]') }), (e) => e.code === 'bad_json');
  assert.throws(() => parseStatusResponse({ id: 0, data: encodeString('null') }), (e) => e.code === 'bad_json');
});

test('pong must echo the payload', () => {
  const data = Buffer.alloc(8);
  data.writeBigInt64BE(42n);
  parsePong({ id: 1, data }, 42n);
  assert.throws(() => parsePong({ id: 1, data }, 43n), (e) => e.code === 'bad_pong');
  assert.throws(() => parsePong({ id: 1, data: Buffer.alloc(4) }, 0n), (e) => e.code === 'bad_pong');
  assert.throws(() => parsePong({ id: 0, data }, 42n), (e) => e.code === 'unexpected_packet');
});

test('error codes never carry messages', () => {
  assert.equal(errorCode(new ProtocolError('bad_json')), 'bad_json');
  const e = new Error('connect ECONNREFUSED 192.0.2.1:25565');
  e.code = 'ECONNREFUSED';
  assert.equal(errorCode(e), 'ECONNREFUSED');
  assert.equal(errorCode(new Error('host.example failed')), 'error');
});

// ---------- probe() with a fake socket (no ports) ----------

const SECRET_DESCRIPTION = 'Secret Server Description';
const SECRET_PLAYER = 'SecretPlayerName';
const STATUS = {
  version: { name: '1.21', protocol: 767 },
  players: { max: 10, online: 1, sample: [{ name: SECRET_PLAYER, id: '00000000-0000-0000-0000-000000000000' }] },
  description: { text: SECRET_DESCRIPTION },
};

/**
 * Fake socket. `server(socket, written)` is called after each write with all bytes written so far,
 * and can call socket.send(...chunks) to deliver data in pieces.
 */
function fakeConnect({ server = () => {}, connect = true, error } = {}) {
  const calls = [];
  const factory = (opts) => {
    calls.push(opts);
    const s = new EventEmitter();
    s.written = [];
    s.destroyed = false;
    s.setNoDelay = () => {};
    s.write = (buf) => {
      s.written.push(Buffer.from(buf));
      setImmediate(() => server(s, s.written));
      return true;
    };
    s.destroy = () => {
      if (s.destroyed) return;
      s.destroyed = true;
      setImmediate(() => s.emit('close'));
    };
    s.send = (...chunks) => {
      for (const c of chunks) if (!s.destroyed) s.emit('data', Buffer.from(c));
    };
    setImmediate(() => {
      if (error) s.emit('error', error);
      else if (connect) s.emit('connect');
    });
    return s;
  };
  factory.calls = calls;
  return factory;
}

function pongFor(written) {
  // last write is the ping request: 09 01 + 8 bytes
  const ping = written[written.length - 1];
  return encodePacket(0x01, ping.subarray(2));
}

function vanillaServer({ split = false } = {}) {
  return (s, written) => {
    if (written.length === 1) {
      const p = statusPacket(STATUS);
      if (split) s.send(...[...p].map((b) => [b]));
      else s.send(p);
    } else if (written.length === 2) {
      const p = pongFor(written);
      if (split) s.send(p.subarray(0, 3), p.subarray(3));
      else s.send(p);
    }
  };
}

let clock = 0;
const fakeNow = () => (clock += 1);

test('probe succeeds and reports only timings', async () => {
  const connect = fakeConnect({ server: vanillaServer() });
  const r = await probe({ host: '192.0.2.7', port: 25565, connect, now: fakeNow, timeoutMs: 1000 });
  assert.equal(r.result, 'ok');
  assert.equal(r.error, null);
  for (const m of ['connect_ms', 'status_ms', 'ping_ms']) assert.equal(typeof r[m], 'number', m);
  const text = JSON.stringify(r);
  for (const secret of [SECRET_DESCRIPTION, SECRET_PLAYER, '192.0.2.7']) assert.ok(!text.includes(secret), secret);
  assert.deepEqual(connect.calls, [{ host: '192.0.2.7', port: 25565 }]);
});

test('probe succeeds when every packet arrives in pieces', async () => {
  const r = await probe({ connect: fakeConnect({ server: vanillaServer({ split: true }) }), timeoutMs: 1000 });
  assert.equal(r.result, 'ok');
});

test('probe fails on a broken status response and does not hang', async () => {
  const server = (s, written) => {
    if (written.length === 1) s.send(encodePacket(0x00, encodeString('{broken')));
  };
  const r = await probe({ connect: fakeConnect({ server }), timeoutMs: 1000 });
  assert.equal(r.result, 'failed');
  assert.equal(r.error, 'bad_json');
  assert.equal(r.failed_at, 'status');
});

test('probe fails when the response is over the packet limit', async () => {
  const server = (s, written) => {
    if (written.length === 1) s.send(statusPacket({ description: 'x'.repeat(500) }));
  };
  const r = await probe({ connect: fakeConnect({ server }), timeoutMs: 1000, maxPacketBytes: 100 });
  assert.equal(r.result, 'failed');
  assert.equal(r.error, 'packet_too_large');
});

test('probe times out when nothing answers', async () => {
  const r = await probe({ connect: fakeConnect({ server: () => {} }), timeoutMs: 30 });
  assert.equal(r.result, 'timeout');
  assert.equal(r.error, 'timeout');
  assert.equal(r.failed_at, 'status');
  assert.equal(typeof r.connect_ms, 'number');
  assert.equal(r.status_ms, null);
});

test('probe times out when the connection never opens', async () => {
  const r = await probe({ connect: fakeConnect({ connect: false }), timeoutMs: 30 });
  assert.equal(r.result, 'timeout');
  assert.equal(r.failed_at, 'connect');
});

test('probe reports a connection error by code only', async () => {
  const error = Object.assign(new Error('connect ECONNREFUSED 192.0.2.9:25565'), { code: 'ECONNREFUSED' });
  const r = await probe({ connect: fakeConnect({ error }), timeoutMs: 1000 });
  assert.deepEqual([r.result, r.error, r.failed_at], ['failed', 'ECONNREFUSED', 'connect']);
  assert.ok(!JSON.stringify(r).includes('192.0.2.9'));
});

test('probe fails when the server closes early', async () => {
  const server = (s) => s.emit('close');
  const r = await probe({ connect: fakeConnect({ server }), timeoutMs: 1000 });
  assert.deepEqual([r.result, r.error], ['failed', 'closed']);
});

test('probe fails on a wrong pong', async () => {
  const server = (s, written) => {
    if (written.length === 1) s.send(statusPacket({}));
    else s.send(encodePacket(0x01, Buffer.alloc(8, 0x7f)));
  };
  const r = await probe({ connect: fakeConnect({ server }), timeoutMs: 1000, pingPayload: 5n });
  assert.deepEqual([r.result, r.error, r.failed_at], ['failed', 'bad_pong', 'ping']);
});

test('probe handles a connect factory that throws', async () => {
  const connect = () => {
    throw Object.assign(new Error('bad'), { code: 'EINVAL' });
  };
  const r = await probe({ connect, timeoutMs: 1000 });
  assert.deepEqual([r.result, r.error], ['failed', 'EINVAL']);
});
