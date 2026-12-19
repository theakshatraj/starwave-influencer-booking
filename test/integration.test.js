const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { readFileSync, mkdtempSync, rmSync, rmdirSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const test = require("node:test");
const { setTimeout: delay } = require("node:timers/promises");
const { createPool } = require("../database/connection");
const seed = require("../database/seed");

const enabled = process.env.STARWAVE_TEST_INTEGRATION === "1";

test("StarWave HTTP workflows on disposable TLS-enabled MySQL", { skip: !enabled }, async (t) => {
  assert.equal(process.env.DB_HOST, "localhost");
  assert.match(process.env.DB_NAME || "", /^starwave_test_[a-z0-9_]+$/);
  assert.ok(process.env.DB_SSL_CA_PATH);
  const db = createPool().promise();
  let server;
  const temporary = mkdtempSync(join(tmpdir(), "starwave-mail-"));
  const mailFile = join(temporary, "captured-mail.json");
  const testPassword = "Integration=test password";
  const newPassword = "Integration=new password";
  const port = process.env.STARWAVE_TEST_PORT || "33989";
  const base = `http://localhost:${port}`;

  async function request(status, route, { cookie, method, body } = {}) {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    if (body && !(body instanceof FormData)) headers["Content-Type"] = "application/json";
    const response = await fetch(base + route, {
      method: method || (body ? "POST" : "GET"), headers, redirect: "manual",
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
    assert.equal(response.status, status, route);
    return response;
  }

  function session(response) {
    const header = response.headers.get("set-cookie");
    assert.match(header, /HttpOnly; SameSite=Lax/);
    return header.split(";")[0];
  }

  const login = (email, password = testPassword) => request(200, "/login-process", { body: { txtEmaill: email, txtPwd: password } });
  const signup = (email, combo) => request(200, "/signup-process", { body: { txtEmail: email, combo, pwd: testPassword } });
  const clientEmail = "client@integration.example";
  const creatorEmail = "creator@integration.example";
  let client;
  let creator;
  let admin;
  let eventId;

  try {
    const [[existing]] = await db.query("SELECT COUNT(*) AS tables FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()");
    assert.equal(existing.tables, 0, "Use an empty disposable test database");
    const statements = readFileSync(join(__dirname, "../database/schema.sql"), "utf8").split(";").map((sql) => sql.trim()).filter(Boolean);
    const authStatements = readFileSync(join(__dirname, "../database/auth-schema.sql"), "utf8").split(";").map((sql) => sql.trim()).filter(Boolean);
    assert.deepEqual(authStatements, statements.slice(5));
    await t.test("a pre-existing unicode parent accepts the corrected foreign key", async () => {
      const parent = statements.find((statement) => statement.includes("CREATE TABLE IF NOT EXISTS iprofile"));
      await db.query(parent.replace(/COLLATE \w+$/, "COLLATE utf8mb4_unicode_ci"));
      const child = statements.find((statement) => statement.includes("CREATE TABLE IF NOT EXISTS savedinfluencers"));
      await assert.rejects(db.query(child.replace("utf8mb4_unicode_ci", "utf8mb4_0900_ai_ci")), { errno: 3780 });
      await db.query(child);
      const [columns] = await db.query(`SELECT COLLATION_NAME AS collation FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND ((TABLE_NAME = 'iprofile' AND COLUMN_NAME = 'emailid')
          OR (TABLE_NAME = 'savedinfluencers' AND COLUMN_NAME = 'iemail'))`);
      assert.deepEqual(columns.map(({ collation }) => collation), ["utf8mb4_unicode_ci", "utf8mb4_unicode_ci"]);
    });
    for (const statement of statements.slice(0, 5)) await db.query(statement);

    // Keep the real HTTP and database paths while stubbing external services.
    server = spawn(process.execPath, ["-e", `
      const fs = require("node:fs");
      require("nodemailer").createTransport = () => ({ sendMail: async (mail) => fs.writeFileSync(process.env.TEST_MAIL_FILE, JSON.stringify(mail)) });
      require("cloudinary").v2.uploader.upload = async () => ({ secure_url: "https://images.integration.example/" + "p".repeat(230) });
      require("./server");
    `], {
      cwd: join(__dirname, ".."),
      stdio: "ignore",
      env: { ...process.env, PORT: port, APP_ORIGIN: base, NODE_ENV: "development", ENABLE_PUBLIC_DEMO: "true", ADMIN_EMAIL: "admin@integration.example", ADMIN_PASSWORD: testPassword, EMAIL_USER: "sender@integration.example", EMAIL_PASS: "unused-test-value", GMAIL_CLIENT_ID: "", GMAIL_CLIENT_SECRET: "", GMAIL_REFRESH_TOKEN: "", TEST_MAIL_FILE: mailFile },
    });
    await t.test("health, landing page and auth schema initialization", async () => {
      for (let retry = 0; retry < 60; retry++) {
        try { await request(200, "/healthz"); break; }
        catch (error) { if (retry === 59 || server.exitCode !== null) throw error; await delay(100); }
      }
      for (const statement of authStatements) await db.query(statement);
      await request(200, "/");
      await request(200, "/uploads/default-profile.jpg");
      await request(302, "/client-Dash.html");
      const [[tables]] = await db.query("SELECT COUNT(*) AS total FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('auth_sessions', 'auth_password_resets')");
      assert.equal(tables.total, 2);
    });

    await t.test("registration, login and role restrictions", async () => {
      await signup(clientEmail, "Client");
      await signup(creatorEmail, "influencer");
      client = session(await login(clientEmail));
      creator = session(await login(creatorEmail));
      admin = session(await login("admin@integration.example"));
      await request(200, "/client-Dash.html", { cookie: client });
      await request(200, "/Infl-Dash.html", { cookie: creator });
      await request(200, "/admin-dash.html", { cookie: admin });
      await request(403, "/fetch-all", { cookie: client });
      const [[user]] = await db.execute("SELECT pwd FROM users WHERE email = ?", [clientEmail]);
      assert.match(user.pwd, /^\$2[aby]\$/);
    });

    await t.test("client and influencer profile creation and updates", async () => {
      await request(200, "/client-profile-submit", { cookie: client, body: { name: "Test Client", city: "Pune", state: "Maharashtra", org: "Example", contact: "1234567890" } });
      await request(200, "/client-profile-update", { cookie: client, body: { name: "Updated Client" } });
      const profile = new FormData();
      for (const [name, value] of Object.entries({ name: "Test Creator", dob: "1990-01-01", address: "Example address", city: "Pune", field: "Photography", contact: "1234567890" })) profile.set(name, value);
      const image = readFileSync(join(__dirname, "../public/uploads/default-profile.png"));
      profile.set("picUpload", new Blob([image], { type: "image/png" }), "profile.png");
      const created = await (await request(200, "/profile-submit", { cookie: creator, body: profile })).json();
      assert.ok(created.picpath.length > 200);
      await request(200, "/profile-update", { cookie: creator, body: { name: "Updated Creator" } });
      const updated = await (await request(200, "/profile/" + creatorEmail, { cookie: creator })).json();
      assert.equal(updated.data.name, "Updated Creator");
    });

    await t.test("influencer search, saves and real client metrics", async () => {
      const rows = await (await request(200, "/search-influencers?category=Photography&location=Pune", { cookie: client })).json();
      assert.ok(rows.some((row) => row.emailid === creatorEmail));
      await request(201, "/api/save-influencer", { cookie: client, body: { iemail: creatorEmail } });
      const saved = await (await request(200, "/api/get-saved-influencers", { cookie: client })).json();
      assert.equal(saved.length, 1);
      const metrics = await (await request(200, "/api/client/dashboard-metrics", { cookie: client })).json();
      assert.equal(Number(metrics.savedInfluencerCount), 1);
      assert.equal(metrics.clientName, "Updated Client");
      await request(200, "/api/remove-saved-influencer", { cookie: client, method: "DELETE", body: { iemail: creatorEmail } });
      assert.deepEqual(await (await request(200, "/api/get-saved-influencers", { cookie: client })).json(), []);
    });

    await t.test("event creation, list, update, deletion and role enforcement", async () => {
      await request(200, "/event-submit", { cookie: creator, body: { eventTitle: "A photography workshop with a longer title", eventDate: "2099-04-12", eventTime: "15:00", city: "Pune", venue: "A venue with a longer address" } });
      const events = await (await request(200, "/fetch-events?type=upcoming", { cookie: creator })).json();
      assert.equal(events.length, 1);
      eventId = events[0].recordid;
      await request(403, "/delete-event?recordid=" + eventId, { cookie: client, method: "DELETE" });
      await request(200, "/update-event", { cookie: creator, method: "PUT", body: { recordid: eventId, venue: "Updated venue" } });
      await request(200, "/delete-event?recordid=" + eventId, { cookie: creator, method: "DELETE" });
    });

    await t.test("admin blocking and resuming invalidate the previous session", async () => {
      const users = await (await request(200, "/fetch-all", { cookie: admin })).json();
      assert.equal(users.some((row) => "pwd" in row), false);
      await request(200, "/block-process", { cookie: admin, body: { email: creatorEmail } });
      await request(401, "/auth/identity.js", { cookie: creator });
      await request(200, "/resume-process", { cookie: admin, body: { email: creatorEmail } });
      await request(401, "/auth/identity.js", { cookie: creator });
      await login(creatorEmail);
    });

    await t.test("single-use password reset and logout", async () => {
      await request(202, "/auth/forgot-password", { body: { email: clientEmail } });
      let message;
      for (let retry = 0; retry < 35; retry++) {
        try { message = JSON.parse(readFileSync(mailFile, "utf8")); break; }
        catch (error) { if (retry === 34) throw error; await delay(100); }
      }
      const link = new URL(message.text.split(" ").at(-1));
      const token = new URLSearchParams(link.hash.slice(1)).get("token");
      await request(200, "/auth/reset-password", { body: { token, newPwd: newPassword } });
      await request(400, "/auth/reset-password", { body: { token, newPwd: newPassword } });
      await request(401, "/auth/identity.js", { cookie: client });
      client = session(await login(clientEmail, newPassword));
      await request(204, "/auth/logout", { cookie: client, method: "POST" });
      await request(401, "/auth/identity.js", { cookie: client });
    });

    await t.test("demo seeding is repeatable and preserves unrelated profiles", async () => {
      for (let run = 0; run < 2; run++) await seed(db, testPassword, newPassword);
      const [[counts]] = await db.query("SELECT (SELECT COUNT(*) FROM users WHERE email LIKE '%@starwave.example') AS users, (SELECT COUNT(*) FROM events WHERE emailid LIKE '%@starwave.example') AS events, (SELECT COUNT(*) FROM savedinfluencers WHERE cemail LIKE '%@starwave.example') AS saves");
      assert.deepEqual(counts, { users: 4, events: 2, saves: 2 });
      const demo = session(await login("client@starwave.example"));
      await request(403, "/api/remove-saved-influencer", { method: "DELETE", cookie: demo, body: { iemail: "lina@starwave.example" } });
      const [[unrelated]] = await db.execute("SELECT name FROM iprofile WHERE emailid = ?", [creatorEmail]);
      assert.equal(unrelated.name, "Updated Creator");
      await login("lina@starwave.example", newPassword);
    });

    await t.test("public demo is read-only, has scoped views, and sends no email", async () => {
      assert.deepEqual(await (await request(200, "/auth/demo")).json(), { enabled: true });
      await request(400, "/auth/demo", { body: { role: "Admin" } });
      const demoClient = session(await request(200, "/auth/demo", { body: { role: "Client" } }));
      const demoCreator = session(await request(200, "/auth/demo", { body: { role: "influencer" } }));
      await request(200, "/client-Dash.html", { cookie: demoClient });
      await request(200, "/Infl-Dash.html", { cookie: demoCreator });
      const clientProfile = await (await request(200, "/client-profile", { cookie: demoClient })).json();
      assert.equal(clientProfile.name, "Milo Hart");
      const creatorProfile = await (await request(200, "/profile/lina@starwave.example", { cookie: demoCreator })).json();
      assert.ok(creatorProfile.data.otherinfo);
      await request(403, "/fetch-all", { cookie: demoClient });
      await request(403, "/updatePwd", { cookie: demoCreator, body: {} });
      await request(403, "/profile-update", { cookie: demoCreator, body: {} });
      await request(403, "/client-profile-update", { cookie: demoClient, body: {} });
      await request(403, "/event-submit", { cookie: demoCreator, body: {} });
      await request(403, "/delete-event?recordid=1", { cookie: demoCreator, method: "DELETE" });
      await request(403, "/api/save-influencer", { cookie: demoClient, body: {} });
      await request(403, "/api/send-contact-email", { cookie: demoClient, body: { to: creatorEmail } });
      const before = readFileSync(mailFile, "utf8");
      await request(202, "/auth/forgot-password", { body: { email: "lina@starwave.example" } });
      const ordinaryClient = session(await login(clientEmail, newPassword));
      await request(200, "/api/send-contact-email", { cookie: ordinaryClient, body: { to: "lina@starwave.example", subject: "Hello", text: "Fictional collaboration" } });
      assert.equal(readFileSync(mailFile, "utf8"), before);
      const rows = await (await request(200, "/search-influencers?category=Technology&location=Bengaluru&name=Mercer", { cookie: demoClient })).json();
      assert.deepEqual(rows.map((row) => row.emailid), ["dev@starwave.example"]);
      const all = await (await request(200, "/search-influencers", { cookie: demoClient })).json();
      assert.equal(all.length, 3);
      const cities = await (await request(200, "/update-cities?field=Technology", { cookie: demoClient })).json();
      assert.deepEqual(cities, [{ city: "Bengaluru" }]);
      // Even an existing association outside the fixture catalog is private.
      await db.execute("INSERT INTO savedinfluencers (cemail, iemail) VALUES (?, ?)", ["client@starwave.example", creatorEmail]);
      const saved = await (await request(200, "/api/get-saved-influencers", { cookie: demoClient })).json();
      assert.equal(saved.length, 2);
      const metrics = await (await request(200, "/api/client/dashboard-metrics", { cookie: demoClient })).json();
      assert.equal(Number(metrics.savedInfluencerCount), 2);
      for (const type of ["upcoming", "past"]) {
        const events = await (await request(200, "/fetch-events?type=" + type, { cookie: demoCreator })).json();
        assert.equal(events.length, 1);
      }
      await request(204, "/auth/logout", { cookie: demoClient, method: "POST" });
      await request(200, "/search-influencers", { cookie: ordinaryClient });
    });
  } finally {
    if (server && server.exitCode === null) {
      const exited = new Promise((resolve) => server.once("exit", resolve));
      server.kill();
      await exited;
    }
    await db.end();
    rmSync(mailFile, { force: true });
    rmdirSync(temporary);
  }
});
