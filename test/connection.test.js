const assert = require("node:assert/strict");
const test = require("node:test");
const { DatabaseConfigError, poolOptions, databaseError } = require("../database/connection");
const { isDemoEmail } = require("../auth");

const config = { DB_HOST: "tidb.example", DB_USER: "example.user", DB_PASSWORD: " example password " };

test("requires individual database settings, even with a legacy URL present", () => {
  assert.throws(() => poolOptions({ CLOUD_DB: "mysql://old.invalid/project" }), /DB_HOST, DB_USER, DB_PASSWORD/);
});

test("defaults to verified TLS, port 4000 and five pooled connections", () => {
  const options = poolOptions(config);
  assert.deepEqual(options.ssl, { minVersion: "TLSv1.2", rejectUnauthorized: true, verifyIdentity: true });
  assert.equal(options.connectionLimit, 5);
  assert.equal(options.connectTimeout, 10000);
  assert.equal(options.enableKeepAlive, true);
  assert.equal(options.compress, false);
  assert.equal(options.port, 4000);
  assert.equal(options.database, "project");
  assert.equal(options.password, config.DB_PASSWORD);
});

test("rejects invalid ports, URLs and IP addresses", () => {
  for (const port of ["", "0", "65536", "4e3", "4000/tcp"]) {
    assert.throws(() => poolOptions({ ...config, DB_PORT: port }), /DB_PORT/);
  }
  for (const host of ["mysql://db.example", "db.example:4000", "127.0.0.1"]) {
    assert.throws(() => poolOptions({ ...config, DB_HOST: host }), /DB_HOST/);
  }
});

test("loads an explicit CA without relaxing TLS and fails on a missing CA", () => {
  const { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } = require("node:fs");
  const { tmpdir } = require("node:os");
  const { join } = require("node:path");
  const { rootCertificates } = require("node:tls");
  const folder = mkdtempSync(join(tmpdir(), "starwave-ca-"));
  const file = join(folder, "root.pem");
  try {
    writeFileSync(file, rootCertificates[0]);
    const { ssl } = poolOptions({ ...config, DB_SSL_CA_PATH: file });
    assert.equal(ssl.ca, rootCertificates[0]);
    assert.equal(ssl.verifyIdentity, true);
    assert.equal(ssl.rejectUnauthorized, true);
    assert.throws(() => poolOptions({ ...config, DB_SSL_CA_PATH: join(folder, "missing.pem") }), DatabaseConfigError);
  } finally {
    unlinkSync(file);
    rmdirSync(folder);
  }
});

test("reports actionable database errors without exposing raw messages", () => {
  assert.match(databaseError({ code: "ERR_TLS_CERT_ALTNAME_INVALID", message: "sensitive raw message" }), /TLS verification failed/);
  assert.doesNotMatch(databaseError({ code: "ER_ACCESS_DENIED_ERROR", message: "sensitive raw message" }), /sensitive raw message/);
});

test("recognizes only the fictional StarWave demo email namespace", () => {
  assert.equal(isDemoEmail("Lina@STARWAVE.EXAMPLE"), true);
  assert.equal(isDemoEmail("lina@starwave.example.com"), false);
  assert.equal(isDemoEmail(null), false);
});
