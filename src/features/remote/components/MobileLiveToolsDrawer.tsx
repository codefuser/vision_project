import { useState } from "react";
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  History,
  ListOrdered,
  Pause,
  RotateCcw,
  Sparkles,
  Timer,
  X,
} from "lucide-react";
import { useRemoteClient } from "../remote-client.store";
import { toast } from "sonner";

export function MobileLiveToolsDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const sendCommand = useRemoteClient((s) => s.sendCommand);
  const [alertText, setAlertText] = useState("");
  const [alertKind, setAlertKind] = useState<"info" | "warning" | "nursery">("info");

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/60 backdrop-blur-xs" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full space-y-4 rounded-t-2xl border-t border-border bg-card p-4 text-xs shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <span className="text-sm font-bold">Live Tools</span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-muted text-muted-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Recall & Run Sheet Step */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => {
              sendCommand({ action: "RECALL_PREV" });
              toast.success("Recalled previous slide");
            }}
            className="flex h-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border border-border bg-background font-medium active:scale-95"
          >
            <History className="h-4 w-4 text-primary" />
            <span className="text-[10px]">Recall Prev</span>
          </button>
          <button
            type="button"
            onClick={() => sendCommand({ action: "RUNSHEET_STEP", delta: -1 })}
            className="flex h-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border border-border bg-background font-medium active:scale-95"
          >
            <span className="inline-flex items-center gap-0.5">
              <ChevronLeft className="h-4 w-4" />
              <ListOrdered className="h-3.5 w-3.5" />
            </span>
            <span className="text-[10px]">Prev Cue</span>
          </button>
          <button
            type="button"
            onClick={() => sendCommand({ action: "RUNSHEET_STEP", delta: 1 })}
            className="flex h-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl bg-primary font-semibold text-primary-foreground active:scale-95"
          >
            <span className="inline-flex items-center gap-0.5">
              <ListOrdered className="h-3.5 w-3.5" />
              <ChevronRight className="h-4 w-4" />
            </span>
            <span className="text-[10px]">Next Cue</span>
          </button>
        </div>

        {/* Stage / Nursery Alert */}
        <div className="space-y-2 rounded-xl border border-border bg-background/60 p-2.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <Bell className="h-3.5 w-3.5 text-amber-400" /> Stage Alert
            </span>
            <button
              type="button"
              onClick={() => sendCommand({ action: "STAGE_ALERT", message: "", clear: true })}
              className="text-[10px] text-destructive"
            >
              Clear
            </button>
          </div>
          <div className="flex gap-1">
            {(["info", "warning", "nursery"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setAlertKind(k)}
                className={`rounded-md border px-2 py-1 text-[10px] font-medium capitalize ${
                  alertKind === k ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"
                }`}
              >
                {k === "nursery" ? "Nursery" : k === "warning" ? "Urgent" : "Info"}
              </button>
            ))}
          </div>
          <div className="flex gap-1.5">
            <input
              value={alertText}
              onChange={(e) => setAlertText(e.target.value)}
              placeholder="Message to stage…"
              className="h-9 flex-1 rounded-lg border border-border bg-card px-2.5 text-xs outline-none"
            />
            <button
              type="button"
              onClick={() => {
                if (!alertText.trim()) return;
                sendCommand({ action: "STAGE_ALERT", message: alertText, kind: alertKind });
                setAlertText("");
                toast.success("Sent to Stage Monitor");
              }}
              className="rounded-lg bg-primary px-3 font-semibold text-primary-foreground"
            >
              Send
            </button>
          </div>
        </div>

        {/* Countdown Timer Controls */}
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 font-semibold">
            <Timer className="h-3.5 w-3.5 text-rose-400" /> Countdown Timer
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => sendCommand({ action: "COUNTDOWN_CONTROL", subAction: "START", durationSec: 300, projectToMain: true })}
              className="h-9 rounded-lg border border-border bg-background font-semibold active:scale-95"
            >
              5m
            </button>
            <button
              type="button"
              onClick={() => sendCommand({ action: "COUNTDOWN_CONTROL", subAction: "START", durationSec: 600, projectToMain: true })}
              className="h-9 rounded-lg border border-border bg-background font-semibold active:scale-95"
            >
              10m
            </button>
            <button
              type="button"
              onClick={() => sendCommand({ action: "COUNTDOWN_CONTROL", subAction: "PAUSE" })}
              className="inline-flex h-9 items-center justify-center rounded-lg border border-border bg-background active:scale-95"
            >
              <Pause className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => sendCommand({ action: "COUNTDOWN_CONTROL", subAction: "RESET" })}
              className="inline-flex h-9 items-center justify-center rounded-lg border border-border bg-background active:scale-95"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Slide Transition */}
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 font-semibold">
            <Sparkles className="h-3.5 w-3.5 text-primary" /> Slide Transition
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {(["none", "fade", "slide", "blur"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  sendCommand({ action: "SET_TRANSITION", transition: t });
                  toast.success(`Transition: ${t}`);
                }}
                className="h-8 rounded-lg border border-border bg-background text-[11px] font-medium capitalize active:scale-95"
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
