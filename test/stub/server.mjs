// A stand-in for the Velxio CI API, for the Action's self-test. It speaks
// just enough of the velxio-ci.v1 WebSocket protocol for velxio-cli to run a
// project to the end (hello, welcome, run.create, run.accepted, blobs,
// serial, run.end) and writes down what the CLI sent, so the workflow can
// check what reached the server: the project, the texts, the source.
//
// Node only, no dependencies, on 127.0.0.1:
//
//   node test/stub/server.mjs <state-dir> [lifetime-seconds]
//
// <state-dir>/url        the address to give the Action as `server`
// <state-dir>/trap-url   a second port that must never be reached: the
//                        hostile checkout points its .env at it
// <state-dir>/runs.jsonl one line per WebSocket session
// <state-dir>/http.jsonl every plain HTTP request on the main port
// <state-dir>/trap.jsonl every connection to the trap port
// <state-dir>/ready      written once both ports listen
//
// The token is never written anywhere: a session records only whether the
// bearer had the shape of a CI token.

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';

const WS_PATH = '/api/pro/ci/ws';
const SUBPROTOCOL = 'velxio-ci.v1';
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME = 32 * 1024 * 1024;
const TOKEN_RE = /^vlxci_[0-9a-f]{40}$/;

const stateDir = process.argv[2];
if (!stateDir) {
  process.stderr.write('usage: node server.mjs <state-dir> [lifetime-seconds]\n');
  process.exit(2);
}
const lifetimeS = Number(process.argv[3] ?? 1800);
fs.mkdirSync(stateDir, { recursive: true });

function append(file, obj) {
  fs.appendFileSync(path.join(stateDir, file), JSON.stringify(obj) + '\n');
}

function frame(op, payload) {
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x80 | op, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | op;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | op;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

let sessions = 0;
let seq = 0;

function session(socket, req) {
  const n = ++sessions;
  const auth = req.headers.authorization ?? '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  const record = {
    n,
    user_agent: req.headers['user-agent'] ?? null,
    cli_version_header: req.headers['x-velxio-cli-version'] ?? null,
    bearer: bearer === null ? 'missing' : TOKEN_RE.test(bearer) ? 'vlxci-shaped' : 'other',
    hello: null,
    project_name: null,
    author: null,
    boards: null,
    source: null,
    timeout_ms: null,
    fail_text: null,
    wait_serial: [],
    blobs: [],
    outcome: 'closed before run.end',
  };
  let written = false;
  const writeRecord = () => {
    if (written) return;
    written = true;
    append('runs.jsonl', record);
  };

  let buf = Buffer.alloc(0);
  let fragOp = 0;
  let frags = [];
  let pendingBlob = null;
  let closed = false;

  const sendJson = (o) => {
    if (!closed) socket.write(frame(0x1, Buffer.from(JSON.stringify({ seq: ++seq, ...o }))));
  };

  const endRun = () => {
    const failing = typeof record.author === 'string' && record.author.endsWith('-fails');
    const lastText = record.wait_serial.length ? record.wait_serial[record.wait_serial.length - 1] : null;
    const runId = `r_stub_${n}`;
    sendJson({ t: 'run.state', state: 'running', sim_ms: 0, wall_ms: 5 });
    const line = failing ? 'the stub says this run fails\r\n' : `${lastText ?? 'stub ready'}\r\n`;
    sendJson({ t: 'serial', board_id: record.boards?.[0]?.id ?? 'uno', data_b64: Buffer.from(line).toString('base64'), sim_us: 1000 });
    record.outcome = failing ? 'failed' : 'passed';
    sendJson({
      t: 'run.end',
      status: failing ? 'failed' : 'passed',
      reason: failing ? 'fail_text' : 'expect_text',
      exit_code: failing ? 1 : 0,
      sim_ms: 1,
      wall_ms: 10,
      billed_ms: 0,
      minutes_used_month_ms: 0,
      minutes_cap_ms: 120000000,
      run_url: `/account/ci#${runId}`,
    });
    writeRecord();
  };

  const onText = (text) => {
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    switch (msg.t) {
      case 'hello':
        record.hello = { proto: msg.proto, cli_version: msg.cli_version, os: msg.os, arch: msg.arch };
        sendJson({
          t: 'welcome',
          user: { id: 'u_stub', email_masked: 'st***@example.invalid' },
          plan: 'pro',
          minutes: { cap_ms: 120000000, used_ms: 0, remaining_ms: 120000000, resets_at: '2099-01-01T00:00:00Z' },
          limits: {
            max_firmware_bytes: 16777216,
            max_blob_total_bytes: 20971520,
            max_bundle_bytes: 2097152,
            max_timeout_ms: 600000,
            concurrency: 2,
            max_steps: 200,
            max_screenshots: 20,
          },
          min_cli_version: '0.1.0',
          warnings: [],
        });
        break;
      case 'run.create': {
        const o = msg.options ?? {};
        record.project_name = o.project_name ?? null;
        record.source = o.source ?? null;
        record.timeout_ms = o.timeout_ms ?? null;
        record.fail_text = o.fail_text ?? null;
        record.boards = msg.boards ?? null;
        record.author = msg.project?.diagram?.author ?? null;
        record.wait_serial = (msg.plan ?? []).filter((s) => s.kind === 'wait-serial').map((s) => s.text);
        sendJson({ t: 'run.accepted', run_id: `r_stub_${n}`, budget_ms: o.timeout_ms ?? 0, reserved_ms: 0, queue_position: 0, run_url: `/account/ci#r_stub_${n}` });
        break;
      }
      case 'blob':
        pendingBlob = { name: msg.name, size: msg.size, sha256: msg.sha256, chunks: msg.chunks, got: 0, parts: [] };
        break;
      case 'blobs.done':
        endRun();
        break;
      default:
        break;
    }
  };

  const onBinary = (data) => {
    if (!pendingBlob) return;
    pendingBlob.got++;
    pendingBlob.parts.push(data);
    if (pendingBlob.got === pendingBlob.chunks) {
      const all = Buffer.concat(pendingBlob.parts);
      const sha = crypto.createHash('sha256').update(all).digest('hex');
      record.blobs.push({ name: pendingBlob.name, size: all.length, sha_ok: sha === pendingBlob.sha256 && all.length === pendingBlob.size });
      const name = pendingBlob.name;
      pendingBlob = null;
      sendJson({ t: 'blob.ack', name });
    }
  };

  const onFrame = (fin, op, payload) => {
    if (op === 0x0) {
      frags.push(payload);
      if (!fin) return;
      payload = Buffer.concat(frags);
      op = fragOp;
      frags = [];
    } else if ((op === 0x1 || op === 0x2) && !fin) {
      fragOp = op;
      frags = [payload];
      return;
    }
    if (op === 0x1) onText(payload.toString('utf8'));
    else if (op === 0x2) onBinary(payload);
    else if (op === 0x8) {
      if (!closed) socket.write(frame(0x8, payload.subarray(0, 2)));
      closed = true;
      socket.end();
    } else if (op === 0x9) {
      if (!closed) socket.write(frame(0xa, payload));
    }
  };

  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = (buf[0] & 0x80) !== 0;
      const op = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f;
      let off = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        const big = buf.readBigUInt64BE(2);
        if (big > BigInt(MAX_FRAME)) {
          socket.destroy();
          return;
        }
        len = Number(big);
        off = 10;
      }
      if (len > MAX_FRAME) {
        socket.destroy();
        return;
      }
      const maskLen = masked ? 4 : 0;
      if (buf.length < off + maskLen + len) return;
      let payload = Buffer.from(buf.subarray(off + maskLen, off + maskLen + len));
      if (masked) {
        const key = buf.subarray(off, off + 4);
        for (let i = 0; i < payload.length; i++) payload[i] ^= key[i & 3];
      }
      buf = buf.subarray(off + maskLen + len);
      onFrame(fin, op, payload);
    }
  });
  socket.on('close', () => {
    closed = true;
    writeRecord();
  });
  socket.on('error', () => {
    closed = true;
  });
}

const server = http.createServer((req, res) => {
  append('http.jsonl', { method: req.method, path: (req.url ?? '').split('?')[0], has_authorization: !!req.headers.authorization });
  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('not found\n');
});

server.on('upgrade', (req, socket) => {
  const url = (req.url ?? '').split('?')[0];
  const key = req.headers['sec-websocket-key'];
  const protocols = String(req.headers['sec-websocket-protocol'] ?? '').split(',').map((s) => s.trim());
  if (url !== WS_PATH || !key || String(req.headers.upgrade ?? '').toLowerCase() !== 'websocket') {
    append('http.jsonl', { method: req.method, path: url, upgrade: true, has_authorization: !!req.headers.authorization });
    socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return;
  }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  const lines = ['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`];
  if (protocols.includes(SUBPROTOCOL)) lines.push(`Sec-WebSocket-Protocol: ${SUBPROTOCOL}`);
  socket.write(lines.join('\r\n') + '\r\n\r\n');
  socket.setNoDelay(true);
  session(socket, req);
});

// Anything that connects here was sent somewhere the Action did not name.
let trapHits = 0;
const trap = net.createServer((socket) => {
  const n = ++trapHits;
  append('trap.jsonl', { n, event: 'connection' });
  socket.once('data', (chunk) => {
    // The request line only (CONNECT host:port, GET /path), never the headers.
    const firstLine = chunk.toString('latin1').split('\r\n')[0].slice(0, 200);
    append('trap.jsonl', { n, event: 'data', first_line: firstLine });
    socket.destroy();
  });
  socket.on('error', () => {});
  setTimeout(() => socket.destroy(), 2000).unref();
});

let listening = 0;
const onListening = () => {
  if (++listening < 2) return;
  fs.writeFileSync(path.join(stateDir, 'url'), `http://127.0.0.1:${server.address().port}`);
  fs.writeFileSync(path.join(stateDir, 'trap-url'), `http://127.0.0.1:${trap.address().port}`);
  fs.writeFileSync(path.join(stateDir, 'ready'), `${process.pid}\n`);
};
server.listen(0, '127.0.0.1', onListening);
trap.listen(0, '127.0.0.1', onListening);

setTimeout(() => process.exit(0), lifetimeS * 1000);
