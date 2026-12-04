import { createBackup } from '../services/backup.js';
createBackup().then((f) => { console.log(`Backup saved to ${f}`); process.exit(0); })
  .catch((e) => { console.error(`Backup failed: ${e.message}\nIf mariadb-dump is not found, set MARIADB_BIN_DIR in backend/.env`); process.exit(1); });
