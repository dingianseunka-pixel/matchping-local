import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getMyProfile, updateMyProfile, listMyWatches } from "@/lib/watchlist.functions";
import {
  revealMyCalendarFeed,
  rotateMyCalendarFeed,
  setWatchCalendarSync,
  setAllWatchCalendarSync,
} from "@/lib/calendar-feed.functions";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { displayName, loadNameOverrides } from "@/lib/watch-display-name";
import { toast } from "sonner";
import { alarmEnabled, setAlarmEnabled, playAlarmSound } from "@/lib/use-match-alarm";


const TIMEZONES = [
  "Europe/Stockholm",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Madrid",
  "America/New_York",
  "America/Los_Angeles",
  "Asia/Tokyo",
  "Australia/Sydney",
  "UTC",
];

export const Route = createFileRoute("/_authenticated/settings")({
  component: Settings,
  head: () => ({
    meta: [
      { title: "Inställningar — MatchPing" },
      { name: "description", content: "Justera dina notisinställningar." },
      { property: "og:title", content: "Inställningar — MatchPing" },
      { property: "og:description", content: "Justera dina notisinställningar." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function Settings() {
  const getFn = useServerFn(getMyProfile);
  const { data } = useQuery({ queryKey: ["profile"], queryFn: () => getFn() });

  const [name, setName] = useState("");
  const [tz, setTz] = useState("Europe/Stockholm");
  const [hours, setHours] = useState(24);
  const [time, setTime] = useState("18:00");

  useEffect(() => {
    if (data) {
      setName(data.display_name ?? "");
      setTz(data.timezone ?? "Europe/Stockholm");
      setHours(data.default_notify_hours_before ?? 24);
      setTime((data.default_notify_time_local ?? "18:00").slice(0, 5));
    }
  }, [data]);

  const upd = useServerFn(updateMyProfile);
  const mut = useMutation({
    mutationFn: () =>
      upd({
        data: {
          display_name: name,
          timezone: tz,
          default_notify_hours_before: hours,
          default_notify_time_local: time,
        },
      }),
    onSuccess: () => toast.success("Sparat"),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Fel"),
  });

  return (
    <div className="max-w-2xl">
      <h1 className="font-display text-3xl font-bold md:text-4xl">Inställningar</h1>
      <p className="mt-1 text-muted-foreground">
        Standardvärden för nya bevakningar. Varje bevakning kan sedan justeras individuellt.
      </p>

      <div className="mt-8 rounded-2xl border border-border bg-card-gradient p-6 shadow-card">
        <div className="space-y-5">
          <div>
            <Label htmlFor="name">Ditt namn</Label>
            <Input
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1.5 bg-surface"
            />
          </div>
          <div>
            <Label htmlFor="tz">Tidszon</Label>
            <select
              id="tz"
              value={tz}
              onChange={(e) => setTz(e.target.value)}
              className="mt-1.5 h-10 w-full rounded-md border border-input bg-surface px-3 text-sm text-foreground"
            >
              {TIMEZONES.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="hours">Standard: timmar innan match</Label>
              <Input
                id="hours"
                type="number"
                min={1}
                max={240}
                value={hours}
                onChange={(e) => setHours(parseInt(e.target.value || "0", 10))}
                className="mt-1.5 bg-surface"
              />
            </div>
            <div>
              <Label htmlFor="time">Standard: klockslag för notis</Label>
              <Input
                id="time"
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="mt-1.5 bg-surface"
              />
            </div>
          </div>
          <Button
            onClick={() => mut.mutate()}
            disabled={mut.isPending}
            className="bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {mut.isPending ? "Sparar…" : "Spara inställningar"}
          </Button>
        </div>
      </div>

      <AlarmSoundCard hours={hours} />

      <CalendarFeedCard />
    </div>
  );
}

function AlarmSoundCard({ hours }: { hours: number }) {
  const [on, setOn] = useState(true);

  useEffect(() => setOn(alarmEnabled()), []);

  return (
    <div className="mt-6 rounded-2xl border border-border bg-card-gradient p-6 shadow-card">
      <h2 className="font-display text-xl font-semibold">Ringklocka i appen</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        När påminnelsetiden är inne ({hours} timmar innan matchstart) ringer en klocka direkt på
        sidan i Mina bevakningar.
      </p>
      <div className="mt-4 flex items-center justify-between gap-4">
        <Label htmlFor="alarm-sound">Spela ljud vid påminnelse</Label>
        <Switch
          id="alarm-sound"
          checked={on}
          onCheckedChange={(checked) => {
            setOn(checked);
            setAlarmEnabled(checked);
            if (checked) playAlarmSound();
            toast.success(checked ? "Ringklockan är på" : "Ringklockan är av");
          }}
        />
      </div>
      <Button size="sm" variant="outline" className="mt-3" onClick={() => playAlarmSound()}>
        Testa ljudet
      </Button>
    </div>
  );
}

function CalendarFeedCard() {
  const rotateFeed = useServerFn(rotateMyCalendarFeed);
  const revealFeed = useServerFn(revealMyCalendarFeed);
  const [origin, setOrigin] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => setOrigin(window.location.origin), []);

  const reveal = useMutation({
    mutationFn: () => revealFeed({ data: { password } }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error("Fel lösenord");
        return;
      }
      setToken(res.token);
      setPassword("");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Fel"),
  });

  const rotate = useMutation({
    mutationFn: () => rotateFeed({ data: { password } }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error("Fel lösenord");
        return;
      }
      setToken(res.token);
      setPassword("");
      toast.success("Ny länk skapad – uppdatera prenumerationen i kalendern");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Fel"),
  });

  const url = token && origin ? `${origin}/api/public/calendar/${token}.ics` : "";
  const webcal = url.replace(/^https?:/, "webcal:");

  return (
    <div className="mt-6 rounded-2xl border border-border bg-card-gradient p-6 shadow-card">
      <h2 className="font-display text-xl font-semibold">Kalenderprenumeration</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Prenumerera en gång – sedan dyker matcherna för de bevakningar du valt upp automatiskt i
        kalendern (iPhone, Google och Outlook). Påminnelse sätts 6 timmar innan matchstart.
      </p>

      {!token ? (
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (password.trim()) reveal.mutate();
          }}
        >
          <p className="text-sm text-muted-foreground">
            Länken är dold. Ange sidans lösenord för att visa den.
          </p>
          <Input
            type="password"
            autoComplete="current-password"
            placeholder="Sidans lösenord"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="bg-surface"
          />
          <Button
            type="submit"
            disabled={reveal.isPending || !password.trim()}
            className="bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {reveal.isPending ? "Kontrollerar…" : "Visa kalenderlänk"}
          </Button>
        </form>
      ) : (
        <div className="mt-4 space-y-3">
          <Input readOnly value={url} className="bg-surface text-xs" />
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => {
                void navigator.clipboard.writeText(url);
                toast.success("Länk kopierad");
              }}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              Kopiera länk
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                window.location.href = webcal;
              }}
            >
              Lägg till i kalender
            </Button>
            <Button variant="outline" onClick={() => setToken(null)}>
              Dölj länken
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <Input
              type="password"
              placeholder="Lösenord för ny länk"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-9 w-56 bg-surface text-xs"
            />
            <Button
              size="sm"
              variant="outline"
              disabled={rotate.isPending || !password.trim()}
              onClick={() => rotate.mutate()}
            >
              {rotate.isPending ? "Skapar…" : "Skapa ny länk"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Länken är hemlig och lagras krypterad. Dela den inte – skapa en ny om den läcker ut.
          </p>
        </div>
      )}

      <CalendarWatchPicker />
    </div>
  );
}


function CalendarWatchPicker() {
  const listFn = useServerFn(listMyWatches);
  const setOne = useServerFn(setWatchCalendarSync);
  const setAll = useServerFn(setAllWatchCalendarSync);
  const [overrides, setOverrides] = useState<Record<string, string>>({});

  useEffect(() => setOverrides(loadNameOverrides()), []);

  const { data, refetch, isLoading } = useQuery({
    queryKey: ["calendar-watches"],
    queryFn: () => listFn({ data: {} }),
  });

  const watches = useMemo(
    () =>
      (data ?? [])
        .map((w) => ({
          id: w.id,
          label: displayName(w, overrides),
          on: (w as { calendar_sync?: boolean }).calendar_sync !== false,
        }))
        .sort((a, b) => a.label.localeCompare(b.label, "sv")),
    [data, overrides],
  );

  const toggleOne = useMutation({
    mutationFn: (v: { id: string; calendar_sync: boolean }) => setOne({ data: v }),
    onSuccess: () => void refetch(),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Fel"),
  });

  const toggleAll = useMutation({
    mutationFn: (calendar_sync: boolean) => setAll({ data: { calendar_sync } }),
    onSuccess: () => void refetch(),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Fel"),
  });

  const activeCount = watches.filter((w) => w.on).length;

  return (
    <div className="mt-6 border-t border-border pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-medium">Vilka bevakningar ska med?</h3>
          <p className="text-xs text-muted-foreground">
            {isLoading ? "Laddar…" : `${activeCount} av ${watches.length} synkas till kalendern`}
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => toggleAll.mutate(true)}>
            Välj alla
          </Button>
          <Button size="sm" variant="outline" onClick={() => toggleAll.mutate(false)}>
            Rensa alla
          </Button>
        </div>
      </div>

      <div className="mt-3 max-h-80 space-y-1 overflow-y-auto rounded-xl border border-border bg-surface p-2">
        {watches.length === 0 && !isLoading ? (
          <p className="p-2 text-sm text-muted-foreground">Inga bevakningar ännu.</p>
        ) : (
          watches.map((w) => (
            <label
              key={w.id}
              className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 hover:bg-muted/40"
            >
              <span className="min-w-0 break-words text-sm">{w.label}</span>
              <Switch
                checked={w.on}
                onCheckedChange={(checked) =>
                  toggleOne.mutate({ id: w.id, calendar_sync: checked })
                }
              />
            </label>
          ))
        )}
      </div>
    </div>
  );
}
