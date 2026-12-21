<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Kortens tidsordning använder en låst tidskarta som stäms av samlat mot kortens visade matchtider efter 3 s stillhet, så ordningen alltid blir rätt utan att kort hoppar ett i taget.
- Card colour marks live in browser storage only; board-level filters must read them through `src/lib/card-colors.ts` in one sweep instead of asking mounted cards, so unmounted cards filter correctly.
- Upcoming-match color filtering uses the shared match identity and a persisted next-event snapshot through `src/lib/card-colors.ts`; this keeps filtered-out cards discoverable without mounting them and excludes marks on later or played matches.
- Apply upcoming-match colour mode directly to the full sorted watch list before other visibility predicates; this preserves locked ordering and restores existing filter selections when the mode is disabled.
- Guess controls belong to the watch header and store watch identity alongside match identity; resolve the watched participant explicitly so Ranking aggregates the watched team without a favorite or opponent choice.
- Restrict competition identity only for league watches via watch-event-context; participant schedules include cups and tournaments, with participant identity checked without dropping qualifiers, so category labels cannot hide matches or admit another club.
- Hydrate board schedule state from locked storage for all watches and subscribe to schedule updates independently of mounted cards; league and visibility filters must not gate match discovery.
- Keep the Instagram resolver cache server-only; authenticated resolver functions provide individual results without exposing the shared cache to browser clients.
- Web push uses a dedicated messaging-only service worker and encrypted owner-scoped device subscriptions; the existing notification scheduler sends push independently of email so email failures cannot suppress device reminders.
