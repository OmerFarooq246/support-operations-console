import { hashReviewerPassword } from "../lib/server/reviewer-credentials";

async function main() {
  if (process.stdin.isTTY) throw new Error("Pass the password through standard input.");
  let password = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    password += chunk;
    if (password.length > 258) throw new Error("Choose a password with at most 256 characters.");
  }
  console.log(await hashReviewerPassword(password.replace(/\r?\n$/, "")));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Could not hash the password.");
  process.exitCode = 1;
});
