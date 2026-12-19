const fs = require("node:fs");
const { isIP } = require("node:net");
const mysql = require("mysql2");

class DatabaseConfigError extends Error {}

function poolOptions(env = process.env) {
  const missing = ["DB_HOST", "DB_USER", "DB_PASSWORD"].filter((name) => !env[name]?.trim());
  if (missing.length) throw new DatabaseConfigError(`Set ${missing.join(", ")} in the environment.`);

  const port = env.DB_PORT ?? "4000";
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new DatabaseConfigError("DB_PORT must be an integer from 1 to 65535.");
  }

  const host = env.DB_HOST.trim();
  if (isIP(host) || !/^[a-z0-9][a-z0-9.-]*$/i.test(host)) {
    throw new DatabaseConfigError("DB_HOST must be the certificate hostname, without a scheme, IP address or port.");
  }

  const ssl = { minVersion: "TLSv1.2", rejectUnauthorized: true, verifyIdentity: true };
  if (env.DB_SSL_CA_PATH) {
    try {
      ssl.ca = fs.readFileSync(env.DB_SSL_CA_PATH, "utf8");
      if (!ssl.ca.includes("-----BEGIN CERTIFICATE-----")) throw new Error("Invalid PEM");
    } catch {
      throw new DatabaseConfigError("DB_SSL_CA_PATH must point to a readable PEM CA certificate.");
    }
  }

  return {
    host,
    port: Number(port),
    user: env.DB_USER.trim(),
    password: env.DB_PASSWORD,
    database: env.DB_NAME?.trim() || "project",
    ssl,
    connectTimeout: 10000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
    waitForConnections: true,
    connectionLimit: 5,
    maxIdle: 5,
    idleTimeout: 60000,
    queueLimit: 25,
    compress: false,
  };
}

function databaseError(error) {
  if (error instanceof DatabaseConfigError) return error.message;
  switch (error.code) {
    case "ER_ACCESS_DENIED_ERROR": return "Database sign-in denied. Check DB_USER, DB_PASSWORD and TiDB access rules.";
    case "ER_BAD_DB_ERROR": return "Database missing. Check DB_NAME and create the database before starting StarWave.";
    case "ER_NO_SUCH_TABLE": return "Required table missing. Apply database/schema.sql to the intended database.";
    case "ER_BAD_FIELD_ERROR": return "Database schema is missing a required column. Compare the current tables with database/schema.sql.";
    case "ER_DBACCESS_DENIED_ERROR":
    case "ER_TABLEACCESS_DENIED_ERROR": return "Database permissions are insufficient. Check schema and application grants.";
    case "ENOTFOUND":
    case "EAI_AGAIN":
    case "ETIMEDOUT":
    case "ECONNREFUSED":
    case "ECONNRESET": return "Cannot reach the database. Check DB_HOST, DB_PORT and TiDB network access.";
    default:
      if (/^(?:ERR_TLS|HANDSHAKE_SSL|CERT_|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO|HANDSHAKE_NO_SSL_SUPPORT)/.test(error.code || "")) {
        return "Database TLS verification failed. Check the endpoint hostname and trusted CA.";
      }
      return "Database operation failed. Check database health, schema and permissions.";
  }
}

function createPool(env) {
  return mysql.createPool(poolOptions(env));
}

module.exports = { createPool, databaseError, DatabaseConfigError, poolOptions };
