const defaultProfileImage = "/uploads/default-profile.jpg";

function profileImageUrl(value) {
    if (typeof value !== "string") return defaultProfileImage;
    const path = value.trim();
    if (/^https?:\/\//i.test(path)) return path;
    const filename = path.replace(/^\/?uploads\//i, "");
    if (/^[\w .-]+\.(?:png|jpe?g|webp|gif)$/i.test(filename)) {
        return `/uploads/${encodeURIComponent(filename)}`;
    }
    return defaultProfileImage;
}

function useDefaultProfileImage(img) {
    img.onerror = null;
    img.src = defaultProfileImage;
}
