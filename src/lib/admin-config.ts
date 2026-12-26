export type AdminCredentialConfig = {
  email: string;
  passwordHash: string;
};

const BCRYPT_HASH_PATTERN = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

export function getAdminCredentialConfig(): AdminCredentialConfig | null {
  const email = process.env.CREDENCE_ADMIN_EMAIL?.trim().toLowerCase();
  const passwordHash = process.env.CREDENCE_ADMIN_PASSWORD_HASH?.trim();

  if (
    !email ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !passwordHash ||
    !BCRYPT_HASH_PATTERN.test(passwordHash)
  ) {
    return null;
  }

  return { email, passwordHash };
}

export function getConfiguredAdminEmail(): string | null {
  const email = process.env.CREDENCE_ADMIN_EMAIL?.trim().toLowerCase();
  return email || null;
}
