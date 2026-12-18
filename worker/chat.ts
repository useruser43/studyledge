// Friend rooms (added 2026-12-14): one Durable Object per room code, holding
// the open connections (WebSocket hibernation, so idle rooms cost nothing).
//
// Rules, all enforced here, not in the page:
//   - at most 8 people at once; names unique in the room
//   - every name and message checked by chat-filter.ts (no links,
//     contact info, swearing); blocked messages go back to the sender only
//   - at most 1 message a second and 12 per 20 seconds; 3 blocked messages in
//     a minute mutes that person for a minute
//   - the last 30 messages are kept so people who join see the chat; Report
//     copies them to the owner's inbox (D1 chat_reports)
//   - the room, its messages and everyone in it end 24 hours after it was
//     made (alarm), or when the owner closes it
import { DurableObject } from 'cloudflare:workers';
import { checkMessage, digitCount, MAX_DIGITS_RECENT } from './chat-filter';
import type { Env } from './db';

export const ROOM_HOURS = 24;
export const MAX_PEOPLE = 8;
const HISTORY = 30;
const MAX_FRAME = 1024;
const COLORS = ['#58a6ff', '#f5c542', '#7ee787', '#ff8a7a', '#d2a8ff', '#ffa657', '#56d4dd', '#f778ba'];

// Close codes the page understands (it won't reconnect after these).
// moved: the same person opened the room on another page or tab.
export const CLOSE = { ended: 4000, full: 4001, nameTaken: 4002, closed: 4003, moved: 4005 } as const;

interface Person { id: string; key: string; name: string; color: string; slug: string; sent: number[]; blocked: number[]; muted: number; digits?: [number, number][]; reported: boolean }
interface Line { id: string; from: string; color: string; m: string; at: number }

export class ChatRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Keep-alive pings are answered without waking the room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"ping"}', '{"t":"pong"}'));
  }

  private people(): { ws: WebSocket; p: Person }[] {
    return this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN).map((ws) => ({ ws, p: ws.deserializeAttachment() as Person })).filter((x) => x.p);
  }

  private broadcast(data: unknown) {
    const text = JSON.stringify(data);
    for (const ws of this.ctx.getWebSockets()) try { ws.send(text); } catch {}
  }

  private members() {
    return this.people().map(({ p }) => ({ id: p.id, name: p.name, color: p.color, slug: p.slug }));
  }

  private async end(code: number, reason: string) {
    for (const ws of this.ctx.getWebSockets()) try { ws.close(code, reason); } catch {}
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    // Owner closed the room (from the Worker's admin route).
    if (url.pathname === '/close') {
      await this.end(CLOSE.closed, 'Room closed');
      return new Response('ok');
    }
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('websocket only', { status: 426 });

    // The Worker has already checked the room exists, the name and the title.
    const expires = Number(req.headers.get('X-Room-Expires'));
    const code = req.headers.get('X-Room-Code') ?? '';
    const name = req.headers.get('X-Name') ?? '';
    const slug = req.headers.get('X-Slug') ?? '';
    const key = req.headers.get('X-Key') ?? '';
    if (!(await this.ctx.storage.get('expires'))) {
      await this.ctx.storage.put({ expires, code });
      await this.ctx.storage.setAlarm(expires);
    }

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    let here = this.people();
    // Same name and same browser key: it's this person on a new page (or a
    // dropped connection the room hasn't noticed yet). The new page takes over,
    // keeping their colour and any slow-down or mute.
    const old = key ? here.filter(({ p }) => p.key === key && p.name.toLowerCase() === name.toLowerCase()) : [];
    for (const { ws } of old) try { ws.close(CLOSE.moved, 'Opened on another page'); } catch {}
    here = here.filter((x) => !old.includes(x));
    const before = old[0]?.p;
    if (Date.now() >= expires) { server.close(CLOSE.ended, 'Room ended'); return new Response(null, { status: 101, webSocket: client }); }
    if (here.length >= MAX_PEOPLE) { server.close(CLOSE.full, 'Room is full'); return new Response(null, { status: 101, webSocket: client }); }
    if (here.some(({ p }) => p.name.toLowerCase() === name.toLowerCase())) { server.close(CLOSE.nameTaken, 'Name taken'); return new Response(null, { status: 101, webSocket: client }); }

    const used = new Set(here.map(({ p }) => p.color));
    const me: Person = {
      id: crypto.randomUUID().slice(0, 8),
      key,
      name,
      color: before?.color ?? COLORS.find((c) => !used.has(c)) ?? COLORS[0],
      slug,
      sent: before?.sent ?? [],
      blocked: before?.blocked ?? [],
      muted: before?.muted ?? 0,
      digits: before?.digits ?? [],
      reported: before?.reported ?? false,
    };
    server.serializeAttachment(me);
    const history = ((await this.ctx.storage.get<Line[]>('history')) ?? []);
    server.send(JSON.stringify({ t: 'hello', you: me.id, code, expires, history, members: [...here.map(({ p }) => p), me].map(({ id, name, color, slug }) => ({ id, name, color, slug })) }));
    this.broadcast({ t: 'members', members: this.members() });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    // Already told to leave (room ended, closed, or opened elsewhere): nothing more counts.
    if (ws.readyState !== WebSocket.OPEN) return;
    const me = ws.deserializeAttachment() as Person;
    if (!me || typeof raw !== 'string' || raw.length > MAX_FRAME) return;
    let msg: { t?: unknown; m?: unknown };
    try { msg = JSON.parse(raw); } catch { return; }
    const now = Date.now();

    if (msg.t === 'ping') { ws.send('{"t":"pong"}'); return; }

    if (msg.t === 'report') {
      if (me.reported) { ws.send(JSON.stringify({ t: 'reported' })); return; }
      const history = (await this.ctx.storage.get<Line[]>('history')) ?? [];
      const code = (await this.ctx.storage.get<string>('code')) ?? '';
      try {
        if (!this.env.DB) throw new Error('no database');
        await this.env.DB.prepare('INSERT INTO chat_reports (code, reporter, created, lines) VALUES (?, ?, ?, ?)')
          .bind(code, me.name, new Date(now).toISOString(), JSON.stringify(history.map((l) => ({ from: l.from, m: l.m, at: new Date(l.at).toISOString() }))))
          .run();
      } catch (e) {
        console.error(e);
        ws.send(JSON.stringify({ t: 'blocked', why: "The report couldn't be sent. Try again in a moment, or leave the room." }));
        return;
      }
      me.reported = true;
      ws.serializeAttachment(me);
      ws.send(JSON.stringify({ t: 'reported' }));
      return;
    }

    if (msg.t !== 'say') return;
    if (now < me.muted) { ws.send(JSON.stringify({ t: 'blocked', why: 'Slow down: you can send again in a minute.' })); return; }
    me.sent = me.sent.filter((t) => now - t < 20_000);
    if (me.sent.length && now - me.sent[me.sent.length - 1] < 1000 || me.sent.length >= 12) {
      ws.send(JSON.stringify({ t: 'blocked', why: 'Slow down a little.' }));
      return;
    }
    let v = checkMessage(msg.m);
    // A phone number sent in pieces: digits from the last two minutes add up.
    const digits = (me.digits ?? []).filter(([t]) => now - t < 120_000);
    const more = v.ok ? digitCount(v.text) : 0;
    if (v.ok && more && digits.reduce((n, [, d]) => n + d, more) > MAX_DIGITS_RECENT) v = { ok: false, why: 'That’s a lot of numbers. Wait a couple of minutes.' };
    if (!v.ok) {
      me.blocked = [...me.blocked.filter((t) => now - t < 60_000), now];
      if (me.blocked.length >= 3) { me.muted = now + 60_000; me.blocked = []; }
      ws.serializeAttachment(me);
      ws.send(JSON.stringify({ t: 'blocked', why: v.why }));
      return;
    }
    me.sent.push(now);
    me.digits = more ? [...digits, [now, more]] : digits;
    ws.serializeAttachment(me);
    const line: Line = { id: crypto.randomUUID().slice(0, 8), from: me.name, color: me.color, m: v.text, at: now };
    const history = [...((await this.ctx.storage.get<Line[]>('history')) ?? []), line].slice(-HISTORY);
    await this.ctx.storage.put('history', history);
    this.broadcast({ t: 'msg', ...line });
  }

  async webSocketClose(ws: WebSocket) {
    try { ws.close(); } catch {}
    this.broadcast({ t: 'members', members: this.members().filter((m) => m.id !== (ws.deserializeAttachment() as Person)?.id) });
  }

  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws);
  }

  async alarm() {
    await this.end(CLOSE.ended, 'Room ended');
  }
}
