import { Link } from "@tanstack/react-router";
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
import { intlLocale } from "@/i18n/format";
import { formErrors } from "@/lib/errors";
import { LoadState, PageTitle } from "./app-layout";

export const formatDate = (iso: string) => new Date(iso).toLocaleDateString(intlLocale());

/** Platform admin: all clients and a new client. */
export function TenantsPage() {
  const tenants = useTenants();
  const create = useCreateTenant();
  return (
    <>
      <PageTitle>Clients</PageTitle>
      <Card>
        <CardHeader>
          <CardTitle>New client</CardTitle>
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
          <p className="text-sm text-muted-foreground">No clients yet.</p>
        ) : (
          <Table aria-label="Clients">
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tenants.data.map((t) => (
                <TableRow key={t.id}>
                  <TableCell>
                    <Link
                      to="/tenants/$tenantId"
                      params={{ tenantId: t.id }}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {t.name}
                    </Link>
                  </TableCell>
                  <TableCell>{t.status}</TableCell>
                  <TableCell>{formatDate(t.created_at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ))}
    </>
  );
}
