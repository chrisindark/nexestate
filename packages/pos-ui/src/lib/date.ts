/** Returns today's YYYY-MM-DD calendar date in the workspace timezone. */
export function getTodayBusinessDate(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);
}
