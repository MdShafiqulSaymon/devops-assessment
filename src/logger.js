/** Writes each log entry as one line of JSON to stdout. */

import { LOG_LEVELS } from "./config.js";

export function createLogger(minLevel) {
  return (level, message, fields = {}) => {
    if (LOG_LEVELS.indexOf(level) < LOG_LEVELS.indexOf(minLevel)) return;
    const entry = { timestamp: new Date().toISOString(), level, message, ...fields };
    process.stdout.write(`${JSON.stringify(entry)}\n`);
  };
}
