export const demoReviewerSubject = "demo-reviewer";

export function demoReviewerCredentials() {
  if (process.env.ENABLE_DEMO_SESSIONS !== "true"
    || process.env.REVIEWER_EMAIL?.trim()
    || process.env.REVIEWER_PASSWORD_HASH?.trim()) return null;

  // Public assessment credentials. This reviewer is restricted to seeded demo customers.
  return { email: "reviewer@email.com", password: "password" };
}
