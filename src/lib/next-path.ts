/** Where to go after signing in. Only paths on this site: "//host" and "/\\host" leave it. */
export function safeNext(next: string | null | undefined): string {
  return next && /^\/(?![/\\])/.test(next) ? next : "/home";
}
