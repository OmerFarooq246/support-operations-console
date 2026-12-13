import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { demoReviewerCredentials, demoReviewerSubject } from "./demo-reviewer";
import { ApiError } from "./http";

const emailSchema = z.email().max(254).transform((email) => email.toLowerCase());
const hashFormat = /^scrypt-v1:([a-f0-9]{32}):([a-f0-9]{64})$/;
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

export const reviewerLoginInput = z.strictObject({
  email: z.string().trim().pipe(emailSchema),
  password: z.string().min(1).max(256),
});

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 32, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashReviewerPassword(password: string) {
  if (password.length < 12 || password.length > 256) {
    throw new Error("Choose a password between 12 and 256 characters.");
  }
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  return `scrypt-v1:${salt.toString("hex")}:${key.toString("hex")}`;
}

function configuredReviewer() {
  const email = emailSchema.safeParse(process.env.REVIEWER_EMAIL?.trim());
  const credential = process.env.REVIEWER_PASSWORD_HASH?.match(hashFormat);
  return email.success && credential ? { email: email.data, credential } : null;
}

export function reviewerLoginAvailable() {
  return Boolean(demoReviewerCredentials() || configuredReviewer())
    && (process.env.SESSION_SECRET?.length ?? 0) >= 32;
}

export async function authenticateReviewer(input: z.output<typeof reviewerLoginInput>) {
  const demo = demoReviewerCredentials();
  if (demo) {
    if (input.email === demo.email && input.password === demo.password) return demoReviewerSubject;
    throw new ApiError(401, "invalid_credentials");
  }

  const email = emailSchema.safeParse(process.env.REVIEWER_EMAIL?.trim());
  const credential = process.env.REVIEWER_PASSWORD_HASH?.match(hashFormat);
  if (!email.success || !credential) throw new ApiError(503, "reviewer_login_unavailable");

  const [, salt, expectedKey] = credential;
  const key = await deriveKey(input.password, Buffer.from(salt, "hex"));
  if (!timingSafeEqual(key, Buffer.from(expectedKey, "hex")) || input.email !== email.data) {
    throw new ApiError(401, "invalid_credentials");
  }
  return email.data;
}
