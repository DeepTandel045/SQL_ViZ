const http       = require('http');
const fs         = require('fs');
const path       = require('path');
const { execSync } = require('child_process');

const PORT = 5500;
const ROOT = __dirname;

const MIME = {
  '.html': 'text/html',
  '.css':  'text/css',
  '.js':   'application/javascript',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.svg':  'image/svg+xml',
  '.ico':  'image/x-icon',
};

const server = http.createServer((req, res) => {
  const filePath = path.join(ROOT, req.url === '/' ? 'index.html' : req.url);
  const ext      = path.extname(filePath).toLowerCase();
  const mime     = MIME[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found: ' + req.url); return; }
    res.writeHead(200, { 'Content-Type': mime });
    res.end(data);
  });
});

function freePort(port) {
  try {
    const out = execSync(`netstat -ano | findstr :${port}`, { encoding: 'utf8' });
    const pids = [...new Set(
      out.trim().split('\n')
         .map(l => l.trim().split(/\s+/).pop())
         .filter(p => /^\d+$/.test(p) && p !== '0')
    )];
    pids.forEach(pid => {
      try { execSync(`taskkill /PID ${pid} /F`, { stdio: 'ignore' }); } catch (_) {}
    });
    console.log(`  Freed port ${port} (killed PID(s): ${pids.join(', ')})`);
  } catch (_) {}
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log(`\n  Port ${PORT} is busy — freeing it...\n`);
    freePort(PORT);
    setTimeout(() => server.listen(PORT), 800);
  } else {
    throw err;
  }
});

server.listen(PORT, () => {
  console.log(`\n  SQL Visualizer running at:\n`);
  console.log(`  \x1b[36mhttp://localhost:${PORT}\x1b[0m\n`);
  console.log('  Press Ctrl+C to stop.\n');
});
