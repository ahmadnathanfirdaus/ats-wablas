import express from 'express';
import { config } from './config/index.js';
import { logger } from './utils/logger.js';
import { dashboardRouter } from './routes/dashboard.js';
import { prisma } from './db/client.js';
import { loadRuntimeConfig } from './services/runtimeConfigService.js';
import { whatsappRouter } from './routes/whatsapp.js';

const app = express();
app.use(
  express.json({
    limit: '2mb',
    verify: (req: any, _res, buf) => {
      req.rawBody = buf.toString();
    },
  })
);
app.use(express.urlencoded({ extended: true }));

// Simple empty favicon to avoid 404 noise.
app.get('/favicon.ico', (_req, res) => res.status(204).end());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.use('/dashboard', dashboardRouter);
app.use('/webhook/whatsapp', whatsappRouter);

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  logger.error({ err }, 'Unhandled error');
  res.status(500).json({ error: 'Internal Server Error' });
});

async function start() {
  await loadRuntimeConfig();
  const server = app.listen(config.port, () => {
    logger.info(`Server listening on ${config.port}`);
  });

  process.on('SIGINT', async () => {
    logger.info('Shutting down...');
    await prisma.$disconnect();
    server.close(() => process.exit(0));
  });
}

start().catch((err) => {
  logger.error({ err }, 'Failed to start server');
  process.exit(1);
});
