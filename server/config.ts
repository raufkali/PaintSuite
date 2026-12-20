import fs from 'node:fs';
import path from 'node:path';

export interface AppPaths {
  dataDir: string;
  dbPath: string;
  backupsDir: string;
  uploadsDir: string;
  receiptsDir: string;
  logosDir: string;
}

export function resolveAppPaths(customDataDir?: string): AppPaths {
  const baseDir = customDataDir
    ? path.resolve(customDataDir)
    : process.env.PAINTSUITE_DATA_DIR
      ? path.resolve(process.env.PAINTSUITE_DATA_DIR)
      : path.resolve(process.cwd(), 'data');

  const backupsDir = path.join(baseDir, 'backups');
  const uploadsDir = path.join(baseDir, 'uploads');
  const receiptsDir = path.join(uploadsDir, 'receipts');
  const logosDir = path.join(uploadsDir, 'logos');
  const dbPath = path.join(baseDir, 'paintsuite.sqlite');

  for (const dir of [baseDir, backupsDir, uploadsDir, receiptsDir, logosDir]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  return { dataDir: baseDir, dbPath, backupsDir, uploadsDir, receiptsDir, logosDir };
}

export function isPathInside(baseDir: string, candidatePath: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedCandidate = path.resolve(candidatePath);
  return (
    resolvedCandidate === resolvedBase ||
    resolvedCandidate.startsWith(resolvedBase + path.sep)
  );
}

export function sanitizeFilename(name: string): string {
  return path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
}
