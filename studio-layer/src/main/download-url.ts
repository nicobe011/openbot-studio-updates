const configuredFeedUrl = process.env.OPENBOT_UPDATE_FEED_URL?.trim();

export const DOWNLOAD_URL = configuredFeedUrl || "https://updates.openbot-studio.invalid/";
export const RELEASES_URL = configuredFeedUrl || "https://updates.openbot-studio.invalid/";
export const GUIDE_URL = configuredFeedUrl || "https://updates.openbot-studio.invalid/";
