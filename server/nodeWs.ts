/**
 * WebSocket minimal pour Node, sans dépendance (RFC 6455) : poignée de main, messages texte, ping/pong, fermeture.
 * Suffisant pour les parties en ligne : petits messages JSON entre le navigateur et la salle.
 */
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_MESSAGE = 1 << 20;

export interface NodeSocket {
  send(text: string): void;
  close(code?: number, reason?: string): void;
  onMessage: (text: string) => void;
  onClose: () => void;
}

/** Accepte la connexion (réponse 101) ; null si la requête n'est pas une demande WebSocket valide. */
export function acceptWebSocket(req: IncomingMessage, socket: Duplex): NodeSocket | null {
  const key = req.headers["sec-websocket-key"];
  if (typeof key !== "string" || (req.headers.upgrade ?? "").toLowerCase() !== "websocket") return null;
  const accept = createHash("sha1").update(key + GUID).digest("base64");
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  (socket as Duplex & { setNoDelay?(on: boolean): void }).setNoDelay?.(true);

  let buffer: Buffer = Buffer.alloc(0);
  let fragments: Buffer[] = [];
  let closed = false;
  let lastSeen = Date.now();

  const frame = (opcode: number, payload: Buffer) => {
    const len = payload.length;
    const head = len < 126 ? Buffer.from([0x80 | opcode, len])
      : len < 65536 ? Buffer.from([0x80 | opcode, 126, len >> 8, len & 255])
      : (() => { const b = Buffer.alloc(10); b[0] = 0x80 | opcode; b[1] = 127; b.writeBigUInt64BE(BigInt(len), 2); return b; })();
    if (!closed) socket.write(Buffer.concat([head, payload]));
  };

  const ws: NodeSocket = {
    send: (text) => frame(1, Buffer.from(text, "utf8")),
    close: (code = 1000, reason = "") => {
      if (closed) return;
      const r = Buffer.from(reason.slice(0, 100), "utf8");
      const body = Buffer.alloc(2 + r.length);
      body.writeUInt16BE(code, 0);
      r.copy(body, 2);
      frame(8, body);
      finish();
      socket.end();
    },
    onMessage: () => {},
    onClose: () => {},
  };

  const finish = () => {
    if (closed) return;
    closed = true;
    clearInterval(keepAlive);
    ws.onClose();
  };

  // Les connexions inactives sont coupées par les proxys : ping régulier, et abandon sans nouvelles.
  const keepAlive = setInterval(() => {
    if (Date.now() - lastSeen > 75_000) { finish(); socket.destroy(); return; }
    frame(9, Buffer.alloc(0));
  }, 30_000);

  socket.on("data", (chunk: Buffer) => {
    lastSeen = Date.now();
    buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
    for (;;) {
      if (buffer.length < 2) return;
      const fin = (buffer[0]! & 0x80) !== 0;
      const opcode = buffer[0]! & 0x0f;
      const masked = (buffer[1]! & 0x80) !== 0;
      let len = buffer[1]! & 0x7f;
      let offset = 2;
      if (len === 126) { if (buffer.length < 4) return; len = buffer.readUInt16BE(2); offset = 4; }
      else if (len === 127) {
        if (buffer.length < 10) return;
        const big = buffer.readBigUInt64BE(2);
        if (big > BigInt(MAX_MESSAGE)) { ws.close(1009, "trop gros"); return; }
        len = Number(big); offset = 10;
      }
      if (len > MAX_MESSAGE) { ws.close(1009, "trop gros"); return; }
      const maskAt = offset;
      if (masked) offset += 4;
      if (buffer.length < offset + len) return;
      const payload = Buffer.from(buffer.subarray(offset, offset + len));
      if (masked) for (let i = 0; i < len; i++) payload[i]! ^= buffer[maskAt + (i & 3)]!;
      buffer = buffer.subarray(offset + len);

      if (opcode === 8) { ws.close(1000); return; }
      if (opcode === 9) { frame(10, payload); continue; }
      if (opcode === 10) continue;
      if (opcode === 1 || opcode === 2 || opcode === 0) {
        fragments.push(payload);
        if (fragments.reduce((n, f) => n + f.length, 0) > MAX_MESSAGE) { ws.close(1009, "trop gros"); return; }
        if (!fin) continue;
        const data = Buffer.concat(fragments);
        fragments = [];
        try { ws.onMessage(data.toString("utf8")); } catch (err) { console.error("[ws]", err); }
      }
    }
  });
  socket.on("close", finish);
  socket.on("end", finish);
  socket.on("error", () => { finish(); socket.destroy(); });
  return ws;
}
