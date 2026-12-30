import { CircleAlert, CircleCheck } from "lucide-react";
import { toast, Toaster as Sonner } from "sonner";
import { cn } from "../../lib/cn";
import { useAppTranslation } from "../../lib/i18n";
import "sonner/dist/styles.css";

/**
 * Toasts (ui-spec: errors use a toast with role="alert"), on sonner (web_architecture section 2).
 * A success is a status (role="status"), an error an alert (role="alert"); neither moves focus.
 * The message is already translated by the caller. Glass, like every floating layer.
 */
export function notify(tone: "success" | "error", message: string): void {
  toast.custom(() => <ToastCard tone={tone} message={message} />, {
    // Errors stay longer: they say what to do next.
    duration: tone === "error" ? 8_000 : 4_000,
  });
}

function ToastCard({ tone, message }: { tone: "success" | "error"; message: string }) {
  const Icon = tone === "error" ? CircleAlert : CircleCheck;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      // `font-sans`: sonner's own styles set the system's font around it.
      className="glass-strong flex w-[min(22rem,calc(100vw-1.5rem))] items-start gap-3 rounded-xl px-4 py-3 font-sans text-body text-text shadow-overlay"
    >
      <Icon
        aria-hidden="true"
        className={cn("mt-0.5 size-5 shrink-0", tone === "error" ? "text-danger" : "text-text")}
        strokeWidth={1.75}
      />
      <p className="min-w-0 break-words">{message}</p>
    </div>
  );
}

/**
 * Where toasts appear: top centre, below the phone top bar, clear of the phone bottom bar and the
 * activity page's bottom bar. Mounted once, lazily, by AppProviders.
 */
export function Toaster() {
  const { t } = useAppTranslation();
  return (
    <Sonner
      position="top-center"
      offset={24}
      mobileOffset={{ top: "calc(4rem + env(safe-area-inset-top))" }}
      containerAriaLabel={t("common:notifications")}
      toastOptions={{ unstyled: true }}
    />
  );
}
