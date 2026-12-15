/**
 * Vercel edge 出口：统一拒绝公网 /api/actuator/*（API-10）。
 * health/readiness 的本地 Docker healthcheck 与 Railway 探针直连后端，不经过此函数。
 */
export default function handler(req, res) {
  res.statusCode = 404;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ code: 404, message: 'Not Found' }))
}
