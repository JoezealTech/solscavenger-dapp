import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

function wrapRes(res) {
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (data) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(data));
    return res;
  };
  return res;
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    if (req.method === 'GET' || req.method === 'OPTIONS') {
      resolve({});
      return;
    }
    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', () => {
      try {
        resolve(JSON.parse(bodyStr || '{}'));
      } catch {
        resolve({});
      }
    });
  });
}

const apiDevPlugin = () => ({
  name: 'api-dev-middleware',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const url = req.url ? req.url.split('?')[0] : '';
      if (url === '/api/sponsor-info') {
        const handler = (await import('./api/sponsor-info.js')).default;
        return handler(req, wrapRes(res));
      }
      if (url === '/api/sponsor') {
        req.body = await readJsonBody(req);
        const handler = (await import('./api/_sponsorSource.js')).default;
        return handler(req, wrapRes(res));
      }
      if (url === '/api/rpc') {
        req.body = await readJsonBody(req);
        const handler = (await import('./api/rpc.js')).default;
        return handler(req, wrapRes(res));
      }
      if (url === '/api/actions/reclaim') {
        req.body = await readJsonBody(req);
        const handler = (await import('./api/actions/_reclaimSource.js')).default;
        return handler(req, wrapRes(res));
      }
      next();
    });
  }
});

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  Object.assign(process.env, env);
  const rpcTarget = env.RPC_MAINNET || env.VITE_RPC_MAINNET || 'https://api.mainnet-beta.solana.com';

  return {
    plugins: [react(), apiDevPlugin()],
    resolve: {
      alias: {
        buffer: 'buffer/'
      }
    },
    server: {
      port: 3000,
      host: true,
      proxy: {
        '/solana-rpc': {
          target: rpcTarget,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/solana-rpc/, ''),
          configure: (proxy) => {
            proxy.on('proxyReq', (proxyReq) => {
              proxyReq.removeHeader('origin');
              proxyReq.removeHeader('referer');
            });
          }
        }
      }
    },
    define: {
      'process.env': {},
      global: 'globalThis'
    }
  };
});
