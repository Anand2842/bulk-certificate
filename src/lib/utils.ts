import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** The message to show a person when a request fails. */
export function errorMessage(error: unknown, fallback: string) {
  const message = error && typeof error === "object" && "message" in error && typeof error.message === "string" ? error.message : "";
  // Chrome, Firefox and Safari each word a dropped connection differently.
  if (/failed to fetch|networkerror|load failed/i.test(message)) return "Could not connect. Check your internet and try again.";
  return message || fallback;
}
