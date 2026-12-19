const nodemailer = require("nodemailer");

function createMailer(env = process.env, fetchRequest = fetch) {
  const oauth = [env.GMAIL_CLIENT_ID, env.GMAIL_CLIENT_SECRET, env.GMAIL_REFRESH_TOKEN];
  const useApi = oauth.some(Boolean);
  const configured = Boolean(env.EMAIL_USER && (useApi ? oauth.every(Boolean) : env.EMAIL_PASS));
  const transport = nodemailer.createTransport(useApi
    ? { streamTransport: true, buffer: true, newline: "windows" }
    : { service: "gmail", auth: { user: env.EMAIL_USER, pass: env.EMAIL_PASS } });

  async function send(options) {
    if (!configured) throw new Error("Email delivery is unavailable.");
    const message = { ...options, from: env.EMAIL_USER, disableFileAccess: true, disableUrlAccess: true };
    if (!useApi) return transport.sendMail(message);

    const tokenResponse = await fetchRequest("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        client_id: oauth[0], client_secret: oauth[1], refresh_token: oauth[2], grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!tokenResponse.ok) throw new Error("Gmail authorization failed.");
    const { access_token: accessToken } = await tokenResponse.json();
    if (!accessToken) throw new Error("Gmail authorization failed.");

    const composed = await transport.sendMail(message);
    const response = await fetchRequest("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ raw: composed.message.toString("base64url") }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error("Gmail message delivery failed.");
  }

  return { configured, send };
}

module.exports = createMailer;
