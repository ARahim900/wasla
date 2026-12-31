import { format } from "date-fns";

/**
 * YYYY-MM-DD in the user's own timezone. toISOString() gives the UTC date,
 * which is still yesterday in Oman between midnight and 4 a.m.
 */
export const localDateString = (date = new Date()) => format(date, "yyyy-MM-dd");
