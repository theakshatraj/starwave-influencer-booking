const bcrypt = require("bcryptjs");
const { createHash, randomBytes, timingSafeEqual } = require("node:crypto");
const { DatabaseConfigError } = require("./database/connection");
const { clientEmail, creatorEmails } = require("./demo");

const cookieName = "starwave_session";
const sessionLifetime = 8 * 60 * 60 * 1000;
const resetMessage = "If an eligible account exists, a reset link will be sent.";
const bcryptHash = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;
const digest = (value) => createHash("sha256").update(value).digest("hex");
const sameSecret = (left, right) => timingSafeEqual(Buffer.from(digest(left)), Buffer.from(digest(right)));

function normalizeEmail(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function validPassword(value) {
  return typeof value === "string" && value.length >= 12 && Buffer.byteLength(value) <= 72;
}

function hashPassword(password) {
  return bcrypt.hash(password, 12);
}

function isDemoEmail(email) {
  return normalizeEmail(email).endsWith("@starwave.example");
}

function userRole(value) {
  if (typeof value !== "string") return null;
  const role = value.toLowerCase();
  if (role === "client") return "Client";
  return role === "influencer" ? role : null;
}

function wrap(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

// Single-instance throttle. The edge rate limit should cover multiple replicas.
function rateLimit(limit, windowMs) {
  const attempts = new Map();
  const sweep = setInterval(() => {
    for (const [key, entry] of attempts) {
      if (entry.expires <= Date.now()) attempts.delete(key);
    }
  }, windowMs);
  sweep.unref();
  return (req, res, next) => {
    const key = req.ip;
    let entry = attempts.get(key);
    if (!entry || entry.expires <= Date.now()) {
      if (!entry && attempts.size >= 10000) return res.status(429).json({ message: "Try again later." });
      entry = { count: 0, expires: Date.now() + windowMs };
      attempts.set(key, entry);
    }
    if (++entry.count > limit) {
      return res.set("Retry-After", String(Math.ceil((entry.expires - Date.now()) / 1000)))
        .status(429).json({ message: "Too many attempts. Try again later." });
    }
    next();
  };
}

function configureAuth(app, db, sendMail) {
  const adminEmail = normalizeEmail(process.env.ADMIN_EMAIL);
  const adminPassword = process.env.ADMIN_PASSWORD;
  const adminCredential = randomBytes(32).toString("hex");
  const publicUrl = process.env.APP_ORIGIN || process.env.RENDER_EXTERNAL_URL;
  const origin = publicUrl ? new URL(publicUrl).origin : null;
  const production = process.env.NODE_ENV === "production";
  const cookieOptions = { httpOnly: true, sameSite: "lax", secure: production || origin?.startsWith("https://"), path: "/" };
  const authLimit = rateLimit(20, 15 * 60 * 1000);
  const resetLimit = rateLimit(5, 15 * 60 * 1000);
  const dummyHash = bcrypt.hashSync(randomBytes(32).toString("hex"), 12);

  async function ensureAuthTable(probe, create) {
    try {
      await db.query(probe);
    } catch (error) {
      if (error.code !== "ER_NO_SUCH_TABLE") throw error;
      await db.query(create);
      await db.query(probe);
    }
  }

  async function initialize() {
    const [columns] = await db.query("SHOW COLUMNS FROM users LIKE 'pwd'");
    const passwordColumn = columns[0]?.Type;
    const maxLength = /^(?:var)?char\((\d+)\)/i.exec(passwordColumn);
    if (!passwordColumn || (maxLength && Number(maxLength[1]) < 60)) {
      throw new DatabaseConfigError("The users.pwd column must hold at least 60 characters. See the authentication setup in README.md.");
    }
    await ensureAuthTable("SELECT id, email, role, credential, expires_at FROM auth_sessions LIMIT 0", `CREATE TABLE IF NOT EXISTS auth_sessions (
      id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      email VARCHAR(255) NOT NULL,
      role VARCHAR(16) NOT NULL,
      credential CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      expires_at DATETIME NOT NULL,
      INDEX (expires_at), INDEX (email)
    ) ENGINE=InnoDB`);
    await ensureAuthTable("SELECT token, email, credential, expires_at FROM auth_password_resets LIMIT 0", `CREATE TABLE IF NOT EXISTS auth_password_resets (
      token CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      email VARCHAR(255) NOT NULL UNIQUE,
      credential CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      expires_at DATETIME NOT NULL
    ) ENGINE=InnoDB`);
  }

  app.use((req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    const expectedOrigin = origin || `${req.protocol}://${req.get("host")}`;
    if (req.get("sec-fetch-site") === "cross-site" || (req.get("origin") && req.get("origin") !== expectedOrigin)) {
      return res.status(403).json({ message: "This request must come from StarWave." });
    }
    next();
  });

  const cookieToken = (req) => /(?:^|;\s*)starwave_session=([a-f0-9]{64})(?=;|$)/.exec(req.headers.cookie || "")?.[1];

  async function findUser(email) {
    const [[user]] = await db.execute("SELECT email, pwd, utype, status FROM users WHERE email = ?", [email]);
    return user;
  }

  async function currentSession(req) {
    const token = cookieToken(req);
    if (!token) return null;
    const [[session]] = await db.execute(
      "SELECT email, role, credential FROM auth_sessions WHERE id = ? AND expires_at > UTC_TIMESTAMP()",
      [digest(token)]
    );
    if (!session) return null;
    if (session.role === "Admin") {
      return adminPassword && session.email === adminEmail && session.credential === adminCredential ? session : null;
    }
    const user = await findUser(session.email);
    return user?.status === 1 && typeof user.pwd === "string" && userRole(user.utype) === session.role && session.credential === digest(user.pwd)
      ? session : null;
  }

  async function issueSession(req, res, email, role, password) {
    const previous = cookieToken(req);
    if (previous) await db.execute("DELETE FROM auth_sessions WHERE id = ?", [digest(previous)]);
    await db.execute("DELETE FROM auth_sessions WHERE expires_at <= UTC_TIMESTAMP() LIMIT 100");
    const token = randomBytes(32).toString("hex");
    if (role === "Admin") {
      await db.execute(
        `INSERT INTO auth_sessions (id, email, role, credential, expires_at)
         VALUES (?, ?, 'Admin', ?, UTC_TIMESTAMP() + INTERVAL 8 HOUR)`,
        [digest(token), email, adminCredential]
      );
    } else {
      const lifetimeMinutes = isDemoEmail(email) ? 30 : sessionLifetime / 60000;
      const [inserted] = await db.execute(
        `INSERT INTO auth_sessions (id, email, role, credential, expires_at)
         SELECT ?, email, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? MINUTE) FROM users
         WHERE email = ? AND status = 1 AND BINARY pwd = ?`,
        [digest(token), role, digest(password), lifetimeMinutes, email, password]
      );
      if (!inserted.affectedRows) return res.status(401).json({ message: "Sign in again to continue." });
    }
    res.cookie(cookieName, token, { ...cookieOptions, maxAge: role !== "Admin" && isDemoEmail(email) ? 30 * 60000 : sessionLifetime });
    return res.json({ success: true, email, role });
  }

  function requireRole(roles, { page = false, owner } = {}) {
    return wrap(async (req, res, next) => {
      res.set("Cache-Control", "no-store");
      const session = await currentSession(req);
      if (!session || (roles.length && !roles.includes(session.role))) {
        if (page) return res.redirect("/");
        return res.status(session ? 403 : 401).json({ message: session ? "Access denied." : "Sign in to continue." });
      }
      if (owner && normalizeEmail(owner(req)) !== normalizeEmail(session.email)) {
        return res.status(403).json({ message: "Access denied." });
      }
      const demo = session.role !== "Admin" && isDemoEmail(session.email);
      if (demo && !["GET", "HEAD"].includes(req.method)) {
        return res.status(403).json({ message: "This demo is read-only." });
      }
      req.user = { email: session.email, role: session.role, demo };
      next();
    });
  }

  const publicDemo = process.env.ENABLE_PUBLIC_DEMO === "true";
  app.get("/auth/demo", (req, res) => res.json({ enabled: publicDemo }));
  app.post("/auth/demo", authLimit, wrap(async (req, res) => {
    if (!publicDemo) return res.sendStatus(404);
    const { role } = req.body;
    if (role !== "Client" && role !== "influencer") return res.status(400).json({ message: "Choose a demo role." });
    const user = await findUser(role === "Client" ? clientEmail : creatorEmails[0]);
    if (user?.status !== 1 || userRole(user.utype) !== role || !bcryptHash.test(user.pwd)) {
      return res.status(503).json({ message: "The demo is currently unavailable." });
    }
    return issueSession(req, res, user.email, role, user.pwd);
  }));

  app.post("/signup-process", authLimit, wrap(async (req, res) => {
    const email = normalizeEmail(req.body.txtEmail);
    const { pwd, combo: role } = req.body;
    if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email) || email.length > 100 || email === adminEmail || isDemoEmail(email) || !userRole(role)) {
      return res.status(400).json({ message: "Enter a valid email and choose an account type." });
    }
    if (!validPassword(pwd)) return res.status(400).json({ message: "Use at least 12 characters and at most 72 bytes for your password." });
    const hash = await hashPassword(pwd);
    try {
      await db.execute("INSERT INTO users (email, pwd, utype, status) VALUES (?, ?, ?, 1)", [email, hash, userRole(role)]);
    } catch (error) {
      if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ message: "An account already exists for that email." });
      throw error;
    }
    return issueSession(req, res, email, userRole(role), hash);
  }));

  app.post("/login-process", authLimit, wrap(async (req, res) => {
    const email = normalizeEmail(req.body.txtEmaill);
    const password = req.body.txtPwd;
    const invalid = () => res.status(401).json({ message: "Email or password is incorrect." });
    if (!email || email.length > 254 || typeof password !== "string" || !password) return invalid();
    if (email === adminEmail) {
      if (!adminPassword || !sameSecret(password, adminPassword)) return invalid();
      return issueSession(req, res, email, "Admin", adminPassword);
    }
    const found = await findUser(email);
    const user = typeof found?.pwd === "string" ? found : null;
    const role = userRole(user?.utype);
    const legacy = user && !bcryptHash.test(user.pwd);
    if (legacy && isDemoEmail(email)) return invalid();
    if (Buffer.byteLength(password) > 72) return invalid();
    const matched = await bcrypt.compare(password, user && !legacy ? user.pwd : dummyHash);
    if (!role || user.status !== 1 || !(legacy ? sameSecret(password, user.pwd) : matched)) return invalid();

    let hash = user.pwd;
    if (legacy) {
      hash = await hashPassword(password);
      const [updated] = await db.execute("UPDATE users SET pwd = ? WHERE email = ? AND BINARY pwd = ? AND status = 1", [hash, user.email, user.pwd]);
      if (!updated.affectedRows) return invalid();
    }
    return issueSession(req, res, user.email, role, hash);
  }));

  app.get("/auth/identity.js", requireRole([]), (req, res) => {
    res.set({ "Cross-Origin-Resource-Policy": "same-origin", "X-Content-Type-Options": "nosniff" });
    res.type("application/javascript").send(`window.starwaveUser = ${JSON.stringify(req.user)};`);
  });

  app.post("/auth/logout", wrap(async (req, res) => {
    const token = cookieToken(req);
    if (token) await db.execute("DELETE FROM auth_sessions WHERE id = ?", [digest(token)]);
    res.clearCookie(cookieName, cookieOptions).sendStatus(204);
  }));

  app.post("/updatePwd", requireRole(["Client", "influencer"]), authLimit, wrap(async (req, res) => {
    const { oldPwd, newPwd, conPwd } = req.body;
    if (newPwd !== conPwd || !validPassword(newPwd)) {
      return res.status(400).send("Passwords must match and have at least 12 characters and at most 72 bytes.");
    }
    const user = await findUser(req.user.email);
    if (!user || typeof oldPwd !== "string" || Buffer.byteLength(oldPwd) > 72 || !await bcrypt.compare(oldPwd, user.pwd)) {
      return res.status(400).send("Current password is incorrect.");
    }
    const hash = await hashPassword(newPwd);
    const [updated] = await db.execute("UPDATE users SET pwd = ? WHERE email = ? AND BINARY pwd = ? AND status = 1", [hash, user.email, user.pwd]);
    if (!updated.affectedRows) return res.status(409).send("Password changed. Sign in and try again.");
    res.clearCookie(cookieName, cookieOptions).send("Password updated successfully.");
  }));

  async function sendResetLink(email, baseUrl) {
    if (!email || email.length > 254 || !baseUrl || email === adminEmail || isDemoEmail(email)) return;
    const user = await findUser(email);
    if (typeof user?.pwd !== "string" || user.status !== 1 || !userRole(user.utype)) return;
    const token = randomBytes(32).toString("hex");
    const hashedToken = digest(token);
    await db.execute(
      `INSERT INTO auth_password_resets (token, email, credential, expires_at)
       VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL 30 MINUTE)
       ON DUPLICATE KEY UPDATE token = ?, credential = ?, expires_at = UTC_TIMESTAMP() + INTERVAL 30 MINUTE`,
      [hashedToken, user.email, digest(user.pwd), hashedToken, digest(user.pwd)]
    );
    const resetUrl = new URL("/reset.html", baseUrl);
    resetUrl.hash = new URLSearchParams({ token }).toString();
    await sendMail({ to: user.email, subject: "Reset your StarWave password", text: `Reset your password: ${resetUrl}` });
  }

  app.post("/auth/forgot-password", resetLimit, (req, res) => {
    const localUrl = `http://localhost:${process.env.PORT || 3000}`;
    const baseUrl = origin || (!production ? localUrl : null);
    sendResetLink(normalizeEmail(req.body.email), baseUrl).catch((error) => {
      console.error("Password reset delivery failed:", error.code || error.name);
    });
    res.status(202).json({ status: "success", message: resetMessage });
  });

  app.post("/auth/reset-password", authLimit, wrap(async (req, res) => {
    const { token, newPwd } = req.body;
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) || !validPassword(newPwd)) {
      return res.status(400).json({ message: "Use a valid reset link and a password of at least 12 characters and at most 72 bytes." });
    }
    const hashedToken = digest(token);
    const hash = await hashPassword(newPwd);
    const connection = await db.getConnection();
    let updated;
    try {
      await connection.beginTransaction();
      const [[reset]] = await connection.execute(
        "SELECT email, credential FROM auth_password_resets WHERE token = ? AND expires_at > UTC_TIMESTAMP() FOR UPDATE", [hashedToken]
      );
      if (reset) {
        [updated] = await connection.execute(
          "UPDATE users SET pwd = ? WHERE email = ? AND status = 1 AND SHA2(pwd, 256) = ?",
          [hash, reset.email, reset.credential]
        );
        await connection.execute("DELETE FROM auth_password_resets WHERE token = ?", [hashedToken]);
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    if (!updated?.affectedRows) return res.status(400).json({ message: "This reset link is invalid or expired." });
    res.clearCookie(cookieName, cookieOptions).json({ status: "success", message: "Password reset successful." });
  }));

  return { initialize, requireRole, rateLimit };
}

module.exports = configureAuth;
module.exports.hashPassword = hashPassword;
module.exports.validPassword = validPassword;
module.exports.isDemoEmail = isDemoEmail;
