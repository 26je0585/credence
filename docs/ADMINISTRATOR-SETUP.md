# Credence single-administrator setup

Credence has exactly one administrator identity. It is configured by the deployment owner through server-only environment variables. There is no administrator registration endpoint and no administrator role field in public forms.

## 1. Choose the one administrator identity

Use the email address that belongs to the Credence project owner. Set these values in the local `.env.local` file and in the Vercel Production environment:

- `CREDENCE_ADMIN_EMAIL` — the one administrator email address.
- `CREDENCE_ADMIN_PASSWORD_HASH` — a bcrypt hash generated locally.

Never use a `NEXT_PUBLIC_` prefix for either variable. Never commit these values or put them in the source ZIP. If this email already belongs to an organizer account, that existing organizer login remains available; the administrator uses the separate `/admin/login` page and its separately configured password.

## 2. Generate the bcrypt hash on Windows

From the project directory in PowerShell, run:

```powershell
$secure = Read-Host "Choose your administrator password" -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
    $env:CREDENCE_ADMIN_SETUP_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
    node .\scripts\hash-admin-password.mjs
}
finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
    Remove-Item Env:CREDENCE_ADMIN_SETUP_PASSWORD -ErrorAction SilentlyContinue
}
```

Copy the generated bcrypt hash directly into `CREDENCE_ADMIN_PASSWORD_HASH` in your private environment settings. Do not share the password or hash in chat, screenshots, commits, or public issue reports. The password must be at least 8 characters and no more than 72 UTF-8 bytes.

## 3. Apply the database migration

Review `drizzle/0016_organizer_approval_and_single_admin.sql`. It adds the organizer approval status and the one-row administrator session store. Existing organizers are backfilled as `approved`, so the migration does not lock existing event owners out. New registrations default to `pending`.

Apply the migration to your intended database using the direct/unpooled connection only after reviewing it. The package installer does not run database migrations. Verify the new enum, columns, and `admin_sessions` table before deploying the application code.

## 4. Sign in and review requests

- Open `/admin/login` and sign in using the configured email and password.
- The dashboard at `/admin` lists pending organizer requests and counts approved/rejected requests.
- It checks for updates every 30 seconds. When a new request arrives while the dashboard is open, an in-page notice appears.
- Use **Approve** or **Reject**. Pending and rejected organizers cannot sign in or call organizer-only APIs.
- No email or external notification is sent for approval requests.

The administrator session expires after eight hours. Only one active admin session row exists; a new admin sign-in replaces the previous session. Changing the configured email or password hash invalidates existing admin sessions.

## 5. Keep participant and staff workflows separate

Public event registration remains public and does not require organizer approval. Staff continue to use the existing invitation and staff sign-in flows. Approval applies only to organizer accounts.

## 6. Deployment order

1. Configure the two administrator environment variables on the intended deployment.
2. Review and apply migration 0016 to the intended database.
3. Deploy the matching application source.
4. Verify `/admin/login`, a test organizer request, the in-page notice, approve/reject, and pending/rejected login denial.
5. Verify public participant registration and staff invitation acceptance still work.

Do not test destructive flows against production. Use a separate test database for integration testing first.
