import 'dotenv/config';
import {
  createBackup,
  getBackupStatus,
  restoreBackup,
  verifyBackup,
} from './backup.ts';

const args = process.argv.slice(2);
const cmd = args[0] || 'status';

try {
  if (cmd === 'status' || cmd === 'list') {
    const status = getBackupStatus();
    console.log(JSON.stringify(status, null, 2));
  } else if (cmd === 'create' || cmd === 'backup') {
    const manifest = createBackup('manual');
    console.log(JSON.stringify(manifest, null, 2));
  } else if (cmd === 'verify') {
    const id = args[1];
    if (!id) throw new Error('Usage: verify <backupId>');
    const result = verifyBackup(id);
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exit(1);
  } else if (cmd === 'restore') {
    const id = args[1];
    const confirmed = args.includes('--confirm');
    const targetIdx = args.indexOf('--target');
    const targetDataDir = targetIdx >= 0 ? args[targetIdx + 1] : undefined;
    if (!id) throw new Error('Usage: restore <backupId> --confirm [--target <dir>]');
    const result = restoreBackup({ backupId: id, confirm: confirmed, targetDataDir });
    console.log(JSON.stringify(result, null, 2));
  } else {
    throw new Error('Unknown command. Use: status | create | verify <id> | restore <id> --confirm [--target <dir>]');
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
