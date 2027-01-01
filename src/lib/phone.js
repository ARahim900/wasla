const MIN_DIGITS = 7;

export const PHONE_MESSAGE = "Enter a phone number, e.g. +968 9123 4567.";

// Lenient on purpose: spaces, symbols and Arabic digits are fine, and a field
// may hold two numbers. It only catches text such as a name.
export const isPhoneNumber = (value) =>
  (String(value ?? "").match(/\p{Nd}/gu) || []).length >= MIN_DIGITS;
