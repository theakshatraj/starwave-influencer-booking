const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const { runInNewContext } = require("node:vm");

test("profile image helpers accept stored URLs and fall back safely", () => {
  const script = readFileSync(join(__dirname, "../public/script/profile-image.js"), "utf8");
  const browser = {};
  runInNewContext(script, browser);
  for (const value of [null, undefined, "", "  ", 42, "javascript:alert(1)", "../styles/foo.png"]) {
    assert.equal(browser.profileImageUrl(value), "/uploads/default-profile.jpg");
  }
  assert.equal(browser.profileImageUrl("uploads/Profile Photo.png"), "/uploads/Profile%20Photo.png");
  assert.equal(browser.profileImageUrl("/uploads/Creator.webp"), "/uploads/Creator.webp");
  assert.equal(browser.profileImageUrl("https://images.example/avatar.png"), "https://images.example/avatar.png");
  const img = { onerror: () => {}, src: "/uploads/broken.jpg" };
  browser.useDefaultProfileImage(img);
  assert.equal(img.onerror, null);
  assert.equal(img.src, "/uploads/default-profile.jpg");
});
