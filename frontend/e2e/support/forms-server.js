'use strict';
// Child process of the live forms run: the real Express app and the built frontend on one loopback port,
// against a throwaway database that this process creates, migrates, fills with fixtures and drops.
// Background schedulers are not started, and every outside adapter is switched off.
const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const BACKEND = path.resolve(__dirname, '../../../backend');
const [host, port] = String(process.env.E2E_FORMS_PG || '').split(':');
const site = path.resolve(process.env.E2E_FORMS_BUILD || path.join(__dirname, '../../build'));
const template = process.env.E2E_FORMS_TEMPLATE || '';
if (!['127.0.0.1', 'localhost', '::1'].includes(host)) throw new Error('E2E_FORMS_PG must be a loopback server');
if (!fs.existsSync(path.join(site, 'index.html'))) throw new Error(`No built frontend in ${site}`);

const DB = `qdb_forms_${crypto.randomBytes(5).toString('hex')}`;
const user = process.env.E2E_FORMS_PG_USER || 'postgres';
const password = process.env.E2E_FORMS_PG_PASSWORD || 'x';
for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'EMAIL_USER', 'EMAIL_PASS', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'WEBHOOK_URL']) process.env[key] = '';
Object.assign(process.env, {
  DB_HOST: host, DB_PORT: port || '5432', DB_NAME: DB, DB_USER: user, DB_PASSWORD: password, DB_SSL: 'false',
  APP_ENV: 'test', NODE_ENV: 'test', JWT_SECRET: crypto.randomBytes(32).toString('hex'),
  WEBHOOK_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
  AUTH_RATE_LIMIT_PER_15_MIN: '100000', API_RATE_LIMIT_PER_15_MIN: '1000000', RATE_LIMIT_MAX: '1000000',
});
const { Client } = require(path.join(BACKEND, 'node_modules/pg'));

async function admin(sql) {
  const client = new Client({ host, port: Number(port || 5432), user, password, database: 'postgres' });
  await client.connect();
  try { return (await client.query(sql)).rows; } finally { await client.end(); }
}
const drop = () => admin(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`).catch(() => {});

async function main() {
  if (template && !/^qdb_[a-z0-9_]+$/.test(template)) throw new Error('Refusing a template that is not a throwaway database');
  await admin(`CREATE DATABASE ${DB}${template ? ` TEMPLATE ${template}` : ''}`);
  if (!template) {
    await new Promise((resolve, reject) => {
      execFile(process.execPath, ['src/scripts/run-all-migrations.js'], { cwd: BACKEND, env: process.env, maxBuffer: 1 << 26 },
        (error, out, err) => (error ? reject(new Error(`migrations failed: ${String(err || out).slice(-600)}`)) : resolve()));
    });
  }
  process.chdir(BACKEND);
  const log = console.log;
  console.log = () => {};
  const db = require(path.join(BACKEND, 'src/config/database'));
  const { app } = require(path.join(BACKEND, 'server'));
  const bcrypt = require(path.join(BACKEND, 'node_modules/bcryptjs'));
  const fixtures = await require('./forms-fixtures')(db, { bcrypt, bulk: process.env.E2E_FORMS_BULK === '1' });

  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.ico': 'image/x-icon' };
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url.startsWith('/api') || url.startsWith('/uploads')) return app(req, res);
    let file = path.join(site, url);
    if (!file.startsWith(site) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(site, 'index.html');
    res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
    return fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(Number(process.env.E2E_FORMS_PORT || 0), '127.0.0.1', resolve); });
  process.on('message', async (message) => {
    if (message.sql) {
      try { process.send({ id: message.id, rows: (await db.query(message.sql, message.params)).rows }); }
      catch (error) { process.send({ id: message.id, error: error.message }); }
    }
    if (message.stop) { server.close(); await db.pool.end().catch(() => {}); await drop(); process.exit(0); }
  });
  process.on('disconnect', async () => { await db.pool.end().catch(() => {}); await drop(); process.exit(0); });
  console.log = (process.env.E2E_FORMS_LOG ? log : () => {});
  process.send({ ready: true, database: DB, baseURL: `http://127.0.0.1:${server.address().port}`, fixtures });
}
main().catch(async (error) => { process.send?.({ failed: error.message }); await drop(); process.exit(1); });
