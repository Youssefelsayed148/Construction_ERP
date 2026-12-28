'use strict';
const path = require('path');
const { fork } = require('child_process');

// Starts forms-server.js and offers its database for checks.
module.exports = function startForms(extra = {}) {
  return new Promise((resolve, reject) => {
    const child = fork(path.join(__dirname, 'forms-server.js'), { env: { ...process.env, TZ: 'Africa/Cairo', ...extra }, silent: !process.env.E2E_FORMS_LOG });
    let next = 0;
    const waiting = new Map();
    child.stdout?.resume();
    let errors = '';
    child.stderr?.on('data', (chunk) => { errors = (errors + chunk).slice(-3000); });
    child.on('exit', (code) => { if (code) reject(new Error(`forms server stopped (${code}) ${errors}`)); });
    child.on('message', (message) => {
      if (message.failed) return reject(new Error(message.failed));
      if (message.ready) {
        return resolve({
          ...message,
          sql: (sql, params) => new Promise((ok, no) => { next += 1; waiting.set(next, { ok, no }); child.send({ id: next, sql, params }); }),
          stop: () => new Promise((ok) => { child.once('exit', ok); child.send({ stop: true }); }),
        });
      }
      const call = waiting.get(message.id);
      waiting.delete(message.id);
      return message.error ? call?.no(new Error(message.error)) : call?.ok(message.rows);
    });
  });
};
