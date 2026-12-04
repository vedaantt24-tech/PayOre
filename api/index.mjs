// Vercel serverless entry: the whole PayOre API (built Express app) runs as one function.
// Static frontend files are served by Vercel from frontend/dist (see vercel.json).
import { createApp } from '../backend/dist/app.js';

const app = createApp();
export default app;
