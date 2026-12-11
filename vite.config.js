import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';

// In sviluppo serve le funzioni di /api (pensate per Vercel) dentro al server di Vite,
// cosi' `npm run dev` fa partire gioco + API insieme. In produzione non viene usato.
function localApi() {
  return {
    name: 'local-api',
    apply: 'serve',
    configureServer(server) {
      // variabili di .env / .env.local -> process.env (senza sovrascrivere quelle gia' impostate)
      const env = loadEnv(server.config.mode, process.cwd(), '');
      for (const k of ['MONGODB_URI', 'MONGODB_DB', 'JWT_SECRET', 'ABLY_API_KEY', 'STATS_ADMINS']) {
        if (env[k] && !process.env[k]) process.env[k] = env[k];
      }
      const missing = ['MONGODB_URI', 'JWT_SECRET'].filter((k) => !process.env[k]);
      if (missing.length) {
        server.config.logger.warn(`[api] mancano in .env.local: ${missing.join(', ')} (le API risponderanno con errore 500)`);
      }

      server.middlewares.use(async (req, res, next) => {
        const m = /^\/api\/([a-z0-9_-]+)\/?(?:\?.*)?$/i.exec(req.url ?? '');
        if (!m) return next();
        const file = resolve(process.cwd(), 'api', `${m[1]}.js`);
        if (!existsSync(file)) return next();

        // stessa interfaccia che le funzioni ricevono su Vercel
        res.status = (code) => {
          res.statusCode = code;
          return res;
        };
        res.json = (body) => {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(body));
          return res;
        };

        try {
          const chunks = [];
          for await (const c of req) chunks.push(c);
          const raw = Buffer.concat(chunks).toString('utf8');
          if (raw) {
            try { req.body = JSON.parse(raw); } catch { req.body = raw; }
          }
          const mod = await server.ssrLoadModule(`/api/${m[1]}.js`);
          await mod.default(req, res);
        } catch (e) {
          console.error(e);
          if (!res.writableEnded) res.status(500).json({ error: 'Errore del server' });
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [localApi()],
  // due pagine: il gioco e la pagina riservata con classifica e statistiche
  build: { rolldownOptions: { input: { main: resolve(process.cwd(), 'index.html'), classifica: resolve(process.cwd(), 'classifica.html') } } },
  // cambia a ogni build: messa in coda agli indirizzi delle immagini, obbliga il browser a riscaricarle
  define: { __ASSET_VERSION__: JSON.stringify(Date.now().toString(36)) },
});
