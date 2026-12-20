import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import { resolveAppPaths } from './server/config.js';
import { openDatabase, type DbContext } from './server/db/database.js';
import { createApiRouter } from './server/routes/api.js';
import { sessionTokenGuard } from './server/middleware/auth.js';
import { errorHandler } from './server/middleware/errorHandler.js';
import { createBackup } from './server/services/backupService.js';
import { getSettings } from './server/services/settingsService.js';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.PAINTSUITE_BIND_HOST || '0.0.0.0';
const isProd = process.env.NODE_ENV === 'production' || process.env.PAINTSUITE_SERVE_DIST === '1';

async function bootstrap() {
  const paths = resolveAppPaths();
  let dbCtx: DbContext = openDatabase(paths.dbPath);

  const reopenDb = () => {
    dbCtx = openDatabase(paths.dbPath);
    return dbCtx.db;
  };

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '15mb' }));

  // Restrict CORS in desktop mode; allow same-origin in web preview
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (
          origin.startsWith('http://127.0.0.1') ||
          origin.startsWith('http://localhost') ||
          origin.endsWith('.run.app')
        ) {
          return cb(null, true);
        }
        return cb(null, !process.env.PAINTSUITE_API_TOKEN);
      },
      credentials: false,
    })
  );

  // Protect API endpoints with timing-safe session token when running inside Electron
  app.use('/api', sessionTokenGuard, createApiRouter({ getDb: () => dbCtx.db, paths, reopenDb }));
  app.use(errorHandler);

  // Periodic automatic local backup timer (WAL-safe)
  const autoBackupTimer = setInterval(async () => {
    try {
      const settings = getSettings(dbCtx.db);
      if (settings.auto_backup_enabled !== 1) return;
      const intervalHours = Math.max(1, Number(settings.auto_backup_interval_hours || 24));
      const last = dbCtx.db
        .prepare("SELECT created_at FROM backup_logs WHERE backup_type IN ('auto','manual') ORDER BY created_at DESC LIMIT 1")
        .get() as { created_at: string } | undefined;
      const elapsedHours = last ? (Date.now() - new Date(last.created_at).getTime()) / 3600000 : Infinity;
      if (elapsedHours >= intervalHours) {
        await createBackup(dbCtx.db, paths, 'auto', settings.backup_location as string | null);
      }
    } catch (err) {
      console.error('[PaintSuite Auto-Backup]', err);
    }
  }, 60 * 60 * 1000);
  autoBackupTimer.unref?.();

  // Serve built React app in production/Electron, or mount Vite dev middleware in dev/AI Studio
  const distDir = path.resolve(process.cwd(), 'dist');
  if (isProd && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`[PaintSuite] Server listening on http://${HOST}:${PORT}`);
  });

  const shutdown = () => {
    clearInterval(autoBackupTimer);
    server.close(() => {
      dbCtx.close();
      process.exit(0);
    });
    setTimeout(() => {
      try {
        dbCtx.close();
      } catch {
        // ignore
      }
      process.exit(0);
    }, 3000).unref?.();
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

bootstrap().catch((err) => {
  console.error('[PaintSuite] Fatal startup error:', err);
  process.exit(1);
});
