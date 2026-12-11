import type { InboundMessage, PubSubClient, RealtimeChannel } from '@ably/pubsub-device';
import { ApiError, fetchAblyToken } from './api';

// Sfide in diretta 1 contro 1 (servizio Ably). Qui c'e' tutta la parte di rete, senza grafica:
//  - la "sala sfide" dove ci si vede, ci si invita per nome o ci si fa abbinare a caso (Lobby);
//  - il filo diretto tra i due sfidanti durante la gara e la rivincita (DuelLink).
// Il gioco non si collega mai con la chiave segreta: chiede al nostro server un permesso a tempo (/api/ably).
// La libreria di Ably viene scaricata solo quando si entra nelle sfide.

const LOBBY = 'presepio-lobby';       // devono coincidere con DUEL in server/handlers.js
const DUEL = 'presepio-duel';

let client: PubSubClient | null = null;
let myName = '';
let clockOffset = 0;   // orologio del server - orologio di questo dispositivo (ms)

/** L'ora del server (ms): e' la stessa per i due sfidanti, serve a far partire il conto alla rovescia insieme. */
export const serverNow = (): number => Date.now() + clockOffset;

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
const newId = (): string => Array.from({ length: 12 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');

/** Si collega (se non lo e' gia') e ritorna il proprio nome utente. Lancia ApiError con un messaggio da mostrare. */
export async function connectOnline(): Promise<string> {
  if (client && client.connection.state === 'connected') return myName;
  closeOnline();
  // il primo permesso lo si chiede a mano: se manca l'accesso, il messaggio del server arriva cosi' com'e'
  let first: string | null = (await fetchAblyToken().then((t) => ((myName = t.name), t.token)));
  const { createClient } = await import('@ably/pubsub-device');
  const c = createClient({
    echoMessages: false,
    authCallback: (_params, cb) => {
      if (first) {
        const t = first;
        first = null;
        cb(null, t);
        return;
      }
      fetchAblyToken().then(
        (t) => cb(null, t.token),
        (e: unknown) => cb(e instanceof Error ? e.message : 'errore', null),
      );
    },
  });
  client = c;
  try {
    await new Promise<void>((ok, ko) => {
      const timer = setTimeout(() => ko(new Error('timeout')), 12000);
      c.connection.once('connected', () => {
        clearTimeout(timer);
        ok();
      });
      c.connection.once('failed', () => {
        clearTimeout(timer);
        ko(new Error('failed'));
      });
    });
    // scarto tra il proprio orologio e quello del server: si tiene la misura con il viaggio piu' breve
    let bestTrip = Infinity;
    for (let i = 0; i < 3; i++) {
      const t0 = Date.now();
      const st = await c.time();
      const trip = Date.now() - t0;
      if (trip < bestTrip) {
        bestTrip = trip;
        clockOffset = st - (t0 + trip / 2);
      }
    }
  } catch {
    closeOnline();
    throw new ApiError(0, 'Collegamento alle sfide non riuscito: riprova');
  }
  return myName;
}

export function closeOnline(): void {
  try {
    client?.close();
  } catch {
    /* gia' chiuso */
  }
  client = null;
}

// ---------------------------------------------------------------------------------------------------------------
// Sala sfide
// ---------------------------------------------------------------------------------------------------------------
export interface LobbyPlayer {
  name: string;
  character: string;
  searching: boolean;   // sta cercando un avversario a caso
}

export interface Invite {
  from: string;
  id: string;
  character: string;
}

interface Outgoing {
  to: string;
  id: string;
  auto: boolean;        // abbinamento a caso (l'altro accetta da solo)
  sent: boolean;        // false = l'amico non e' ancora in sala: l'invito parte appena entra
  timer: ReturnType<typeof setTimeout> | null;
}

export class Lobby {
  players: LobbyPlayer[] = [];
  incoming: Invite | null = null;
  searching = false;
  /** La schermata si ridisegna. */
  onChange: () => void = () => undefined;
  /** Avviso breve da mostrare (es. "Mario ha rifiutato"). */
  onNotice: (text: string) => void = () => undefined;
  /** Sfida combinata: si parte. */
  onMatch: (duel: DuelLink) => void = () => undefined;

  private ch: RealtimeChannel | null = null;
  private out: Outgoing | null = null;
  private closed = false;
  private character: string;

  constructor(character: string) {
    this.character = character;
  }

  /** L'invito in corso verso qualcuno (per la schermata). */
  get outgoing(): { to: string; sent: boolean; auto: boolean } | null {
    return this.out ? { to: this.out.to, sent: this.out.sent, auto: this.out.auto } : null;
  }

  async join(): Promise<void> {
    await connectOnline();
    if (!client || this.closed) return;
    const ch = client.channels.get(LOBBY);
    this.ch = ch;
    await ch.subscribe((m) => this.onMessage(m));
    await ch.presence.subscribe(() => void this.refresh());
    await ch.presence.enter(this.presenceData());
    await this.refresh();
  }

  private presenceData(): { character: string; searching: boolean } {
    return { character: this.character, searching: this.searching };
  }

  private async refresh(): Promise<void> {
    if (!this.ch || this.closed) return;
    try {
      const members = await this.ch.presence.get();
      const seen = new Set<string>();
      this.players = [];
      for (const m of members) {
        const name = m.clientId;
        if (!name || same(name, myName) || seen.has(name.toLowerCase())) continue;
        seen.add(name.toLowerCase());
        const d = (m.data ?? {}) as { character?: unknown; searching?: unknown };
        this.players.push({ name, character: typeof d.character === 'string' ? d.character : '', searching: d.searching === true });
      }
      this.players.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    } catch {
      return;
    }
    if (this.closed) return;
    // l'amico invitato e' appena entrato in sala? l'invito parte adesso
    this.trySend();
    // chi mi aveva invitato se n'e' andato
    if (this.incoming && !this.find(this.incoming.from)) this.incoming = null;
    this.pair();
    this.onChange();
  }

  private find(name: string): LobbyPlayer | undefined {
    return this.players.find((p) => same(p.name, name));
  }

  private send(type: string, data: Record<string, unknown>): void {
    void this.ch?.publish(type, data).catch(() => undefined);
  }

  // ---------- sfida per nome ----------
  /** Sfida un giocatore per nome utente. Se non e' in sala, l'invito resta in attesa finche' non entra. */
  challenge(name: string): void {
    const to = name.trim();
    if (!to || this.closed) return;
    if (same(to, myName)) {
      this.onNotice('Non puoi sfidare te stesso');
      return;
    }
    this.cancel();
    if (this.searching) this.setSearching(false);
    this.out = { to: this.find(to)?.name ?? to, id: newId(), auto: false, sent: false, timer: null };
    this.trySend();
    this.onChange();
  }

  private trySend(): void {
    const o = this.out;
    if (!o || o.sent) return;
    const p = this.find(o.to);
    if (!p) return;
    o.to = p.name;
    o.sent = true;
    this.send('invite', { to: p.name, id: o.id, character: this.character, auto: o.auto });
    // senza risposta l'invito scade: 30 secondi per una persona, pochi per l'abbinamento automatico
    o.timer = setTimeout(() => {
      if (this.out !== o) return;
      this.send('cancel', { to: o.to, id: o.id });
      this.out = null;
      if (o.auto) this.pair();
      else this.onNotice(`${o.to} non ha risposto`);
      this.onChange();
    }, o.auto ? 6000 : 30000);
  }

  /** Annulla l'invito in corso. */
  cancel(): void {
    const o = this.out;
    if (!o) return;
    if (o.timer) clearTimeout(o.timer);
    if (o.sent) this.send('cancel', { to: o.to, id: o.id });
    this.out = null;
    this.onChange();
  }

  // ---------- avversario a caso ----------
  setSearching(on: boolean): void {
    if (this.closed || this.searching === on) return;
    if (on) this.cancel();
    else if (this.out?.auto) this.cancel();
    this.searching = on;
    void this.ch?.presence.update(this.presenceData()).catch(() => undefined);
    this.pair();
    this.onChange();
  }

  /**
   * Abbina chi sta cercando: in ordine alfabetico, il primo invita il secondo, il terzo il quarto, e cosi' via.
   * Ognuno fa lo stesso conto per conto suo, quindi non serve un arbitro.
   */
  private pair(): void {
    if (!this.searching || this.out || this.incoming || this.closed) return;
    const names = this.players.filter((p) => p.searching).map((p) => p.name);
    names.push(myName);
    names.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
    const i = names.findIndex((n) => same(n, myName));
    if (i % 2 !== 0 || i + 1 >= names.length) return;
    this.out = { to: names[i + 1], id: newId(), auto: true, sent: false, timer: null };
    this.trySend();
  }

  // ---------- inviti ricevuti ----------
  accept(): void {
    const inv = this.incoming;
    if (!inv) return;
    this.incoming = null;
    this.send('accept', { to: inv.from, id: inv.id, character: this.character });
    this.match(inv.id, inv.from, inv.character, false);
  }

  decline(): void {
    const inv = this.incoming;
    if (!inv) return;
    this.incoming = null;
    this.send('decline', { to: inv.from, id: inv.id, reason: 'no' });
    this.pair();
    this.onChange();
  }

  private onMessage(m: InboundMessage): void {
    const from = m.clientId;
    const d = (m.data ?? {}) as { to?: unknown; id?: unknown; character?: unknown; auto?: unknown; reason?: unknown };
    if (this.closed || !from || typeof d.to !== 'string' || !same(d.to, myName) || typeof d.id !== 'string') return;
    const character = typeof d.character === 'string' ? d.character : '';
    switch (m.name) {
      case 'invite': {
        const o = this.out;
        if (d.auto === true) {
          // abbinamento a caso: si accetta da soli, se si sta ancora cercando
          if (this.searching && !this.incoming && (!o || !o.sent)) {
            if (o?.timer) clearTimeout(o.timer);
            this.out = null;
            this.send('accept', { to: from, id: d.id, character: this.character });
            this.match(d.id, from, character, false);
          } else this.send('decline', { to: from, id: d.id, reason: 'busy' });
          return;
        }
        if (o && !o.auto && same(o.to, from)) {
          // ci siamo invitati a vicenda: vale l'invito di chi viene prima in ordine alfabetico
          if (myName.toLowerCase() < from.toLowerCase()) return;      // il mio: aspetto che accetti
          if (o.timer) clearTimeout(o.timer);
          this.out = null;
          this.send('accept', { to: from, id: d.id, character: this.character });
          this.match(d.id, from, character, false);
          return;
        }
        if (this.incoming) {
          this.send('decline', { to: from, id: d.id, reason: 'busy' });
          return;
        }
        this.incoming = { from, id: d.id, character };
        this.onChange();
        return;
      }
      case 'accept': {
        const o = this.out;
        if (!o || o.id !== d.id || !same(o.to, from)) return;
        if (o.timer) clearTimeout(o.timer);
        this.out = null;
        this.match(d.id, from, character, true);
        return;
      }
      case 'decline': {
        const o = this.out;
        if (!o || o.id !== d.id) return;
        if (o.timer) clearTimeout(o.timer);
        this.out = null;
        if (o.auto) setTimeout(() => this.pair(), 1500);
        else this.onNotice(d.reason === 'busy' ? `${from} è impegnato in un'altra sfida` : `${from} ha rifiutato la sfida`);
        this.onChange();
        return;
      }
      case 'cancel':
        if (this.incoming && this.incoming.id === d.id) {
          const who = this.incoming.from;
          this.incoming = null;
          this.onNotice(`${who} ha annullato la sfida`);
          this.pair();
          this.onChange();
        }
        return;
    }
  }

  /** Sfida combinata: si esce dalla sala e si apre il filo diretto con l'avversario. */
  private match(id: string, name: string, character: string, host: boolean): void {
    if (!client || this.closed) return;
    const duel = new DuelLink(client, id, { name, character }, host);
    void this.leave();
    void duel.open().catch(() => undefined);
    this.onMatch(duel);
  }

  /** Esce dalla sala (il collegamento resta aperto: lo chiude closeOnline). */
  async leave(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (this.out?.timer) clearTimeout(this.out.timer);
    if (this.out?.sent && !this.out.auto) this.send('cancel', { to: this.out.to, id: this.out.id });
    this.out = null;
    const ch = this.ch;
    this.ch = null;
    if (!ch) return;
    try {
      ch.unsubscribe();
      ch.presence.unsubscribe();
      await ch.presence.leave();
      await ch.detach();
    } catch {
      /* collegamento gia' chiuso */
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Filo diretto tra i due sfidanti
// ---------------------------------------------------------------------------------------------------------------
export interface OppPos {
  t: number;      // secondi di gara dell'avversario quando ha mandato la posizione
  x: number;
  z: number;
  v: number;
  air: boolean;
}

/** Quello che le schermate di gara usano di una sfida (cosi' in sviluppo si puo' provare con un avversario finto). */
export interface Duel {
  readonly id: string;
  readonly opponent: { name: string; character: string };
  readonly round: number;
  readonly oppGone: boolean;
  /** Ora del server (ms) del VIA di questa gara; null finche' i due non sono pronti. */
  readonly goAt: number | null;
  readonly oppPos: OppPos | null;
  readonly oppFinishMs: number | null;
  readonly myRematch: boolean;
  readonly oppRematch: boolean;
  beginRound(round: number, countdownSec: number): void;
  sendPos(p: OppPos): void;
  sendFinish(ms: number): void;
  sendRematch(): void;
  leave(): void;
}

export class DuelLink implements Duel {
  round = 0;
  oppGone = false;
  goAt: number | null = null;
  oppPos: OppPos | null = null;
  oppFinishMs: number | null = null;
  myRematch = false;
  oppRematch = false;

  readonly id: string;
  readonly opponent: { name: string; character: string };
  /** Chi ha mandato l'invito: e' lui a dare il VIA quando l'altro e' pronto. */
  readonly host: boolean;
  private ch: RealtimeChannel;
  private countdown = 3;
  private readyTimer: ReturnType<typeof setInterval> | null = null;
  private closed = false;

  constructor(c: PubSubClient, id: string, opponent: { name: string; character: string }, host: boolean) {
    this.id = id;
    this.opponent = opponent;
    this.host = host;
    this.ch = c.channels.get(`${DUEL}:${id}`);
  }

  async open(): Promise<void> {
    await this.ch.subscribe((m) => this.onMessage(m));
    await this.ch.presence.subscribe((m) => {
      if (!m.clientId || !same(m.clientId, this.opponent.name)) return;
      if (m.action === 'leave' || m.action === 'absent') this.oppGone = true;
    });
    await this.ch.presence.enter();
  }

  private send(type: string, data: unknown): void {
    if (this.closed) return;
    void this.ch.publish(type, data).catch(() => undefined);
  }

  /** Nuova gara (la prima o una rivincita): chi non ha invitato avvisa che e' pronto finche' non riceve il VIA. */
  beginRound(round: number, countdownSec: number): void {
    this.round = round;
    this.countdown = countdownSec;
    this.goAt = null;
    this.oppPos = null;
    this.oppFinishMs = null;
    this.myRematch = false;
    this.oppRematch = false;
    this.stopReady();
    if (this.host) return;
    let tries = 0;
    const tick = (): void => {
      if (this.goAt !== null || this.closed || ++tries > 40) this.stopReady();
      else this.send('ready', { round });
    };
    this.readyTimer = setInterval(tick, 1000);
    tick();
  }

  private stopReady(): void {
    if (this.readyTimer) clearInterval(this.readyTimer);
    this.readyTimer = null;
  }

  private onMessage(m: InboundMessage): void {
    if (this.closed || !m.clientId || !same(m.clientId, this.opponent.name)) return;
    const d: unknown = m.data;
    switch (m.name) {
      case 'ready': {
        if (!this.host || (d as { round?: unknown })?.round !== this.round || this.round === 0) return;
        // un secondo abbondante perche' il messaggio arrivi, poi il conto alla rovescia: il VIA e' a un'ora precisa
        if (this.goAt === null) this.goAt = serverNow() + 1200 + this.countdown * 1000;
        this.send('go', { round: this.round, at: this.goAt });
        return;
      }
      case 'go': {
        const g = d as { round?: unknown; at?: unknown };
        if (this.host || g?.round !== this.round || typeof g.at !== 'number') return;
        if (Math.abs(g.at - serverNow()) > 60000) return;
        this.goAt = g.at;
        this.stopReady();
        return;
      }
      case 'pos': {
        // [gara, secondi, x, z, velocita', in aria]
        if (!Array.isArray(d) || d[0] !== this.round) return;
        const [, t, x, z, v, air] = d as unknown[];
        if (typeof t !== 'number' || typeof x !== 'number' || typeof z !== 'number' || typeof v !== 'number') return;
        if (this.oppPos && t < this.oppPos.t) return;     // arrivato in ritardo: ce n'e' gia' uno piu' recente
        this.oppPos = { t, x, z, v, air: air === 1 };
        return;
      }
      case 'finish': {
        const f = d as { round?: unknown; ms?: unknown };
        if (f?.round === this.round && typeof f.ms === 'number' && f.ms > 0) this.oppFinishMs = f.ms;
        return;
      }
      case 'rematch':
        if ((d as { round?: unknown })?.round === this.round + 1) this.oppRematch = true;
        return;
      case 'bye':
        this.oppGone = true;
        return;
    }
  }

  sendPos(p: OppPos): void {
    this.send('pos', [this.round, Math.round(p.t * 1000) / 1000, Math.round(p.x), Math.round(p.z), Math.round(p.v), p.air ? 1 : 0]);
  }

  /** Il tempo finale parte tre volte: e' l'unico messaggio che non deve assolutamente perdersi. */
  sendFinish(ms: number): void {
    const round = this.round;
    const go = (): void => {
      if (this.round === round) this.send('finish', { round, ms });
    };
    go();
    setTimeout(go, 1200);
    setTimeout(go, 3500);
  }

  sendRematch(): void {
    this.myRematch = true;
    this.send('rematch', { round: this.round + 1 });
  }

  /** Abbandona la sfida (l'avversario lo viene a sapere subito). */
  leave(): void {
    if (this.closed) return;
    this.send('bye', {});
    this.closed = true;
    this.stopReady();
    const ch = this.ch;
    void (async () => {
      try {
        ch.unsubscribe();
        ch.presence.unsubscribe();
        await ch.presence.leave();
        await ch.detach();
      } catch {
        /* collegamento gia' chiuso */
      }
    })();
  }
}

/** Una sfida finta e modificabile a mano: solo in sviluppo, per controllare la grafica senza rete. */
export interface FakeDuel extends Duel {
  oppGone: boolean;
  oppPos: OppPos | null;
  oppFinishMs: number | null;
  myRematch: boolean;
  oppRematch: boolean;
}

export function fakeDuel(character: string): FakeDuel {
  const d: FakeDuel = {
    id: 'dev-ghost',
    opponent: { name: 'Baldassarre99', character },
    round: 1,
    oppGone: false,
    goAt: Date.now() - 3000,
    oppPos: null,
    oppFinishMs: null,
    myRematch: false,
    oppRematch: false,
    beginRound: () => undefined,
    sendPos: () => undefined,
    sendFinish: () => undefined,
    sendRematch: () => {
      d.myRematch = true;
    },
    leave: () => undefined,
  };
  return d;
}
