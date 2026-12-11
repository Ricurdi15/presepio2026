import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';

const USERNAME_RE = /^[A-Za-z0-9_-]{3,16}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Freno ai tentativi a raffica, per indirizzo di rete: [quanti, in quanti secondi].
// Larghi apposta: da una stessa rete (casa, scuola, ufficio) possono giocare in tanti.
const LIMITS = { register: [30, 3600], login: [40, 600] };
const MAX_POINTS_PER_SEC = 250;   // soglia di plausibilita' (controllo grossolano, non e' anti-cheat vero)
// Corsa dei cammelli. track = numero del percorso (deve coincidere con RACE.track in src/race/track.ts): i tempi
// valgono solo per quel percorso. minMs = tempo sotto il quale una gara e' impossibile (lunghezza / velocita' massima).
const RACE = { track: 1, minMs: 38000, maxMs: 15 * 60 * 1000 };
// Sfide in diretta (Ably): nomi dei canali. Devono coincidere con quelli in src/online.ts.
const DUEL = { lobby: 'presepio-lobby', channel: 'presepio-duel' };
const DUMMY_HASH = bcrypt.hashSync('password-finta', 10);

/**
 * Chi ha vinto una sfida (a, b = nomi in minuscolo), o null se non si sa ancora. Per ciascuno vale il tempo mandato
 * da lui; se manca, quello riferito dall'avversario. Chi abbandona perde contro chi e' arrivato.
 */
export function duelWinner(d, a, b) {
  const t = (n) => {
    const own = d.ms && d.ms[n];
    const seen = d.claim && d.claim[n];
    return typeof own === 'number' ? own : typeof seen === 'number' ? seen : null;
  };
  const ta = t(a);
  const tb = t(b);
  if (ta !== null && tb !== null) return ta < tb ? a : tb < ta ? b : null;
  if (ta !== null && d.left && d.left[b]) return a;
  if (tb !== null && d.left && d.left[a]) return b;
  return null;
}

function send(res, status, body) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json(body);
}

function readBody(req) {
  const b = req.body;
  if (b && typeof b === 'object') return b;
  if (typeof b === 'string') {
    try { return JSON.parse(b); } catch { return {}; }
  }
  return {};
}

function secret() {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 16) throw new Error('JWT_SECRET mancante o troppo corto');
  return s;
}

function sign(user) {
  return jwt.sign({ sub: String(user._id), name: user.username }, secret(), { expiresIn: '30d', algorithm: 'HS256' });
}

function verifyHeader(header) {
  if (!header.startsWith('Bearer ')) return null;
  try { return jwt.verify(header.slice(7), secret(), { algorithms: ['HS256'] }); } catch { return null; }
}

function clientIp(req) {
  const h = req.headers || {};
  const fwd = String(h['x-real-ip'] || h['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket?.remoteAddress || 'sconosciuto';
}

/** true se da questo indirizzo sono arrivate troppe richieste di quel tipo. Se il controllo fallisce, lascia passare. */
async function tooMany(db, req, action) {
  const [max, windowSec] = LIMITS[action];
  try {
    const col = db.collection('attempts');
    const key = `${action}:${clientIp(req)}`;
    const since = new Date(Date.now() - windowSec * 1000);
    if ((await col.countDocuments({ key, at: { $gt: since } })) >= max) return true;
    await col.insertOne({ key, at: new Date() });
  } catch (e) {
    console.error(e);
  }
  return false;
}
const SLOW_DOWN = 'Troppi tentativi: riprova tra qualche minuto';

function validateCreds(username, password) {
  if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
    return 'Nome utente: 3-16 caratteri (lettere, numeri, _ e -)';
  }
  if (typeof password !== 'string' || password.length < 6 || Buffer.byteLength(password) > 72) {
    return 'Password: da 6 a 72 caratteri';
  }
  return null;
}

// Account che possono vedere la pagina delle statistiche: di norma solo "RicTib". Per cambiarli senza toccare il
// codice si puo' impostare su Vercel la variabile STATS_ADMINS (nomi utente separati da virgola).
function statsAdmins() {
  return (process.env.STATS_ADMINS || 'RicTib').split(',').map((n) => n.trim().toLowerCase()).filter(Boolean);
}

/**
 * Controlla chi sta chiedendo le statistiche. Ritorna { status: 200 } se e' un amministratore con l'accesso valido,
 * 401 se non ha fatto l'accesso (o e' scaduto), 403 se l'account non e' tra quelli ammessi.
 */
export async function statsAccess(req, db) {
  const auth = verifyHeader((req.headers && req.headers.authorization) || '');
  if (!auth) return { status: 401 };
  let user = null;
  try { user = await db.collection('users').findOne({ _id: new ObjectId(auth.sub) }); } catch { user = null; }
  if (!user) return { status: 401 };
  return { status: statsAdmins().includes(user.usernameLower) ? 200 : 403 };
}

const safe = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    console.error(e);
    send(res, 500, { error: 'Errore del server' });
  }
};

/** getDb e' iniettato cosi' la logica si puo' testare senza MongoDB. */
export function makeHandlers(getDb) {
  const register = safe(async (req, res) => {
    if (req.method !== 'POST') return send(res, 405, { error: 'Metodo non consentito' });
    const { username, password } = readBody(req);
    const email = typeof readBody(req).email === 'string' ? readBody(req).email.trim() : '';
    const err = validateCreds(username, password);
    if (err) return send(res, 400, { error: err });
    if (email.length > 254 || !EMAIL_RE.test(email)) return send(res, 400, { error: 'Indirizzo email non valido' });

    const db = await getDb();
    if (await tooMany(db, req, 'register')) return send(res, 429, { error: SLOW_DOWN });
    const doc = {
      username,
      usernameLower: username.toLowerCase(),
      email,
      emailLower: email.toLowerCase(),
      passwordHash: await bcrypt.hash(password, 10),
      best: 0,
      bestAt: null,
      createdAt: new Date(),
    };
    try {
      doc._id = (await db.collection('users').insertOne(doc)).insertedId;
    } catch (e) {
      if (e && e.code === 11000) {
        const onEmail = Boolean(e.keyPattern?.emailLower) || /emailLower/.test(String(e.message));
        return send(res, 409, { error: onEmail ? 'Email già registrata' : 'Nome utente già in uso' });
      }
      throw e;
    }
    send(res, 201, { token: sign(doc), username, best: 0 });
  });

  const login = safe(async (req, res) => {
    if (req.method !== 'POST') return send(res, 405, { error: 'Metodo non consentito' });
    const { username, password } = readBody(req);
    if (typeof username !== 'string' || typeof password !== 'string') {
      return send(res, 400, { error: 'Dati mancanti' });
    }
    const db = await getDb();
    if (await tooMany(db, req, 'login')) return send(res, 429, { error: SLOW_DOWN });
    const user = await db.collection('users').findOne({ usernameLower: username.trim().toLowerCase() });
    // si confronta sempre un hash, cosi' i tempi non rivelano se l'utente esiste
    const ok = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
    if (!user || !ok) return send(res, 401, { error: 'Credenziali non valide' });
    send(res, 200, { token: sign(user), username: user.username, best: user.best ?? 0 });
  });

  // L'accesso salvato nel browser e' ancora valido? (l'account potrebbe non esistere piu', o l'accesso essere scaduto)
  const me = safe(async (req, res) => {
    if (req.method !== 'GET') return send(res, 405, { error: 'Metodo non consentito' });
    const auth = verifyHeader(req.headers.authorization || '');
    if (!auth) return send(res, 401, { error: 'Accesso scaduto' });
    const db = await getDb();
    let user = null;
    try { user = await db.collection('users').findOne({ _id: new ObjectId(auth.sub) }); } catch { user = null; }
    if (!user) return send(res, 401, { error: 'Account non trovato' });
    // raceBestMs = miglior tempo nella Corsa dei cammelli sul percorso attuale (null se non ne ha)
    const raceBestMs = user.raceTrack === RACE.track && user.raceBestMs > 0 ? user.raceBestMs : null;
    send(res, 200, { username: user.username, best: user.best ?? 0, raceBestMs });
  });

  // Ogni partita viene registrata (anche quella degli ospiti). Solo gli utenti loggati
  // aggiornano il proprio record in classifica.
  const game = safe(async (req, res) => {
    if (req.method !== 'POST') return send(res, 405, { error: 'Metodo non consentito' });
    const b = readBody(req);
    const score = b.score;
    const dur = b.durationSec;
    if (!Number.isInteger(score) || score < 0 || score > 1_000_000) return send(res, 400, { error: 'Punteggio non valido' });
    if (typeof dur !== 'number' || !Number.isFinite(dur) || dur < 0 || dur > 86_400) return send(res, 400, { error: 'Durata non valida' });

    const db = await getDb();
    const users = db.collection('users');

    const header = req.headers.authorization || '';
    let authError = false;
    let user = null;
    if (header) {
      const auth = verifyHeader(header);
      if (auth) {
        try { user = await users.findOne({ _id: new ObjectId(auth.sub) }); } catch { user = null; }
      }
      if (!user) authError = true;   // token scaduto o utente inesistente: il client deve rifare il login
    }

    const suspicious = score > 100 + dur * MAX_POINTS_PER_SEC;
    const guestName = typeof b.name === 'string' ? b.name.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) : '';

    await db.collection('games').insertOne({
      userId: user ? user._id : null,
      name: user ? user.username : guestName || 'Ospite',
      guest: !user,
      score,
      durationSec: Math.round(dur),
      reachedTarget: b.reachedTarget === true,
      suspicious,
      at: new Date(),
    });

    let best = user ? (user.best ?? 0) : 0;
    let isRecord = false;
    if (user && !suspicious && score > best) {
      const r = await users.updateOne(
        { _id: user._id, $or: [{ best: { $lt: score } }, { best: { $exists: false } }] },
        { $set: { best: score, bestAt: new Date() } },
      );
      if (r.modifiedCount === 1) {
        best = score;
        isRecord = true;
      }
    }
    send(res, 200, { guest: !user, best, isRecord, authError });
  });

  const leaderboard = safe(async (req, res) => {
    if (req.method !== 'GET') return send(res, 405, { error: 'Metodo non consentito' });
    // /api/leaderboard = i primi 10; /api/leaderboard?all=1 = classifica completa (primi 100)
    const all = new URL(req.url ?? '', 'http://localhost').searchParams.has('all');
    const db = await getDb();
    const rows = await db
      .collection('users')
      .find({ best: { $gt: 0 } })
      .sort({ best: -1, bestAt: 1 })
      .limit(all ? 100 : 10)
      .project({ username: 1, best: 1 })
      .toArray();
    send(res, 200, { rows: rows.map((r) => ({ name: r.username, score: r.best })) });
  });

  // Corsa dei cammelli: GET = classifica dei tempi (il piu' basso vince), POST = registra una gara finita.
  const race = safe(async (req, res) => {
    const db = await getDb();
    const users = db.collection('users');
    if (req.method === 'GET') {
      const all = new URL(req.url ?? '', 'http://localhost').searchParams.has('all');
      const rows = await users
        .find({ raceTrack: RACE.track, raceBestMs: { $gt: 0 } })
        .sort({ raceBestMs: 1, raceBestAt: 1 })
        .limit(all ? 100 : 10)
        .project({ username: 1, raceBestMs: 1 })
        .toArray();
      return send(res, 200, { track: RACE.track, rows: rows.map((r) => ({ name: r.username, ms: r.raceBestMs })) });
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'Metodo non consentito' });
    const b = readBody(req);
    const ms = b.ms;
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0 || ms > RACE.maxMs) return send(res, 400, { error: 'Tempo non valido' });
    if (b.track !== RACE.track) return send(res, 409, { error: 'Versione del gioco non aggiornata: ricarica la pagina' });

    const header = req.headers.authorization || '';
    let authError = false;
    let user = null;
    if (header) {
      const auth = verifyHeader(header);
      if (auth) {
        try { user = await users.findOne({ _id: new ObjectId(auth.sub) }); } catch { user = null; }
      }
      if (!user) authError = true;
    }
    const time = Math.round(ms * 1000) / 1000;          // al millesimo di millisecondo: i pareggi sono rarissimi
    const suspicious = time < RACE.minMs;
    const guestName = typeof b.name === 'string' ? b.name.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) : '';
    await db.collection('races').insertOne({
      userId: user ? user._id : null,
      name: user ? user.username : guestName || 'Ospite',
      guest: !user,
      ms: time,
      track: RACE.track,
      suspicious,
      at: new Date(),
    });

    const had = user && user.raceTrack === RACE.track && user.raceBestMs > 0 ? user.raceBestMs : null;
    let best = had;
    let isRecord = false;
    if (user && !suspicious && (had === null || time < had)) {
      const r = await users.updateOne(
        { _id: user._id, $or: [{ raceTrack: { $ne: RACE.track } }, { raceBestMs: { $exists: false } }, { raceBestMs: { $gt: time } }] },
        { $set: { raceBestMs: time, raceBestAt: new Date(), raceTrack: RACE.track } },
      );
      if (r.modifiedCount === 1) {
        best = time;
        isRecord = true;
      }
    }
    send(res, 200, { guest: !user, bestMs: best, isRecord, authError });
  });

  /** Chi sta chiamando, se ha un accesso valido e l'account esiste ancora (altrimenti null). */
  async function currentUser(req, db) {
    const auth = verifyHeader((req.headers && req.headers.authorization) || '');
    if (!auth) return null;
    try { return await db.collection('users').findOne({ _id: new ObjectId(auth.sub) }); } catch { return null; }
  }

  // Sfide in diretta: il gioco chiede qui un "permesso" a tempo per collegarsi ad Ably con il proprio nome utente.
  // La chiave segreta di Ably resta sul server; il permesso vale solo per la sala d'attesa e i canali delle sfide.
  const ably = safe(async (req, res) => {
    const key = process.env.ABLY_API_KEY || '';
    const cut = key.indexOf(':');
    if (cut < 1) return send(res, 503, { error: 'Sfide online non disponibili' });
    const db = await getDb();
    const user = await currentUser(req, db);
    if (!user) return send(res, 401, { error: 'Per le sfide online serve un account: accedi o registrati' });
    const token = jwt.sign(
      {
        'x-ably-capability': JSON.stringify({
          [DUEL.lobby]: ['subscribe', 'publish', 'presence'],
          [`${DUEL.channel}:*`]: ['subscribe', 'publish', 'presence'],
        }),
        'x-ably-clientId': user.username,
      },
      key.slice(cut + 1),
      { algorithm: 'HS256', keyid: key.slice(0, cut), expiresIn: 3600 },
    );
    send(res, 200, { token, name: user.username });
  });

  /** Punteggio delle sfide tra due giocatori (nomi in minuscolo): quante ne ha vinte ciascuno. */
  async function duelScore(db, me, opp) {
    const pair = [me, opp].sort().join('|');
    const rows = await db.collection('duels').find({ pair }).sort({ at: -1 }).limit(500).toArray();
    let mine = 0;
    let theirs = 0;
    for (const d of rows) {
      const w = duelWinner(d, me, opp);
      if (w === me) mine++;
      else if (w === opp) theirs++;
    }
    return { me: mine, them: theirs };
  }

  // Sfide 1 contro 1. POST = registra come e' finita una sfida (ognuno dei due manda il proprio tempo e quello che
  // ha visto dell'avversario); GET ?vs=nome = punteggio delle sfide contro quel giocatore.
  const duel = safe(async (req, res) => {
    const db = await getDb();
    const user = await currentUser(req, db);
    if (!user) return send(res, 401, { error: 'Accesso richiesto' });
    const me = user.usernameLower;
    const isGet = req.method === 'GET';
    if (!isGet && req.method !== 'POST') return send(res, 405, { error: 'Metodo non consentito' });
    const b = isGet ? {} : readBody(req);
    const rawOpp = isGet ? new URL(req.url ?? '', 'http://localhost').searchParams.get('vs') : b.opponent;
    if (typeof rawOpp !== 'string' || !USERNAME_RE.test(rawOpp)) return send(res, 400, { error: 'Avversario non valido' });
    const opp = rawOpp.toLowerCase();
    if (opp === me) return send(res, 400, { error: 'Avversario non valido' });
    if (isGet) return send(res, 200, { score: await duelScore(db, me, opp) });

    if (!(await db.collection('users').findOne({ usernameLower: opp }, { projection: { _id: 1 } }))) {
      return send(res, 400, { error: 'Avversario non valido' });
    }
    if (typeof b.id !== 'string' || !/^[A-Za-z0-9_-]{6,40}$/.test(b.id)) return send(res, 400, { error: 'Sfida non valida' });
    const round = Number.isInteger(b.round) && b.round >= 1 && b.round <= 999 ? b.round : 1;
    if (b.track !== RACE.track) return send(res, 409, { error: 'Versione del gioco non aggiornata: ricarica la pagina' });
    const time = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= RACE.minMs && v <= RACE.maxMs ? Math.round(v * 1000) / 1000 : null);
    const pair = [me, opp].sort().join('|');
    const set = {};
    const ms = time(b.ms);
    const oppMs = time(b.oppMs);
    if (ms !== null) set[`ms.${me}`] = ms;                 // il proprio tempo: vale sempre
    if (oppMs !== null) set[`claim.${opp}`] = oppMs;       // quello dell'avversario: vale solo finche' non lo manda lui
    if (b.oppLeft === true) set[`left.${opp}`] = true;     // l'avversario ha abbandonato
    const _id = `${b.id}:${round}`;
    const col = db.collection('duels');
    const had = await col.findOne({ _id });
    if (had && had.pair !== pair) return send(res, 403, { error: 'Sfida non valida' });
    if (!had) {
      try {
        await col.insertOne({ _id, pair, track: RACE.track, at: new Date() });
      } catch (e) {
        if (!e || e.code !== 11000) throw e;   // l'ha appena creata l'avversario: va bene
      }
    }
    if (Object.keys(set).length) await col.updateOne({ _id, pair }, { $set: set });
    send(res, 200, { score: await duelScore(db, me, opp) });
  });

  return { register, login, me, game, leaderboard, race, ably, duel };
}
