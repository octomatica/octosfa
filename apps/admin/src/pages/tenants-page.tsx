import { Link } from "@tanstack/react-router";
import { EmptyState } from "@/components/empty-state";
import { ClientsIcon } from "@/components/icons";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CreateTenantForm } from "@/features/create-tenant-form";
import { useCreateTenant, useTenants } from "@/features/queries";
import { useT } from "@/i18n";
import { intlLocale } from "@/i18n/format";
import { formErrors } from "@/lib/errors";
import { LoadState, PageTitle } from "./app-layout";

export const formatDate = (iso: string) => new Date(iso).toLocaleDateString(intlLocale());

/** Platform admin: all clients and a new client. */
export function TenantsPage() {
  const t = useT();
  const tenants = useTenants();
  const create = useCreateTenant();
  return (
    <>
      <PageTitle>{t.tenants.title}</PageTitle>
      <Card>
        <CardHeader>
          <CardTitle>{t.tenants.newClient}</CardTitle>
        </CardHeader>
        <CardContent>
          <CreateTenantForm
            onCreate={(name) =>
              create.mutateAsync(name).then(
                () => undefined,
                (err: unknown) => formErrors(err),
              )
            }
          />
        </CardContent>
      </Card>
      <LoadState isPending={tenants.isPending} error={tenants.error} />
      {tenants.data &&
        (tenants.data.length === 0 ? (
          <EmptyState icon={ClientsIcon}>{t.tenants.none}</EmptyState>
        ) : (
          <Table aria-label={t.tenants.title}>
            <TableHeader>
              <TableRow>
                <TableHead>{t.tenants.name}</TableHead>
                <TableHead>{t.tenants.status}</TableHead>
                <TableHead>{t.tenants.created}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tenants.data.map((tenant) => (
                <TableRow key={tenant.id}>
                  <TableCell>
                    <Link
                      to="/tenants/$tenantId"
                      params={{ tenantId: tenant.id }}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {tenant.name}
                    </Link>
                  </TableCell>
                  <TableCell>{t.tenantStatus[tenant.status]}</TableCell>
                  <TableCell>{formatDate(tenant.created_at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ))}
    </>
  );
}
