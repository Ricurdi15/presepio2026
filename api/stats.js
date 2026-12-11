// Statistiche per la pagina riservata classifica.html. Risponde solo a chi ha fatto l'accesso al gioco con un
// account amministratore (vedi statsAccess in server/handlers.js); a tutti gli altri non dice nulla. Fa solo letture.
import { getDb } from '../server/db.js';
import { duelWinner, statsAccess } from '../server/handlers.js';

const TZ = 'Europe/Rome';
const TARGET = 1000;

/** Statistiche della Corsa dei cammelli: gare da soli e sfide 1 contro 1. */
export async function raceStats(db) {
  const users = db.collection('users');
  const races = db.collection('races');
  const duels = db.collection('duels');
  const startOfToday = new Date(new Date().toLocaleDateString('sv-SE', { timeZone: TZ }) + 'T00:00:00');
  const day = (field) => ({ $dateToString: { date: field, format: '%Y-%m-%d', timezone: TZ } });
  const [
    nUsers, nRanked, nRaces, nGuest, nToday, nSuspicious, totals, racers, guestNames,
    perDay, duelsPerDay, buckets, last, perUser, duelRows, nDuelsToday,
  ] = await Promise.all([
    users.countDocuments(),
    users.countDocuments({ raceBestMs: { $gt: 0 } }),
    races.countDocuments(),
    races.countDocuments({ guest: true }),
    races.countDocuments({ at: { $gte: startOfToday } }),
    races.countDocuments({ suspicious: true }),
    races.aggregate([{ $match: { suspicious: { $ne: true } } }, { $group: { _id: null, ms: { $sum: '$ms' }, avg: { $avg: '$ms' }, best: { $min: '$ms' }, worst: { $max: '$ms' } } }]).toArray(),
    races.distinct('userId', { userId: { $ne: null } }),
    races.distinct('name', { guest: true }),
    races.aggregate([
      { $group: { _id: day('$at'), races: { $sum: 1 }, guests: { $sum: { $cond: ['$guest', 1, 0] } }, best: { $min: { $cond: [{ $eq: ['$suspicious', true] }, null, '$ms'] } }, ms: { $sum: '$ms' }, who: { $addToSet: '$name' } } },
      { $project: { races: 1, guests: 1, best: 1, ms: 1, people: { $size: '$who' } } },
      { $sort: { _id: -1 } }, { $limit: 30 },
    ]).toArray(),
    duels.aggregate([{ $group: { _id: day('$at'), n: { $sum: 1 } } }]).toArray(),
    races.aggregate([
      { $bucket: { groupBy: '$ms', boundaries: [0, 46000, 48000, 50000, 55000, 60000, 70000, 100000000], default: 'altro', output: { n: { $sum: 1 } } } },
    ]).toArray(),
    races.find().sort({ at: -1 }).limit(150).project({ _id: 0, name: 1, guest: 1, ms: 1, at: 1, suspicious: 1 }).toArray(),
    races.aggregate([{ $match: { userId: { $ne: null } } }, { $group: { _id: '$userId', n: { $sum: 1 }, ms: { $sum: '$ms' }, last: { $max: '$at' } } }]).toArray(),
    duels.find().sort({ at: -1 }).limit(5000).project({ pair: 1, ms: 1, claim: 1, left: 1 }).toArray(),
    duels.countDocuments({ at: { $gte: startOfToday } }),
  ]);

  // sfide: quante ne ha giocate e vinte ciascuno (i nomi nelle sfide sono in minuscolo)
  const duelBy = new Map();
  const pairs = new Set();
  let decided = 0;
  for (const d of duelRows) {
    const [a, b] = String(d.pair || '').split('|');
    if (!a || !b) continue;
    pairs.add(d.pair);
    const w = duelWinner(d, a, b);
    if (w) decided++;
    for (const n of [a, b]) {
      const e = duelBy.get(n) || { played: 0, won: 0 };
      e.played++;
      if (w === n) e.won++;
      duelBy.set(n, e);
    }
  }

  const ids = perUser.map((p) => p._id);
  const accounts = ids.length ? await users.find({ _id: { $in: ids } }).project({ username: 1, usernameLower: 1, raceBestMs: 1, raceBestAt: 1 }).toArray() : [];
  const byId = new Map(perUser.map((p) => [String(p._id), p]));
  const duelsByDay = new Map(duelsPerDay.map((d) => [d._id, d.n]));
  const t = totals[0] || { ms: 0, avg: 0, best: 0, worst: 0 };
  return {
    game: 'race',
    users: { total: nUsers, ranked: nRanked, played: racers.length },
    races: {
      total: nRaces, guests: nGuest, registered: nRaces - nGuest, today: nToday, suspicious: nSuspicious, guestNames: guestNames.length,
      totalMs: t.ms, avgMs: t.avg, bestMs: t.best, worstMs: t.worst,
    },
    duels: { total: duelRows.length, today: nDuelsToday, decided, pairs: pairs.size, players: duelBy.size },
    perDay: perDay.map((d) => ({ day: d._id, races: d.races, guests: d.guests, people: d.people, best: d.best, ms: d.ms, duels: duelsByDay.get(d._id) || 0 })),
    buckets: buckets.map((b) => ({ from: b._id, n: b.n })),
    lastRaces: last,
    accounts: accounts
      .map((u) => {
        const r = byId.get(String(u._id));
        const d = duelBy.get(u.usernameLower) || { played: 0, won: 0 };
        return { name: u.username, bestMs: u.raceBestMs || null, races: r ? r.n : 0, ms: r ? r.ms : 0, last: r ? r.last : null, duels: d.played, duelsWon: d.won };
      })
      .sort((a, b) => (a.bestMs || 1e12) - (b.bestMs || 1e12)),
  };
}

export default async function stats(req, res) {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET') return res.status(405).json({ error: 'Metodo non consentito' });
    const db = await getDb();
    const access = await statsAccess(req, db);
    if (access.status !== 200) return res.status(access.status).json({ error: access.status === 401 ? 'Accesso richiesto' : 'Non autorizzato' });
    const users = db.collection('users');
    const games = db.collection('games');
    // ?game=race = statistiche della Corsa dei cammelli (gare nella raccolta "races", sfide in "duels");
    // senza parametro = statistiche del Classic (partite nella raccolta "games")
    if (new URL(req.url ?? '', 'http://localhost').searchParams.get('game') === 'race') return res.status(200).json(await raceStats(db));
    const startOfToday = new Date(new Date().toLocaleDateString('sv-SE', { timeZone: TZ }) + 'T00:00:00');
    const day = (field) => ({ $dateToString: { date: field, format: '%Y-%m-%d', timezone: TZ } });

    const [
      nUsers, nUsersEmail, nUsersScored, nUsersTarget, nUsersToday,
      nGames, nGuestGames, nGamesToday, nTargetGames, nSuspicious,
      totals, activeUsers, guestNames, perDay, usersPerDay, buckets, lastGames, accounts, gamesPerUser,
    ] = await Promise.all([
      users.countDocuments(),
      users.countDocuments({ emailLower: { $type: 'string' } }),
      users.countDocuments({ best: { $gt: 0 } }),
      users.countDocuments({ best: { $gte: TARGET } }),
      users.countDocuments({ createdAt: { $gte: startOfToday } }),
      games.countDocuments(),
      games.countDocuments({ guest: true }),
      games.countDocuments({ at: { $gte: startOfToday } }),
      games.countDocuments({ score: { $gte: TARGET } }),
      games.countDocuments({ suspicious: true }),
      games.aggregate([{ $group: { _id: null, sec: { $sum: '$durationSec' }, avgScore: { $avg: '$score' }, avgSec: { $avg: '$durationSec' }, maxScore: { $max: '$score' }, maxSec: { $max: '$durationSec' } } }]).toArray(),
      games.distinct('userId', { userId: { $ne: null } }),
      games.distinct('name', { guest: true }),
      games.aggregate([
        { $group: { _id: day('$at'), games: { $sum: 1 }, guests: { $sum: { $cond: ['$guest', 1, 0] } }, target: { $sum: { $cond: [{ $gte: ['$score', TARGET] }, 1, 0] } }, best: { $max: '$score' }, sec: { $sum: '$durationSec' } } },
        { $sort: { _id: -1 } }, { $limit: 30 },
      ]).toArray(),
      users.aggregate([{ $group: { _id: day('$createdAt'), n: { $sum: 1 } } }]).toArray(),
      games.aggregate([
        { $bucket: { groupBy: '$score', boundaries: [0, 100, 250, 500, 1000, 2000, 1000001], default: 'altro', output: { n: { $sum: 1 } } } },
      ]).toArray(),
      games.find().sort({ at: -1 }).limit(150).project({ _id: 0, name: 1, guest: 1, score: 1, durationSec: 1, at: 1, suspicious: 1 }).toArray(),
      users.find().sort({ createdAt: -1 }).limit(200).project({ username: 1, best: 1, bestAt: 1, createdAt: 1 }).toArray(),
      games.aggregate([{ $match: { userId: { $ne: null } } }, { $group: { _id: '$userId', n: { $sum: 1 }, sec: { $sum: '$durationSec' }, last: { $max: '$at' } } }]).toArray(),
    ]);

    const perUser = new Map(gamesPerUser.map((g) => [String(g._id), g]));
    const regByDay = new Map(usersPerDay.map((d) => [d._id, d.n]));
    const t = totals[0] || { sec: 0, avgScore: 0, avgSec: 0, maxScore: 0, maxSec: 0 };

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      users: { total: nUsers, withEmail: nUsersEmail, scored: nUsersScored, reachedTarget: nUsersTarget, today: nUsersToday, played: activeUsers.length },
      games: {
        total: nGames, guests: nGuestGames, registered: nGames - nGuestGames, today: nGamesToday,
        reachedTarget: nTargetGames, suspicious: nSuspicious, guestNames: guestNames.length,
        totalSec: t.sec, avgScore: t.avgScore, avgSec: t.avgSec, maxScore: t.maxScore, maxSec: t.maxSec,
      },
      perDay: perDay.map((d) => ({ day: d._id, games: d.games, guests: d.guests, target: d.target, best: d.best, sec: d.sec, signups: regByDay.get(d._id) || 0 })),
      buckets: buckets.map((b) => ({ from: b._id, n: b.n })),
      lastGames,
      accounts: accounts.map((u) => {
        const g = perUser.get(String(u._id));
        return { name: u.username, best: u.best || 0, bestAt: u.bestAt, createdAt: u.createdAt, games: g ? g.n : 0, sec: g ? g.sec : 0, last: g ? g.last : null };
      }),
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Errore del server' });
  }
}
