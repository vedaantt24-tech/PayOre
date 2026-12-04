import { runMigrations } from '../db/migrator.js';

runMigrations({ createDatabase: process.argv.includes('--create') })
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('\nMigration failed:', err.message);
    if (err.code === 'ECONNREFUSED') console.error('Is MariaDB running? Check DB_HOST/DB_PORT in backend/.env');
    if (err.code === 'ER_ACCESS_DENIED_ERROR') console.error('Wrong DB_USER/DB_PASSWORD in backend/.env');
    process.exit(1);
  });
