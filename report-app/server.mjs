import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createReadStream, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const appRoot = __dirname;
const outputRoot = path.join(projectRoot, 'output');
const port = Number.parseInt(process.env.REPORT_PORT || '4173', 10);

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

createServer(async (request, response) => {
  const requestUrl = new URL(request.url || '/', `http://${request.headers.host}`);
  const pathname = decodeURIComponent(requestUrl.pathname);

  try {
    if (pathname.startsWith('/output/')) {
      return serveFile(path.join(projectRoot, pathname), response);
    }

    const filePath = pathname === '/' ? path.join(appRoot, 'index.html') : path.join(appRoot, pathname.replace(/^\//, ''));
    if (existsSync(filePath)) {
      return serveFile(filePath, response);
    }

    return serveFile(path.join(appRoot, 'index.html'), response);
  } catch (error) {
    response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end(error instanceof Error ? error.message : String(error));
  }
}).listen(port, () => {
  console.log(`Font audit viewer running at http://127.0.0.1:${port}`);
  console.log(`Serving app from ${appRoot}`);
  console.log(`Serving audit JSON from ${outputRoot}`);
});

function serveFile(filePath, response) {
  const normalized = path.normalize(filePath);
  const allowedRoots = [appRoot, outputRoot];
  if (!allowedRoots.some((root) => normalized.startsWith(root))) {
    response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Forbidden');
    return;
  }

  if (!existsSync(normalized)) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Not found');
    return;
  }

  const extension = path.extname(normalized).toLowerCase();
  response.writeHead(200, { 'Content-Type': mimeTypes[extension] || 'application/octet-stream' });
  createReadStream(normalized).pipe(response);
}