import Link from "next/link";

import { can } from "@/lib/permissions";

/** A job by code and name; a link only for people who can open jobs. */
export function JobLink({ job, ctx }: { job: { id: string; code: string; name: string }; ctx: { permissions: ReadonlySet<string> } }) {
  const text = `${job.code} ${job.name}`;
  return can(ctx.permissions, "jobs", "view") ? <Link className="hover:underline" href={`/jobs/${job.id}`}>{text}</Link> : <>{text}</>;
}
