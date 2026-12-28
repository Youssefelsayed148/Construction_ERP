'use strict';

// Explicit local/test-only compatibility path for existing fixtures that do
// not set WEBHOOK_ENCRYPTION_KEY. Staging and production startup reject it.
if (process.env.NODE_ENV === 'test') {
  process.env.WEBHOOK_ENCRYPTION_KEY_ALLOW_JWT_FALLBACK = 'true';
}

// The real-PostgreSQL suites share one database and one address, so together they pass the public API's per-minute
// limit and whichever suite runs then gets 429s. The limiter's own tests set the limit they need.
if (process.env.TEST_PG === '1') process.env.V1_RATE_LIMIT_PER_MIN ||= '100000';
