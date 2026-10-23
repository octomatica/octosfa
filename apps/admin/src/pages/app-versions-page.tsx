import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { AddIcon, EditIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAppReleases, useCreateAppRelease, useUpdateAppRelease } from "@/features/queries";
import { ReleaseForm } from "@/features/release-form";
import { ReleaseNotes } from "@/features/release-notes";
import { t } from "@/i18n";
import { canManageUsers } from "@/lib/access";
import { useApi } from "@/lib/api-context";
import {
  type AppRelease,
  type BelowMinimum,
  createRequest,
  needUpdateText,
  platformsText,
  type ReleaseFormErrors,
  type ReleaseFormValues,
  releaseDateText,
  releaseFormErrors,
  STATUS_LABELS,
  updateRequest,
} from "@/lib/app-versions";
import type { SessionUser } from "@/lib/session";
import { LoadState, PageTitle } from "./app-layout";

const BADGE = "rounded-full border px-2 py-0.5 text-xs font-medium";

/** «3 devices need an update» by project, with the project's users for whoever manages them. */
function BelowMinimumWarning({
  projects,
  minimum,
  user,
}: {
  projects: readonly BelowMinimum[];
  minimum: string;
  user: SessionUser;
}) {
  if (projects.length === 0) return null;
  return (
    <section
      aria-label={t().appVersions.belowMinimum}
      className="grid gap-2 rounded-lg border border-warning bg-warning-surface p-4 text-sm"
    >
      <p className="font-medium">{t().appVersions.olderThan(minimum)}</p>
      <ul className="grid gap-1">
        {projects.map((p) => (
          <li key={p.project_id}>
            {p.project_name}
            {user.is_platform_admin && (
              <span className="text-muted-foreground"> ({p.tenant_name})</span>
            )}
            : {needUpdateText(p.devices)}
            {canManageUsers(user, p.project_id) && (
              <>
                {" · "}
                <Link
                  to="/projects/$projectId/users"
                  params={{ projectId: p.project_id }}
                  className="text-link underline"
                >
                  {t().appVersions.usersAndDevices}
                </Link>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Badges({ release }: { release: AppRelease }) {
  return (
    <span className="flex flex-wrap gap-1">
      {release.latest && (
        <span className={`${BADGE} border-primary text-link`}>{t().appVersions.latest}</span>
      )}
      {release.min_supported && (
        <span className={`${BADGE} border-warning text-warning`}>{t().appVersions.minimum}</span>
      )}
    </span>
  );
}

/**
 * The section «App versions» (task 7.7, ADR-0069 п. 12–15, ADR-0081): every release of the mobile
 * app, newest first, with the badges Latest and Minimum supported, notes and devices in use on each
 * version; a warning when devices in use are older than the minimum. Platform admin adds and edits
 * releases; Project admin and the observer read, with the devices of their projects.
 */
export function AppVersionsPage() {
  const api = useApi();
  const user = api.session.get()?.user;
  const list = useAppReleases();
  const create = useCreateAppRelease();
  const update = useUpdateAppRelease();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | undefined>();
  const canEdit = user?.is_platform_admin === true;
  const data = list.data;
  const columns = canEdit ? 7 : 6;

  const save =
    (release?: AppRelease) =>
    async (values: ReleaseFormValues): Promise<ReleaseFormErrors | undefined> => {
      try {
        if (release) {
          const body = updateRequest(release, values);
          if (body) await update.mutateAsync({ releaseId: release.id, body });
          setEditing(undefined);
        } else {
          await create.mutateAsync(createRequest(values));
          setAdding(false);
        }
        return undefined;
      } catch (err) {
        return releaseFormErrors(err);
      }
    };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <PageTitle>{t().appVersions.title}</PageTitle>
        {canEdit && !adding && (
          <Button
            onClick={() => {
              setAdding(true);
              setEditing(undefined);
            }}
          >
            <AddIcon className="size-4" />
            {t().appVersions.add}
          </Button>
        )}
      </div>
      <p className="text-sm text-muted-foreground">{t().appVersions.intro}</p>
      <LoadState isPending={list.isPending} error={list.error} />
      {data && (
        <>
          <dl className="flex flex-wrap gap-x-8 gap-y-1 text-sm">
            <div className="flex gap-2">
              <dt className="text-muted-foreground">{t().appVersions.latest}</dt>
              <dd className="font-medium">{data.latest_version ?? t().appVersions.noneReleased}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-muted-foreground">{t().appVersions.minimum}</dt>
              <dd className="font-medium">
                {data.min_app_version === "0.0.0" ? t().appVersions.none : data.min_app_version}
              </dd>
            </div>
          </dl>
          {user && (
            <BelowMinimumWarning
              projects={data.devices.below_minimum}
              minimum={data.min_app_version}
              user={user}
            />
          )}
          {adding && <ReleaseForm onSubmit={save()} onCancel={() => setAdding(false)} />}
          {data.releases.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t().appVersions.noReleases}</p>
          ) : (
            <Table aria-label={t().appVersions.releases}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t().appVersions.columns.version}</TableHead>
                  <TableHead>{t().appVersions.columns.platforms}</TableHead>
                  <TableHead>{t().appVersions.columns.released}</TableHead>
                  <TableHead>{t().appVersions.columns.status}</TableHead>
                  <TableHead>{t().appVersions.columns.notes}</TableHead>
                  <TableHead className="text-right">{t().appVersions.columns.devices}</TableHead>
                  {canEdit && <TableHead />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.releases.flatMap((r) => [
                  <TableRow key={r.id}>
                    <TableCell className="align-top">
                      <div className="grid gap-1">
                        <span>
                          <span className="font-medium">{r.version}</span>{" "}
                          <span className="text-muted-foreground">
                            {t().appVersions.build(r.build)}
                          </span>
                        </span>
                        <Badges release={r} />
                      </div>
                    </TableCell>
                    <TableCell className="align-top">{platformsText(r.platforms)}</TableCell>
                    <TableCell className="align-top">{releaseDateText(r.released_at)}</TableCell>
                    <TableCell className="align-top">{STATUS_LABELS[r.status]}</TableCell>
                    <TableCell className="max-w-80 align-top whitespace-normal">
                      <ReleaseNotes notes={r.notes} version={r.version} />
                    </TableCell>
                    <TableCell className="align-top text-right">{r.devices_on_version}</TableCell>
                    {canEdit && (
                      <TableCell className="align-top text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={t().appVersions.editVersion(r.version)}
                          onClick={() => {
                            setEditing(r.id);
                            setAdding(false);
                          }}
                        >
                          <EditIcon className="size-4" />
                          {t().appVersions.edit}
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>,
                  editing === r.id && (
                    <TableRow key={`${r.id}-edit`}>
                      <TableCell colSpan={columns} className="whitespace-normal">
                        <ReleaseForm
                          release={r}
                          onSubmit={save(r)}
                          onCancel={() => setEditing(undefined)}
                        />
                      </TableCell>
                    </TableRow>
                  ),
                ])}
              </TableBody>
            </Table>
          )}
          <p className="text-xs text-muted-foreground">
            {t().appVersions.devicesInUse(data.devices.scope === "all")}
          </p>
        </>
      )}
    </>
  );
}
