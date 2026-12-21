import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getPushPublicKey, savePushDevice, removePushDevice, testPushDevice } from "@/lib/web-push.functions";
import { pushBrowserStatus } from "@/lib/web-push";

export function WebPushControls() {
  const [status, setStatus] = useState<ReturnType<typeof pushBrowserStatus> | "loading">("loading");
  const [subscription, setSubscription] = useState<PushSubscription | null>(null);
  const getKey = useServerFn(getPushPublicKey);
  const save = useServerFn(savePushDevice);
  const remove = useServerFn(removePushDevice);
  const test = useServerFn(testPushDevice);
  useEffect(() => {
    const current = pushBrowserStatus();
    setStatus(current);
    if (current === "ready") void navigator.serviceWorker.getRegistration("/").then(async (registration) => {
      if (registration?.active?.scriptURL.endsWith("/match-push-sw.js")) setSubscription(await registration.pushManager.getSubscription());
    }).catch(() => {});
  }, []);
  const action = useMutation({
    mutationFn: async (kind: "enable" | "disable" | "test") => {
      if (kind === "enable") {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") { setStatus(permission === "denied" ? "denied" : "ready"); throw new Error("Tillåt notiser för att få matchpåminnelser"); }
        const { publicKey } = await getKey();
        const registration = await navigator.serviceWorker.register("/match-push-sw.js");
        await navigator.serviceWorker.ready;
        const decoded = atob(publicKey.replace(/-/g, "+").replace(/_/g, "/"));
        const key = Uint8Array.from(decoded, (character) => character.charCodeAt(0));
        const sub = await registration.pushManager.getSubscription() ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        const json = sub.toJSON();
        if (!json.endpoint || !json.keys) throw new Error("Enheten kunde inte registreras");
        await save({ data: { endpoint: json.endpoint, expirationTime: json.expirationTime ?? null, keys: { p256dh: json.keys["p256dh"]!, auth: json.keys["auth"]! } } });
        setSubscription(sub);
        toast.success("Webbnotiser aktiverade på denna enhet");
      } else if (subscription) {
        if (kind === "test") { await test({ data: { endpoint: subscription.endpoint } }); toast.success("Testnotis skickad"); }
        else { await remove({ data: { endpoint: subscription.endpoint } }); await subscription.unsubscribe(); setSubscription(null); toast.success("Webbnotiser avstängda på denna enhet"); }
      }
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Notisen kunde inte aktiveras"),
  });
  const help = {
    loading: "Kontrollerar denna enhet…",
    "home-screen": "På iPhone: öppna ndsnotify.com i Safari, välj Dela → Lägg till på hemskärmen. Öppna sedan appen via ikonen och aktivera notiser. Kräver iOS 16.4 eller senare.",
    "new-tab": "Öppna webbappen i en egen flik eller via hemskärmsikonen för att aktivera notiser.",
    unsupported: "Denna webbläsare stöder inte webbnotiser. På iPhone krävs iOS 16.4 eller senare och appen på hemskärmen.",
    denied: "Notiser är blockerade. Tillåt notiser för webbappen i telefonens eller webbläsarens inställningar och öppna appen igen.",
    ready: "Notiser skickas enligt Timmar innan match, även när appen är stängd. Klockslaget nedan gäller bara e-post. Kontrollen sker var femte minut.",
  };
  return <div className="rounded-xl border border-border bg-surface/50 p-3 space-y-2">
    <p className="text-sm font-semibold">Notiser på denna enhet</p>
    <p className="text-xs text-muted-foreground">{help[status]}</p>
    {status === "ready" && <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" disabled={action.isPending} onClick={() => action.mutate("enable")}>{subscription ? "Bekräfta notiser på denna enhet" : "Aktivera webbnotiser"}</Button>
      {subscription && <><Button type="button" variant="outline" disabled={action.isPending} onClick={() => action.mutate("test")}>Skicka testnotis</Button><Button type="button" variant="ghost" disabled={action.isPending} onClick={() => action.mutate("disable")}>Stäng av webbnotiser</Button></>}
    </div>}
  </div>;
}