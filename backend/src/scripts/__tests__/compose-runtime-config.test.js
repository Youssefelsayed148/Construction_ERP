'use strict';

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { validateRuntimeConfig } = require('../../middleware/security');

const compose = yaml.safeLoad(fs.readFileSync(path.resolve(__dirname, '../../../../docker-compose.yml'), 'utf8'));
const runtimeNames = [...new Set([...validateRuntimeConfig.toString().matchAll(/env\.([A-Z][A-Z0-9_]*)/g)]
  .map((match) => match[1]))];

describe.each(['migrate', 'backend'])('Compose %s runtime environment', (service) => {
  test.each(['staging', 'production'])('passes every required %s runtime variable with required interpolation', (appEnv) => {
    const valid = Object.fromEntries(runtimeNames.map((name) => [name, 'x'.repeat(64)]));
    Object.assign(valid, { NODE_ENV: 'production', APP_ENV: appEnv });
    expect(() => validateRuntimeConfig(valid)).not.toThrow();

    const required = runtimeNames.filter((name) => {
      const omitted = { ...valid };
      delete omitted[name];
      try { validateRuntimeConfig(omitted); return false; } catch (_) { return true; }
    });
    expect(required).toEqual(expect.arrayContaining(['JWT_SECRET', 'DB_PASSWORD', 'WEBHOOK_ENCRYPTION_KEY']));
    for (const name of required) {
      const environment = compose.services[service].environment;
      expect(environment).toHaveProperty(name);
      expect(environment[name]).toMatch(new RegExp(`^\\$\\{${name}:\\?[^}]+\\}$`));
    }
  });

  test('passes the previous webhook encryption key as optional', () => {
    expect(compose.services[service].environment.WEBHOOK_ENCRYPTION_KEY_PREVIOUS)
      .toBe('${WEBHOOK_ENCRYPTION_KEY_PREVIOUS:-}');
  });
});

describe.each(['migrate', 'backend'])('Compose %s e-mail and proxy settings', (service) => {
  const environment = compose.services[service].environment;
  const source = fs.readFileSync(path.resolve(__dirname, '../../services/notificationService.js'), 'utf8');
  const smtpNames = [...new Set([...source.matchAll(/process\.env\.(SMTP_[A-Z_]+)/g)].map((match) => match[1]))];

  test('passes every SMTP variable the code reads, empty unless configured', () => {
    expect(smtpNames).toEqual(expect.arrayContaining(['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM_ADDRESS']));
    for (const name of smtpNames) expect(environment[name]).toBe(`\${${name}:-}`);
  });

  test('keeps e-mail off and one trusted proxy by default', () => {
    expect(environment.NOTIFICATION_EMAIL_PROVIDER).toBe('${NOTIFICATION_EMAIL_PROVIDER:-off}');
    expect(environment.NOTIFICATION_LIVE_SEND_ENABLED).toBe('${NOTIFICATION_LIVE_SEND_ENABLED:-false}');
    expect(environment.TRUST_PROXY).toBe('${TRUST_PROXY:-1}');
  });
});

// Why the Traefik installation needs TRUST_PROXY=2: Traefik records the browser address, nginx appends Traefik's.
describe('TRUST_PROXY hop count', () => {
  const express = require('express');
  const { parseTrustProxy } = require('../../middleware/security');
  const clientIp = (value) => {
    const app = express();
    app.set('trust proxy', parseTrustProxy(value));
    const request = Object.create(app.request, {
      headers: { value: { 'x-forwarded-for': '203.0.113.7, 172.20.0.2' } },
      socket: { value: { remoteAddress: '172.20.0.3' } },
      connection: { value: { remoteAddress: '172.20.0.3' } },
    });
    request.app = app;
    return request.ip;
  };

  test('1 sees only the outer proxy, 2 sees the browser', () => {
    expect(clientIp('1')).toBe('172.20.0.2');
    expect(clientIp('2')).toBe('203.0.113.7');
  });
});
