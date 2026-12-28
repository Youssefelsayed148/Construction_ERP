'use strict';

// Creates the FIRST owner account of an installation. One-time: it refuses as soon as an active owner exists.
//   npm run admin:create
// Asks for name, e-mail and password; ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD skip the matching question.
// There is no default password and the password is never printed, logged or accepted as a command-line argument.
require('dotenv').config();
const readline = require('readline');
const { Writable } = require('stream');
const Joi = require('joi');

const MIN_PASSWORD = 12;   // the same minimum POST /api/auth/register enforces
const OWNER_KEYS = ['owner', 'owner_ceo'];
const schema = Joi.object({
  name: Joi.string().trim().min(1).max(255).required(),
  email: Joi.string().trim().email().max(255).required(),   // the same e-mail rule the login route applies
  password: Joi.string().min(MIN_PASSWORD).required(),
});

class Refused extends Error {}

async function createFirstOwner(input, { transaction = require('../config/database').transaction } = {}) {
  const { error, value } = schema.validate(input);
  // Joi messages can quote the rejected value, so only the field name is reported.
  if (error) {
    throw new Refused(error.details[0].context.key === 'password'
      ? `The password must have at least ${MIN_PASSWORD} characters`
      : `Invalid ${error.details[0].context.key}`);
  }
  const { hashPassword } = require('../services/passwords');
  const { recordAuditEvent } = require('../services/policy');
  const { logActivity } = require('../utils/activity');
  const hashed = await hashPassword(value.password);

  return transaction(async (client) => {
    const q = (text, params) => client.query(text, params);
    await q("SELECT pg_advisory_xact_lock(hashtext('create-first-owner'))");
    const owner = await q(
      `SELECT 1 FROM users u
        WHERE u.is_active = true AND (u.role = ANY($1) OR EXISTS (
          SELECT 1 FROM user_project_roles x JOIN roles r ON r.id = x.role_id
           WHERE x.user_id = u.id AND x.project_id IS NULL AND r.key = ANY($1)
             AND (x.expires_at IS NULL OR x.expires_at > NOW())))
        LIMIT 1`, [OWNER_KEYS]);
    if (owner.rows.length) throw new Refused('An active owner already exists. Create further users from the application.');
    if ((await q('SELECT 1 FROM users WHERE LOWER(email) = LOWER($1)', [value.email])).rows.length) {
      throw new Refused('A user with this e-mail already exists. Use a different e-mail; existing accounts are never changed.');
    }
    const user = (await q(
      `INSERT INTO users (name, email, password, role, department, module_permissions, is_active)
       VALUES ($1, $2, $3, 'owner', 'Management', $4, true) RETURNING id, name, email, role`,
      [value.name, value.email, hashed, ['all']])).rows[0];
    // Without a role assignment the account would have no access at all.
    const seat = await q(
      `INSERT INTO user_project_roles (user_id, project_id, role_id)
       SELECT $1, NULL, id FROM roles WHERE key = 'owner' RETURNING id`, [user.id]);
    if (!seat.rows.length) throw new Refused('The owner role is missing. Run the migrations first (npm run migrate).');
    await recordAuditEvent({
      entity: 'user', entityId: user.id, action: 'first_owner_created',
      after: { email: user.email, role: user.role, source: 'cli' },
    }, { query: q });
    await logActivity({
      userId: user.id, userName: user.name, userRole: user.role, action: 'create', module: 'users',
      description: 'First owner account created from the command line', entityId: user.id, entityType: 'user',
    }, { query: q });
    return user;
  });
}

function ask(question, { hidden = false } = {}) {
  if (!process.stdin.isTTY) {
    throw new Refused('No interactive terminal: set ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD');
  }
  let muted = false;
  const output = new Writable({ write(chunk, encoding, done) { if (!muted) process.stdout.write(chunk, encoding); done(); } });
  const rl = readline.createInterface({ input: process.stdin, output, terminal: true });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer);
    });
    muted = hidden;
  });
}

async function readInput(env = process.env) {
  const name = env.ADMIN_NAME || await ask('Owner name: ');
  const email = env.ADMIN_EMAIL || await ask('Owner e-mail: ');
  if (env.ADMIN_PASSWORD) return { name, email, password: env.ADMIN_PASSWORD };
  const password = await ask(`Password (at least ${MIN_PASSWORD} characters, not shown): `, { hidden: true });
  if (password !== await ask('Repeat the password: ', { hidden: true })) throw new Refused('The two passwords do not match');
  return { name, email, password };
}

if (require.main === module) {
  const { pool } = require('../config/database');
  readInput()
    .then((input) => createFirstOwner(input))
    .then((user) => console.log(`Owner account created: ${user.email} (user id ${user.id}). Sign in and add the other users from the application.`))
    .catch((error) => {
      console.error(error instanceof Refused ? error.message : `Owner account was not created: ${error.message}`);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}

module.exports = { createFirstOwner, Refused };
