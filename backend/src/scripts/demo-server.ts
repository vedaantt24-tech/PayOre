/** Runs PayOre against the separate demo database (default payore_demo) on port 4100. */
process.env.DB_NAME = process.env.DB_NAME_DEMO ?? 'payore_demo';
process.env.PORT = process.env.DEMO_PORT ?? '4100';
await import('../index.js');
