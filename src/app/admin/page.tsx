import { redirect } from "next/navigation";

import { getCurrentAdmin } from "@/lib/admin-auth";
import AdminDashboard from "./admin-dashboard";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const administrator = await getCurrentAdmin();
  if (!administrator) redirect("/admin/login");

  return <AdminDashboard administratorEmail={administrator.email} />;
}
