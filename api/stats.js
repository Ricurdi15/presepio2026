// Statistiche per la pagina riservata classifica.html. Risponde solo a chi ha fatto l'accesso al gioco con un
// account amministratore (vedi statsAccess in server/handlers.js); a tutti gli altri non dice nulla. Fa solo letture.
import { getDb } from '../server/db.js';
import { statsAccess } from '../server/handlers.js';

const TZ = 'Europe/Rome';
const TARGET = 1000;

export default async function stats(req, res) {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET') return res.status(405).json({ error: 'Metodo non consentito' });
    const db = await getDb();
    const access = await statsAccess(req, db);
    if (access.status !== 200) return res.status(access.status).json({ error: access.status === 401 ? 'Accesso richiesto' : 'Non autorizzato' });
    const users = db.collection('users');
    const games = db.collection('games');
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
