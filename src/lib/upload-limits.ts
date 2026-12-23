/**
 * Vercel refuses a request body over 4.5 MB before the app sees it, so the app's
 * own limit has to stay below that, with room for the form around the file.
 */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const TOO_LARGE = "That file is too large. Files must be 4 MB or smaller.";

/** Photos larger than this are made smaller in the browser before they are sent. */
export const SHRINK_ABOVE_BYTES = 1024 * 1024;
