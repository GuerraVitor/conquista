// Cliente MQTT 3.1.1 mínimo sobre WebSocket: só o que a sala precisa (assinar um
// tópico e publicar nele, sem confirmação de entrega).
const enc = new TextEncoder();
const text = (s: string) => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };

export function packet(type: number, body: ArrayLike<number>): Uint8Array<ArrayBuffer> {
  const size: number[] = [];
  let n = body.length;
  do { const more = n > 127; size.push((n % 128) | (more ? 128 : 0)); n = Math.floor(n / 128); } while (n > 0);
  const out = new Uint8Array(1 + size.length + body.length);
  out[0] = type;
  out.set(size, 1);
  out.set(body, 1 + size.length);
  return out;
}

/** Separa os pacotes completos do começo do buffer; `rest` espera mais dados. */
export function unpack(buf: Uint8Array): { packets: { type: number; body: Uint8Array }[]; rest: Uint8Array } {
  const packets: { type: number; body: Uint8Array }[] = [];
  let at = 0;
  for (;;) {
    let size = 0, mul = 1, i = at + 1, done = false;
    while (i < buf.length && i < at + 5) { const b = buf[i++]; size += (b & 127) * mul; mul *= 128; if (b < 128) { done = true; break; } }
    if (!done || i + size > buf.length) return { packets, rest: buf.slice(at) };
    packets.push({ type: buf[at] >> 4, body: buf.slice(i, i + size) });
    at = i + size;
  }
}

export class Relay {
  private ws: WebSocket | null = null;
  private buf = new Uint8Array();
  private queue: Uint8Array[] = [];
  private ping = 0;
  private retry = 0;
  private wait = 1000;
  private closed = false;
  ready = false;

  constructor(private url: string, private topic: string, private onMessage: (data: Uint8Array) => void, private onStatus: () => void) {
    this.connect();
  }

  private connect() {
    this.buf = new Uint8Array();
    const ws = (this.ws = new WebSocket(this.url, 'mqtt'));
    ws.binaryType = 'arraybuffer';
    const id = `cq${Math.random().toString(36).slice(2, 14)}`;
    ws.onopen = () => ws.send(packet(0x10, [...text('MQTT'), 4, 2, 0, 40, ...text(id)]));
    ws.onmessage = (e: MessageEvent<ArrayBuffer>) => {
      const more = new Uint8Array(e.data), joined = new Uint8Array(this.buf.length + more.length);
      joined.set(this.buf);
      joined.set(more, this.buf.length);
      const { packets, rest } = unpack(joined);
      this.buf = new Uint8Array(rest);
      for (const p of packets) this.handle(p.type, p.body);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      clearInterval(this.ping);
      this.ready = false;
      this.onStatus();
      if (this.closed) return;
      this.retry = window.setTimeout(() => this.connect(), this.wait);
      this.wait = Math.min(this.wait * 2, 15000);
    };
  }

  private handle(type: number, body: Uint8Array) {
    if (type === 2) {
      if (body[1] !== 0) { this.ws!.close(); return; }
      this.ws!.send(packet(0x82, [0, 1, ...text(this.topic), 0]));
    } else if (type === 9) {
      this.ready = true;
      this.wait = 1000;
      this.ping = window.setInterval(() => this.ws!.readyState === 1 && this.ws!.send(packet(0xc0, [])), 25000);
      for (const m of this.queue.splice(0)) this.send(m);
      this.onStatus();
    } else if (type === 3) {
      this.onMessage(body.slice(2 + (body[0] << 8) + body[1]));
    }
  }

  send(data: Uint8Array) {
    if (!this.ready || this.ws!.readyState !== 1) {
      this.queue.push(data);
      if (this.queue.length > 20) this.queue.shift();
      return;
    }
    const head = text(this.topic), body = new Uint8Array(head.length + data.length);
    body.set(head);
    body.set(data, head.length);
    this.ws!.send(packet(0x30, body));
  }

  close() {
    this.closed = true;
    clearTimeout(this.retry);
    clearInterval(this.ping);
    this.ws?.close();
  }
}
