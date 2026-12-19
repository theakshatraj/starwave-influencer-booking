require("dotenv").config();
const { createPool, databaseError } = require("./connection");

const primaryKeys = {
  users: "email",
  iprofile: "emailid",
  cprofile: "emailid",
  events: "recordid",
  savedinfluencers: "cemail,iemail",
};
const columnLengths = {
  "iprofile.picpath": 2048,
  "events.emailid": 100,
  "events.events": 150,
  "events.city": 100,
  "events.venue": 255,
  "users.pwd": 255,
};
const requiredColumns = {
  users: "email pwd utype status",
  iprofile: "emailid name gender dob address city contact field insta youtube otherinfo picpath",
  cprofile: "emailid name city state org mobile",
  events: "recordid emailid events doe tos city venue",
  savedinfluencers: "cemail iemail saved_at",
};

async function check() {
  const pool = createPool().promise();
  try {
    const [columns] = await pool.execute(
      `SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName, DATA_TYPE AS dataType,
              CHARACTER_MAXIMUM_LENGTH AS maxLength, EXTRA AS extra,
              CHARACTER_SET_NAME AS characterSet, COLLATION_NAME AS collation
       FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME IN ('users', 'iprofile', 'cprofile', 'events', 'savedinfluencers', 'auth_sessions', 'auth_password_resets')`
    );
    const [keys] = await pool.execute(
      `SELECT TABLE_NAME AS tableName, INDEX_NAME AS indexName, COLUMN_NAME AS columnName
       FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE()
       ORDER BY SEQ_IN_INDEX`
    );
    const [foreignKeys] = await pool.execute(
      `SELECT k.REFERENCED_TABLE_NAME AS referencedTable, k.REFERENCED_COLUMN_NAME AS referencedColumn,
              r.DELETE_RULE AS deleteRule
       FROM information_schema.KEY_COLUMN_USAGE k
       JOIN information_schema.REFERENTIAL_CONSTRAINTS r ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA
         AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME AND r.TABLE_NAME = k.TABLE_NAME
       WHERE k.TABLE_SCHEMA = DATABASE() AND k.TABLE_NAME = 'savedinfluencers' AND k.COLUMN_NAME = 'iemail'`
    );
    const problems = [];
    const byColumn = new Map(columns.map((column) => [`${column.tableName}.${column.columnName}`, column]));
    for (const [table, names] of Object.entries(requiredColumns)) {
      for (const name of names.split(" ")) {
        const column = byColumn.get(`${table}.${name}`);
        if (!column) problems.push(`Missing column ${table}.${name}.`);
        else if (column.characterSet && (column.characterSet !== "utf8mb4" || column.collation !== "utf8mb4_unicode_ci")) {
          problems.push(`${table}.${name} uses ${column.characterSet}/${column.collation}; expected utf8mb4/utf8mb4_unicode_ci.`);
        }
      }
    }
    for (const [name, length] of Object.entries(columnLengths)) {
      const column = byColumn.get(name);
      if (column?.dataType !== "varchar" || Number(column.maxLength) < length) problems.push(`${name} needs VARCHAR(${length}) or wider.`);
    }
    for (const [table, expected] of Object.entries(primaryKeys)) {
      const actual = keys.filter((key) => key.tableName === table && key.indexName === "PRIMARY").map((key) => key.columnName);
      if (actual.join(",") !== expected) problems.push(`${table} needs primary key (${expected}).`);
    }
    if (!byColumn.get("events.recordid")?.extra.includes("auto_increment")) problems.push("events.recordid needs AUTO_INCREMENT.");
    if (!foreignKeys.some((key) => key.referencedTable === "iprofile" && key.referencedColumn === "emailid" && key.deleteRule === "CASCADE")) {
      problems.push("The cascading savedinfluencers.iemail → iprofile.emailid foreign key is missing.");
    }
    for (const column of ["cemail", "iemail"]) {
      const index = `idx_savedinfluencers_${column}`;
      const actual = keys.filter((key) => key.tableName === "savedinfluencers" && key.indexName === index).map((key) => key.columnName);
      if (actual.join(",") !== column) problems.push(`Missing savedinfluencers index ${index} on (${column}).`);
    }
    if (byColumn.has("iprofile.emailid")) {
      const [[counts]] = await pool.execute(
        `SELECT COUNT(*) AS profiles, COUNT(CASE WHEN emailid LIKE '%@starwave.example' THEN 1 END) AS demoProfiles FROM iprofile`
      );
      console.log(`Influencer profiles: ${counts.profiles}. StarWave seed profiles: ${counts.demoProfiles}.`);
    }
    const authTables = ["auth_sessions.id", "auth_password_resets.token"].filter((column) => byColumn.has(column)).length;
    console.log(`Verified TLS connection. Authentication tables present: ${authTables}/2.`);
    if (problems.length) {
      problems.forEach((problem) => console.error(problem));
      process.exitCode = 1;
    } else {
      console.log("Required application columns, column sizes, collations, primary keys, saved indexes and foreign key match the schema.");
    }
  } finally {
    await pool.end();
  }
}

check().catch((error) => {
  console.error(databaseError(error));
  process.exitCode = 1;
});
