/** Structured logging: one JSON object per line on stdout. */

import { LOG_LEVELS } from "./config.js";

/** Returns an object with one method per level, such as logger.info(message, fields). */
export function createLogger(minLevel = "INFO", write = (line) => process.stdout.write(line)) {
  const logger = {};
  LOG_LEVELS.forEach((name, index) => {
    const level = name.toLowerCase();
    const enabled = index >= LOG_LEVELS.indexOf(minLevel);
    logger[level] = (message, fields = {}) => {
      if (enabled) write(formatEntry(level, message, fields));
    };
  });
  return logger;
}

/** JSON escapes line breaks, so a stack trace stays on one line. */
function formatEntry(level, message, { error, ...fields }) {
  const entry = { timestamp: new Date().toISOString(), level, message, ...fields };
  if (error) entry.exception = error.stack ?? String(error);
  return `${JSON.stringify(entry)}\n`;
}
