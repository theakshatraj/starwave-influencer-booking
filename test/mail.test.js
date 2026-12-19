const assert = require("node:assert/strict");
const test = require("node:test");
const createMailer = require("../mail");

test("Gmail HTTPS delivery refreshes OAuth and sends a MIME message without contacting SMTP", async () => {
  const calls = [];
  const mailer = createMailer({
    EMAIL_USER: "sender@integration.example", GMAIL_CLIENT_ID: "test-id",
    GMAIL_CLIENT_SECRET: "test-secret", GMAIL_REFRESH_TOKEN: "test-refresh",
  }, async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => ({ access_token: "test-token" }) };
  });
  await mailer.send({ to: "recipient@integration.example", subject: "Example", text: "Example message" });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "https://oauth2.googleapis.com/token");
  assert.equal(calls[0].options.body.get("grant_type"), "refresh_token");
  assert.equal(calls[1].url, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
  assert.equal(calls[1].options.headers.Authorization, "Bearer test-token");
  const mime = Buffer.from(JSON.parse(calls[1].options.body).raw, "base64url").toString();
  assert.match(mime, /To: recipient@integration\.example/);
  assert.match(mime, /Example message/);
});

test("partial Gmail API configuration fails closed even when SMTP is configured", async () => {
  const mailer = createMailer({ EMAIL_USER: "sender@integration.example", EMAIL_PASS: "test-smtp", GMAIL_CLIENT_ID: "test-id" });
  assert.equal(mailer.configured, false);
  await assert.rejects(mailer.send({}), /Email delivery is unavailable/);
});
