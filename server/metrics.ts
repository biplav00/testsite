import type { FastifyInstance } from 'fastify';
import { collectDefaultMetrics, Gauge, Histogram, register } from 'prom-client';
import { pool } from './db.ts';

collectDefaultMetrics();
const duration = new Histogram({
  name: 'http_request_duration_seconds', help: 'Time to answer a request', labelNames: ['method', 'route', 'status'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
});
new Gauge({
  name: 'db_pool_connections', help: 'Database connections, and requests waiting for one', labelNames: ['state'],
  collect() {
    this.set({ state: 'total' }, pool.totalCount);
    this.set({ state: 'idle' }, pool.idleCount);
    this.set({ state: 'waiting' }, pool.waitingCount);
  },
});

export function addMetrics(app: FastifyInstance) {
  app.addHook('onResponse', async (req, reply) => {
    // The route pattern, not the address, so there is one series per route.
    duration.observe({ method: req.method, route: req.routeOptions.url ?? 'unknown', status: reply.statusCode }, reply.elapsedTime / 1000);
  });
  app.get('/metrics', { schema: { hide: true } }, async (_req, reply) => reply.type(register.contentType).send(await register.metrics()));
}
