import { hash } from "bcryptjs";

const password = process.env.CREDENCE_ADMIN_SETUP_PASSWORD;

if (!password) {
  console.error("Set CREDENCE_ADMIN_SETUP_PASSWORD temporarily before running this script.");
  process.exit(1);
}

if (Buffer.byteLength(password, "utf8") > 72) {
  console.error("Bcrypt passwords must not exceed 72 UTF-8 bytes.");
  process.exit(1);
}

console.log(await hash(password, 12));
