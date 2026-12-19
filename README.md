# StarWave

StarWave connects creators and clients. Creators manage profiles and events. Clients discover creators, save favorites, and send collaboration requests.

StarWave serves its HTML, CSS, and JavaScript through Express. MySQL2 runs callback-based app queries and promise-based auth transactions on the same TiDB Cloud pool. Cloudinary stores uploaded profile images. Gmail handles contact and password reset email. The browser uses an HTTP-only session cookie and the server checks roles and record ownership.

[Previous Render deployment](https://starwave-48dr.onrender.com) · [Demo video](https://www.youtube.com/watch?v=raAGs1JHG-0&t=279s)

## Local setup

1. Use Node.js 24 and run `npm ci` to install dependencies from the lockfile.
2. Copy `.env.example` to `.env`. In the TiDB Cloud console, open your Starter instance and use its **Connect** dialog to find the hostname, port, and full username. Keep the password in your local environment or Render's environment settings.
3. Create or choose the target database. On a fresh database, apply [database/schema.sql](database/schema.sql) before starting the app. On an existing database, run the read-only check first and review any differences. The schema contains table definitions only. Its `CREATE TABLE IF NOT EXISTS` statements leave existing tables and rows intact.
4. Run `npm run db:check` to verify TLS, expected column lengths, primary keys, the saved-influencer indexes and foreign key, and profile counts. Run `npm start` and open [StarWave locally](http://localhost:3000/).

### Environment variables

| Name | Value |
| --- | --- |
| `DB_HOST` | TiDB hostname from the Connect dialog |
| `DB_PORT` | `4000` unless the Connect dialog shows another port |
| `DB_USER` | Full TiDB username from the Connect dialog |
| `DB_PASSWORD` | Database user password |
| `DB_NAME` | `project` or the selected database name |
| `DB_SSL_CA_PATH` | Optional absolute path to the ISRG Root X1 PEM when the runtime needs an explicit trust root |
| `APP_ORIGIN` | Public HTTPS origin or local origin, used for password reset links and same-origin checks. Render supplies `RENDER_EXTERNAL_URL` for its default domain |
| `PORT` | Local default `3000`. Render supplies this automatically |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Environment-backed administrator account |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Profile image storage |
| `EMAIL_USER`, `EMAIL_PASS` | Gmail sender address and app password for SMTP |
| `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN` | Set all three with `EMAIL_USER` to use the Gmail HTTPS API instead of SMTP |
| `DEMO_CLIENT_PASSWORD`, `DEMO_INFLUENCER_PASSWORD` | Optional distinct demo passwords, used only by the explicit seed command |
| `ENABLE_PUBLIC_DEMO` | Optional. Set to `true` after seeding to show the read-only demo in the sign-in dialog |

The database pool verifies the CA chain and hostname, requires TLS 1.2 or newer, and opens up to five connections.

### Authentication and schema

The application checks the password column and creates `auth_sessions` and `auth_password_resets` at startup if needed. If the five application tables already exist, select the target database in your SQL client and apply only [database/auth-schema.sql](database/auth-schema.sql) to pre-create the auth tables. The runtime user needs SELECT, INSERT, UPDATE, and DELETE on the application tables. The app does not open its HTTP listener until initialization succeeds.

New and changed passwords use bcrypt. A compatible legacy password is upgraded at successful sign-in. Existing plaintext data imported from a private backup stays in that state until the password is upgraded or reset. Require resets for accounts whose passwords were exposed. The app accepts new passwords of 12 or more characters up to 72 UTF-8 bytes. Administrator sessions end at server restart. Rate limits apply per app instance.

### Optional demo records

The demo client is `client@starwave.example` and the demo creator is `lina@starwave.example`. The seed adds three fictional creator profiles, a client profile, two saved creators, and example past and upcoming events. A rerun preserves existing profiles, passwords and favorites, and moves the named upcoming demo workshop forward if its date has passed. Keep the same passwords for repeat runs. Seeding is separate from server startup.

From the project root, use PowerShell after confirming the intended target database:

```powershell
npm.cmd run db:check
if ($LASTEXITCODE -ne 0) { throw 'Database verification failed' }
try {
    $env:DEMO_CLIENT_PASSWORD = [System.Net.NetworkCredential]::new('', (Read-Host 'Demo client password' -AsSecureString)).Password
    $env:DEMO_INFLUENCER_PASSWORD = [System.Net.NetworkCredential]::new('', (Read-Host 'Demo influencer password' -AsSecureString)).Password
    npm.cmd run db:seed
    if ($LASTEXITCODE -ne 0) { throw 'Demo seeding failed' }
} finally {
    Remove-Item Env:DEMO_CLIENT_PASSWORD, Env:DEMO_INFLUENCER_PASSWORD -ErrorAction SilentlyContinue
}
```

Set `ENABLE_PUBLIC_DEMO=true` after seeding to enable the sign-in dialog's **Try Demo** buttons. The server creates a 30-minute session for the chosen demo role without sending its password to the browser. Demo sessions can read their own profile and events and the seeded creator catalog and favorites. The server blocks profile, event, favorite and password changes and contact email. Password reset and contact delivery also skip addresses in the reserved namespace. Demo sessions created by signing in with a seed password have the same read-only restrictions.

### Tests

Run `npm test` for local configuration and mail transport tests. For HTTP and SQL integration tests, provision an **empty, disposable** TLS-enabled MySQL database on `localhost` named `starwave_test_<suffix>`. Set the test database connection and CA in the shell, set `STARWAVE_TEST_INTEGRATION=1`, then run `npm test`. The test suite exercises real SQL and substitutes local fixtures for Gmail and Cloudinary. It requires a new empty target each run.

## Render deployment

1. In TiDB, verify the five application tables and expected constraints with `npm run db:check`. For the existing `project` database, apply `database/auth-schema.sql` to create just the two auth tables. Use `database/schema.sql` to initialize a fresh database. Keep the private backup out of Git.
2. In the existing Render Node Web Service, set the build command to `npm ci`, the start command to `node server.js`, and the health check path to `/healthz`. In **Environment**, set `NODE_VERSION=24`, `NODE_ENV=production`, the five database variables, admin credentials, Cloudinary settings, and your email configuration. Use the custom HTTPS origin if applicable. Leave `PORT` to Render and remove the old `CLOUD_DB` setting. If an explicit CA is needed, supply it as a Render secret file and set `DB_SSL_CA_PATH` to its mounted absolute path.
3. Render Free blocks Gmail's standard SMTP ports. To use the existing Gmail account over HTTPS, enable the Gmail API, create an OAuth client, authorize the sender for the `https://www.googleapis.com/auth/gmail.send` scope with offline access, and add its client ID, secret, and refresh token to Render. Check the OAuth consent screen's publishing status and token lifetime before relying on it for resets. The SMTP settings still work on environments that permit the SMTP connection.
4. Deploy the reviewed branch after approval. Confirm `/healthz` returns 200 and smoke-test both user roles, discovery, favorites, events, admin blocking, Cloudinary uploads, and password reset with an address you control. If the seed has been run and the public demo is enabled, also verify both **Try Demo** buttons and the read-only restrictions.

[Render Express setup](https://render.com/docs/deploy-node-express-app) · [Render outbound connection limits](https://render.com/docs/outbound-connections) · [Gmail API sending](https://developers.google.com/workspace/gmail/api/guides/sending) · [Google offline OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server#offline)

## Backup and restore

Use TiDB Cloud backups or export a private copy to a location outside the repository. For a restore, use a separate target so you can verify records, table definitions, indexes, and auth compatibility before switching the application over. For the original MySQL dump, use the checked-in schema for DDL and import only reviewed data into the separate target. Retain private SQL files in access-controlled storage. [TiDB backups](https://docs.pingcap.com/tidbcloud/backup-and-restore-serverless/) · [TiDB export](https://docs.pingcap.com/tidbcloud/serverless-export/) · [TiDB MySQL import](https://docs.pingcap.com/tidbcloud/import-with-mysql-cli-serverless/)

| Symptom | Check |
| --- | --- |
| Cannot reach database | Compare host and port with TiDB's Connect dialog and check network access rules |
| Database sign-in denied | Check the full username, password, database grants, and access rules |
| TLS verification failed | Use the exact TiDB hostname and, if needed, the ISRG Root X1 CA file |
| Missing table or incompatible column | Run `npm run db:check`; compare definitions and review additive migrations for the existing database |
| Deployment health check fails | Check Render logs for the sanitized startup error and ensure the service uses Render's port |
| Password reset email never arrives | Check the app origin and Gmail delivery mode. On Render Free, use the HTTPS configuration |

[TiDB Cloud TLS guidance](https://docs.pingcap.com/tidbcloud/secure-connections-to-serverless-clusters/) · [TiDB MySQL2 setup](https://docs.pingcap.com/tidbcloud/dev-guide-sample-application-nodejs-mysql2/)
