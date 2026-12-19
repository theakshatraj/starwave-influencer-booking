const { randomBytes } = require("node:crypto");
const bcrypt = require("bcryptjs");
const { hashPassword, validPassword } = require("../auth");
const { createPool, databaseError, DatabaseConfigError } = require("./connection");
const { clientEmail, creatorEmails } = require("../demo");

const creators = [
  [creatorEmails[0], "Lina Vale", "Pune", "Vlogger, Content Creator", "Photographs train journeys and creates short guides to independent cafes and local markets.", "Female", "1996-04-12", "Juniper Demo Studio", "2025550101"],
  [creatorEmails[1], "Dev Mercer", "Bengaluru", "Technology, Education", "Makes practical tutorials about accessibility, personal technology and small web projects.", "Male", "1995-08-20", "Cedar Demo Studio", "2025550102"],
  [creatorEmails[2], "Amara Finch", "Mumbai", "Content Creator, Vlogger", "Styles secondhand clothing and documents the makers behind small independent labels.", "Female", "1997-02-15", "Maple Demo Studio", "2025550103"],
];

async function seed(db, clientPassword, influencerPassword) {
  if (!validPassword(clientPassword) || !validPassword(influencerPassword) || clientPassword === influencerPassword) {
    throw new DatabaseConfigError("Set distinct DEMO_CLIENT_PASSWORD and DEMO_INFLUENCER_PASSWORD values using the normal password length rules.");
  }

  const accounts = [
    [clientEmail, "Client", clientPassword],
    ...creators.map(([email], index) => [email, "influencer", index === 0 ? influencerPassword : null]),
  ];
  const hashes = await Promise.all(accounts.map(([, , password]) => hashPassword(password || randomBytes(32).toString("hex"))));
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    for (const [index, [email, role, password]] of accounts.entries()) {
      const [[existing]] = await connection.execute("SELECT pwd, utype, status FROM users WHERE email = ? FOR UPDATE", [email]);
      if (existing) {
        if (existing.status !== 1 || existing.utype !== role || (password && !await bcrypt.compare(password, existing.pwd || ""))) {
          throw new DatabaseConfigError("An existing demo account is inactive or has a different role or password. Existing accounts were preserved.");
        }
      } else {
        await connection.execute("INSERT INTO users (email, pwd, utype, status) VALUES (?, ?, ?, 1)", [email, hashes[index], role]);
      }
    }
    await connection.execute(
      `INSERT INTO cprofile (emailid, name, city, state, org, mobile) VALUES (?, 'Milo Hart', 'Pune', 'Maharashtra', 'Juniper Demo Studio', '2025550100')
       ON DUPLICATE KEY UPDATE emailid = emailid`, [clientEmail]
    );
    for (const [email, name, city, fields, bio, gender, dob, address, contact] of creators) {
      await connection.execute(
        `INSERT INTO iprofile (emailid, name, city, field, otherinfo, gender, dob, address, contact, picpath)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'default-profile.jpg')
         ON DUPLICATE KEY UPDATE emailid = emailid`, [email, name, city, fields, bio, gender, dob, address, contact]
      );
    }
    for (const [title, days, city, venue] of [
      ["Demo creator photography workshop", 30, "Pune", "Juniper Studio"],
      ["Demo neighborhood photo walk", -30, "Pune", "Market Square"],
    ]) {
      const owner = creators[0][0];
      await connection.execute(
        `INSERT INTO events (emailid, events, doe, tos, city, venue)
         SELECT ?, ?, DATE_ADD(CURRENT_DATE(), INTERVAL ? DAY), '15:00:00', ?, ?
         WHERE NOT EXISTS (SELECT 1 FROM events WHERE emailid = ? AND events = ?)`,
        [owner, title, days, city, venue, owner, title]
      );
      if (days > 0) {
        await connection.execute(
          `UPDATE events SET doe = DATE_ADD(CURRENT_DATE(), INTERVAL ? DAY)
           WHERE emailid = ? AND events = ? AND doe <= CURRENT_DATE()`, [days, owner, title]
        );
      }
    }
    await connection.execute(
      `INSERT INTO savedinfluencers (cemail, iemail) VALUES (?, ?), (?, ?) ON DUPLICATE KEY UPDATE cemail = cemail`,
      [clientEmail, creatorEmails[0], clientEmail, creatorEmails[1]]
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function main() {
  require("dotenv").config();
  const pool = createPool().promise();
  try {
    await seed(pool, process.env.DEMO_CLIENT_PASSWORD, process.env.DEMO_INFLUENCER_PASSWORD);
    console.log("Demo records are ready. Existing records were preserved.");
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(databaseError(error));
    process.exitCode = 1;
  });
}

module.exports = seed;
