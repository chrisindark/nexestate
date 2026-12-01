/** Returns today's YYYY-MM-DD calendar date in Asia/Kolkata (IST). */
export function getTodayIst(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);
}
