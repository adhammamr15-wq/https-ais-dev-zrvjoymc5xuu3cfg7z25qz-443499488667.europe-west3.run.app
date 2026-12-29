import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  BACKUP_LOG_FILE,
  BACKUPS_DIR,
  DATA_DIR,
  DB_FILE,
  UPLOADS_DIR,
  writeFileAtomic,
} from './store.ts';
import type { DatabaseState } from './types.ts';

export type BackupReason = 'manual' | 'auto' | 'pre-restore';

export interface BackupUploadFileEntry {
  name: string;
  sizeBytes: number;
  sha256: string;
}

export interface BackupManifest {
  id: string;
  reason: BackupReason;
  createdAt: string;
  dbSha256: string;
  dbSizeBytes: number;
  totalSizeBytes: number;
  counts: {
    users: number;
    admins: number;
    restaurants: number;
    orders: number;
    menuItems: number;
    uploads: number;
  };
  uploadFiles: BackupUploadFileEntry[];
}

export interface BackupLogEntry {
  id: string;
  type: 'backup' | 'restore';
  reason: string;
  status: 'success' | 'error';
  createdAt: string;
  backupId?: string;
  preRestoreBackupId?: string;
  dbSha256?: string;
  sizeBytes?: number;
  counts?: BackupManifest['counts'];
  message: string;
}

const BACKUP_ID_REGEX = /^backup-[0-9A-Za-zTZ._-]+$/;
const DEFAULT_RETENTION_COUNT = 14;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const CHECK_INTERVAL_MS = 60 * 60 * 1000; // check hourly whether a daily backup is due
const MAX_LOG_ENTRIES = 100;

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function getRetentionCount(): number {
  const parsed = Number(process.env.BACKUP_RETENTION_COUNT || DEFAULT_RETENTION_COUNT);
  if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_RETENTION_COUNT;
  return Math.floor(parsed);
}

function resolveBackupDir(backupId: string): string {
  const cleanId = String(backupId || '').trim();
  if (!BACKUP_ID_REGEX.test(cleanId)) {
    throw new Error('معرّف النسخة الاحتياطية غير صالح.');
  }
  const base = path.resolve(BACKUPS_DIR);
  const resolved = path.resolve(base, cleanId);
  if (!resolved.startsWith(base + path.sep)) {
    throw new Error('مسار النسخة الاحتياطية غير مسموح به.');
  }
  return resolved;
}

function readBackupLogInternal(): BackupLogEntry[] {
  if (!fs.existsSync(BACKUP_LOG_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(BACKUP_LOG_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function getBackupLog(): BackupLogEntry[] {
  return readBackupLogInternal();
}

function appendBackupLog(entry: Omit<BackupLogEntry, 'id' | 'createdAt'>): void {
  try {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    const list = readBackupLogInternal();
    list.unshift({
      id: `blog_${crypto.randomBytes(4).toString('hex')}`,
      createdAt: new Date().toISOString(),
      ...entry,
    });
    const trimmed = list.slice(0, MAX_LOG_ENTRIES);
    writeFileAtomic(BACKUP_LOG_FILE, JSON.stringify(trimmed, null, 2), 0o600);
  } catch (err) {
    console.error('[backup] Failed to write backup log:', err instanceof Error ? err.message : err);
  }
}

function listSafeUploadFiles(uploadsDir: string): string[] {
  if (!fs.existsSync(uploadsDir)) return [];
  const base = path.resolve(uploadsDir);
  return fs
    .readdirSync(base)
    .filter((name) => {
      if (!/^[a-zA-Z0-9._-]+$/.test(name)) return false;
      const full = path.resolve(base, name);
      if (!full.startsWith(base + path.sep)) return false;
      return fs.statSync(full).isFile();
    })
    .sort();
}

function validateDatabaseJson(raw: string): DatabaseState {
  const parsed = JSON.parse(raw) as DatabaseState;
  if (
    !parsed ||
    !Array.isArray(parsed.users) ||
    !Array.isArray(parsed.restaurants) ||
    !Array.isArray(parsed.orders) ||
    !Array.isArray(parsed.menuItems)
  ) {
    throw new Error('بنية ملف قاعدة البيانات غير صالحة أو غير مكتملة.');
  }
  return parsed;
}

export function createBackup(
  reason: BackupReason = 'manual',
  options?: { sourceDataDir?: string }
): BackupManifest {
  const sourceDir = options?.sourceDataDir ? path.resolve(options.sourceDataDir) : DATA_DIR;
  const sourceDbFile = path.join(sourceDir, 'mat3am-masr-db.json');
  const sourceUploadsDir = path.join(sourceDir, 'uploads');

  try {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    if (!fs.existsSync(sourceDbFile)) {
      throw new Error(`ملف قاعدة البيانات غير موجود: ${sourceDbFile}`);
    }

    const dbRaw = fs.readFileSync(sourceDbFile, 'utf8');
    const dbParsed = validateDatabaseJson(dbRaw);
    const dbSha256 = crypto.createHash('sha256').update(dbRaw, 'utf8').digest('hex');
    const dbSizeBytes = Buffer.byteLength(dbRaw, 'utf8');

    const createdAt = new Date().toISOString();
    const stamp = createdAt.replace(/[:.]/g, '-');
    const suffix = crypto.randomBytes(2).toString('hex');
    const backupId = `backup-${stamp}-${suffix}-${reason}`;
    const targetDir = resolveBackupDir(backupId);
    const targetUploadsDir = path.join(targetDir, 'uploads');

    fs.mkdirSync(targetUploadsDir, { recursive: true });
    writeFileAtomic(path.join(targetDir, 'mat3am-masr-db.json'), dbRaw, 0o600);

    const uploadFiles: BackupUploadFileEntry[] = [];
    let uploadsTotalBytes = 0;
    for (const fileName of listSafeUploadFiles(sourceUploadsDir)) {
      const srcFile = path.resolve(sourceUploadsDir, fileName);
      const dstFile = path.resolve(targetUploadsDir, fileName);
      const buf = fs.readFileSync(srcFile);
      fs.writeFileSync(dstFile, buf);
      const fileSha = crypto.createHash('sha256').update(buf).digest('hex');
      uploadFiles.push({ name: fileName, sizeBytes: buf.length, sha256: fileSha });
      uploadsTotalBytes += buf.length;
    }

    const manifest: BackupManifest = {
      id: backupId,
      reason,
      createdAt,
      dbSha256,
      dbSizeBytes,
      totalSizeBytes: dbSizeBytes + uploadsTotalBytes,
      counts: {
        users: dbParsed.users.length,
        admins: dbParsed.users.filter((u) => u.role === 'admin').length,
        restaurants: dbParsed.restaurants.length,
        orders: dbParsed.orders.length,
        menuItems: dbParsed.menuItems.length,
        uploads: uploadFiles.length,
      },
      uploadFiles,
    };

    // Never include passwords, env secrets, or sessions.json inside backup manifest or logs
    writeFileAtomic(path.join(targetDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 0o600);

    appendBackupLog({
      type: 'backup',
      reason,
      status: 'success',
      backupId,
      dbSha256,
      sizeBytes: manifest.totalSizeBytes,
      counts: manifest.counts,
      message: `تم إنشاء نسخة احتياطية سليمة (${reason}).`,
    });

    if (reason !== 'pre-restore') {
      pruneOldBackups(getRetentionCount());
    }

    return manifest;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'فشل إنشاء النسخة الاحتياطية.';
    appendBackupLog({
      type: 'backup',
      reason,
      status: 'error',
      message: msg,
    });
    throw err;
  }
}

export function listBackups(): BackupManifest[] {
  if (!fs.existsSync(BACKUPS_DIR)) return [];
  const entries = fs.readdirSync(BACKUPS_DIR);
  const manifests: BackupManifest[] = [];
  for (const name of entries) {
    if (!BACKUP_ID_REGEX.test(name)) continue;
    try {
      const dir = resolveBackupDir(name);
      const manifestPath = path.join(dir, 'manifest.json');
      if (!fs.existsSync(manifestPath)) continue;
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as BackupManifest;
      if (manifest && manifest.id === name && manifest.dbSha256) {
        manifests.push(manifest);
      }
    } catch {
      // Ignore unreadable or legacy non-manifest backup entries
    }
  }
  return manifests.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function verifyBackup(backupId: string): {
  ok: boolean;
  manifest: BackupManifest;
  actualDbSha256: string;
  checkedUploads: number;
  error?: string;
} {
  const dir = resolveBackupDir(backupId);
  const manifestPath = path.join(dir, 'manifest.json');
  const dbPath = path.join(dir, 'mat3am-masr-db.json');
  if (!fs.existsSync(manifestPath) || !fs.existsSync(dbPath)) {
    throw new Error('ملفات النسخة الاحتياطية غير مكتملة.');
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as BackupManifest;
  const dbRaw = fs.readFileSync(dbPath, 'utf8');
  const actualDbSha256 = crypto.createHash('sha256').update(dbRaw, 'utf8').digest('hex');

  if (actualDbSha256 !== manifest.dbSha256) {
    return {
      ok: false,
      manifest,
      actualDbSha256,
      checkedUploads: 0,
      error: 'بصمة قاعدة البيانات داخل النسخة الاحتياطية لا تطابق البيان الأصلي.',
    };
  }

  try {
    validateDatabaseJson(dbRaw);
  } catch (err) {
    return {
      ok: false,
      manifest,
      actualDbSha256,
      checkedUploads: 0,
      error: err instanceof Error ? err.message : 'بنية قاعدة البيانات داخل النسخة غير صالحة.',
    };
  }

  const backupUploadsDir = path.join(dir, 'uploads');
  let checkedUploads = 0;
  for (const item of manifest.uploadFiles || []) {
    if (!/^[a-zA-Z0-9._-]+$/.test(item.name)) {
      return {
        ok: false,
        manifest,
        actualDbSha256,
        checkedUploads,
        error: 'اسم ملف غير صالح داخل قائمة الصور بالنسخة الاحتياطية.',
      };
    }
    const full = path.resolve(backupUploadsDir, item.name);
    if (!full.startsWith(path.resolve(backupUploadsDir) + path.sep) || !fs.existsSync(full)) {
      return {
        ok: false,
        manifest,
        actualDbSha256,
        checkedUploads,
        error: `ملف صورة مفقود من النسخة الاحتياطية: ${item.name}`,
      };
    }
    const actualSha = sha256File(full);
    if (actualSha !== item.sha256) {
      return {
        ok: false,
        manifest,
        actualDbSha256,
        checkedUploads,
        error: `تلف محتمل في ملف الصورة داخل النسخة الاحتياطية: ${item.name}`,
      };
    }
    checkedUploads += 1;
  }

  return { ok: true, manifest, actualDbSha256, checkedUploads };
}

export function pruneOldBackups(retentionCount: number = getRetentionCount()): string[] {
  const safeKeep = Math.max(1, Math.floor(retentionCount));
  const all = listBackups();
  if (all.length <= safeKeep) return [];

  // Identify verified healthy backups so we NEVER delete the last healthy backup
  const healthyIds = new Set<string>();
  for (const b of all) {
    try {
      if (verifyBackup(b.id).ok) healthyIds.add(b.id);
    } catch {
      // skip invalid
    }
  }

  const removed: string[] = [];
  const candidates = all.slice(safeKeep);
  for (const candidate of candidates) {
    if (healthyIds.has(candidate.id) && healthyIds.size <= 1) {
      continue;
    }
    try {
      const dir = resolveBackupDir(candidate.id);
      fs.rmSync(dir, { recursive: true, force: true });
      healthyIds.delete(candidate.id);
      removed.push(candidate.id);
    } catch {
      // Ignore cleanup failure for individual archive
    }
  }
  return removed;
}

export function restoreBackup(params: {
  backupId: string;
  confirm: boolean;
  targetDataDir?: string;
}): {
  ok: true;
  backupId: string;
  targetDataDir: string;
  preRestoreBackupId: string | null;
  dbSha256: string;
  counts: BackupManifest['counts'];
  restoredUploads: number;
} {
  if (params.confirm !== true) {
    throw new Error('يجب تأكيد عملية الاستعادة صراحةً قبل المتابعة.');
  }

  const verification = verifyBackup(params.backupId);
  if (!verification.ok) {
    appendBackupLog({
      type: 'restore',
      reason: 'restore',
      status: 'error',
      backupId: params.backupId,
      message: verification.error || 'فشل التحقق من سلامة النسخة الاحتياطية.',
    });
    throw new Error(verification.error || 'النسخة الاحتياطية تالفة ولا يمكن استعادتها.');
  }

  const targetDir = params.targetDataDir ? path.resolve(params.targetDataDir) : DATA_DIR;
  const targetDbFile = path.join(targetDir, 'mat3am-masr-db.json');
  const targetUploadsDir = path.join(targetDir, 'uploads');
  const backupDir = resolveBackupDir(params.backupId);

  let preRestoreBackupId: string | null = null;
  try {
    fs.mkdirSync(targetUploadsDir, { recursive: true });

    // Mandatory safety backup before overwriting existing target DB
    if (fs.existsSync(targetDbFile)) {
      const safety = createBackup('pre-restore', { sourceDataDir: targetDir });
      preRestoreBackupId = safety.id;
    }

    // Restore database atomically
    const dbRaw = fs.readFileSync(path.join(backupDir, 'mat3am-masr-db.json'), 'utf8');
    const parsedDb = validateDatabaseJson(dbRaw);
    writeFileAtomic(targetDbFile, dbRaw);

    // Restore upload files with strict path confinement and checksum verification
    const backupUploadsDir = path.join(backupDir, 'uploads');
    const resolvedTargetUploads = path.resolve(targetUploadsDir);
    let restoredUploads = 0;
    for (const fileMeta of verification.manifest.uploadFiles || []) {
      const src = path.resolve(backupUploadsDir, fileMeta.name);
      const dst = path.resolve(resolvedTargetUploads, fileMeta.name);
      if (!dst.startsWith(resolvedTargetUploads + path.sep)) {
        throw new Error(`مسار ملف غير مسموح أثناء الاستعادة: ${fileMeta.name}`);
      }
      const buf = fs.readFileSync(src);
      const actualSha = crypto.createHash('sha256').update(buf).digest('hex');
      if (actualSha !== fileMeta.sha256) {
        throw new Error(`فشل التحقق من بصمة الملف أثناء الاستعادة: ${fileMeta.name}`);
      }
      fs.writeFileSync(dst, buf);
      restoredUploads += 1;
    }

    const counts: BackupManifest['counts'] = {
      users: parsedDb.users.length,
      admins: parsedDb.users.filter((u) => u.role === 'admin').length,
      restaurants: parsedDb.restaurants.length,
      orders: parsedDb.orders.length,
      menuItems: parsedDb.menuItems.length,
      uploads: restoredUploads,
    };

    appendBackupLog({
      type: 'restore',
      reason: targetDir === DATA_DIR ? 'live-restore' : 'isolated-restore',
      status: 'success',
      backupId: params.backupId,
      preRestoreBackupId: preRestoreBackupId || undefined,
      dbSha256: verification.actualDbSha256,
      counts,
      message: `تمت استعادة النسخة الاحتياطية بنجاح (${restoredUploads} صورة).`,
    });

    return {
      ok: true,
      backupId: params.backupId,
      targetDataDir: targetDir,
      preRestoreBackupId,
      dbSha256: verification.actualDbSha256,
      counts,
      restoredUploads,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'فشل استعادة النسخة الاحتياطية.';
    appendBackupLog({
      type: 'restore',
      reason: 'restore',
      status: 'error',
      backupId: params.backupId,
      preRestoreBackupId: preRestoreBackupId || undefined,
      message: msg,
    });
    throw err;
  }
}

export function getBackupStatus(): {
  dataDir: string;
  dbFile: string;
  uploadsDir: string;
  backupsDir: string;
  autoBackupEnabled: boolean;
  retentionCount: number;
  backups: BackupManifest[];
  recentLogs: BackupLogEntry[];
} {
  return {
    dataDir: DATA_DIR,
    dbFile: DB_FILE,
    uploadsDir: UPLOADS_DIR,
    backupsDir: BACKUPS_DIR,
    autoBackupEnabled: process.env.AUTO_BACKUP_ENABLED !== 'false',
    retentionCount: getRetentionCount(),
    backups: listBackups(),
    recentLogs: getBackupLog().slice(0, 30),
  };
}

let schedulerTimer: NodeJS.Timeout | null = null;

export function runScheduledDailyBackupIfDue(): BackupManifest | null {
  if (process.env.AUTO_BACKUP_ENABLED === 'false') return null;
  if (!fs.existsSync(DB_FILE)) return null;
  const existing = listBackups();
  const latestAutoOrAny = existing[0];
  if (latestAutoOrAny) {
    const ageMs = Date.now() - Date.parse(latestAutoOrAny.createdAt);
    if (Number.isFinite(ageMs) && ageMs < ONE_DAY_MS) {
      return null;
    }
  }
  try {
    return createBackup('auto');
  } catch (err) {
    console.error('[backup] Daily auto backup failed:', err instanceof Error ? err.message : err);
    return null;
  }
}

export function startDailyBackupScheduler(): void {
  if (process.env.AUTO_BACKUP_ENABLED === 'false') return;
  if (schedulerTimer) return;
  // Run once if no valid backup was created within the last 24h
  runScheduledDailyBackupIfDue();
  schedulerTimer = setInterval(() => {
    runScheduledDailyBackupIfDue();
  }, CHECK_INTERVAL_MS);
  schedulerTimer.unref?.();
}
