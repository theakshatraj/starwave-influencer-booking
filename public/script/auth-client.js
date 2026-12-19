if (!window.starwaveUser) window.location.replace("/");

if (window.starwaveUser?.demo) {
    const style = document.createElement("style");
    style.textContent = "[data-demo-write] { display: none !important; }";
    document.head.append(style);
    document.addEventListener("DOMContentLoaded", () => {
        const banner = document.createElement("p");
        banner.className = "alert alert-info text-center mb-0";
        banner.textContent = "Read-only demo. Changes and email are disabled.";
        document.body.prepend(banner);
    });
}

document.addEventListener("click", async (event) => {
    const link = event.target.closest("[data-sign-out]");
    if (!link) return;
    event.preventDefault();

    try {
        const response = await fetch("/auth/logout", { method: "POST" });
        if (!response.ok) throw new Error("Sign out failed");
        window.location.replace("/");
    } catch {
        alert("Unable to sign out. Try again.");
    }
});
