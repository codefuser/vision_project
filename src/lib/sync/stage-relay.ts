import { useEffect, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { useProjection } from "@/stores/projection.store";
import {
  useLiveExtras,
  type CountdownState,
  type LowerThirdBgMode,
  type NextSlidePreview,
  type SlideTransitionMode,
  type StageAlert,
} from "@/stores/live-extras.store";
import type { TextOverlay } from "@/lib/broadcast";

export interface StageRelayPayload {
  overlay: TextOverlay | null;
  black: boolean;
  stageAlert: StageAlert | null;
  nextSlidePreview: NextSlidePreview | null;
  countdown: CountdownState;
  transition: SlideTransitionMode;
  lowerThirdBg: LowerThirdBgMode;
  ts: number;
}

function generateToken(): string {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  let out = "";
  const arr = new Uint8Array(10);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
    for (let i = 0; i < arr.length; i++) out += chars[arr[i] % chars.length];
  } else {
    for (let i = 0; i < 10; i++) out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

let hostChannel: RealtimeChannel | null = null;
let hostToken: string | null = null;
let unsubProjection: (() => void) | null = null;
let unsubExtras: (() => void) | null = null;
let pushTimer: ReturnType<typeof setTimeout> | null = null;

function buildHostPayload(): StageRelayPayload {
  const proj = useProjection.getState();
  const extras = useLiveExtras.getState();
  return {
    overlay: proj.state?.textOverlay ?? null,
    black: Boolean(proj.state?.black),
    stageAlert: extras.stageAlert,
    nextSlidePreview: extras.nextSlidePreview,
    countdown: extras.countdown,
    transition: extras.transition,
    lowerThirdBg: extras.lowerThirdBg,
    ts: Date.now(),
  };
}

function schedulePush() {
  if (!hostChannel) return;
  if (pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    if (!hostChannel) return;
    void hostChannel.send({
      type: "broadcast",
      event: "STAGE_SYNC",
      payload: buildHostPayload(),
    });
  }, 60);
}

export function startStageRelay(): string {
  const existing = useLiveExtras.getState().relayToken;
  const token = existing || generateToken();
  useLiveExtras.getState().setRelayState(true, token);

  if (hostChannel && hostToken === token) {
    schedulePush();
    return token;
  }
  stopStageRelay(false);

  hostToken = token;
  hostChannel = supabase.channel(`vp_stage_${token}`);
  hostChannel
    .on("broadcast", { event: "REQUEST_SYNC" }, () => {
      schedulePush();
    })
    .subscribe((status) => {
      if (status === "SUBSCRIBED") {
        schedulePush();
      }
    });

  unsubProjection = useProjection.subscribe(() => schedulePush());
  unsubExtras = useLiveExtras.subscribe(() => schedulePush());
  return token;
}

export function stopStageRelay(markInactive = true): void {
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  unsubProjection?.();
  unsubProjection = null;
  unsubExtras?.();
  unsubExtras = null;
  if (hostChannel) {
    void supabase.removeChannel(hostChannel);
    hostChannel = null;
  }
  hostToken = null;
  if (markInactive) {
    useLiveExtras.getState().setRelayState(false);
  }
}

export function regenerateStageRelayToken(): string {
  useLiveExtras.getState().setRelayState(false, null);
  return startStageRelay();
}

export function useStageRelayViewer(token: string | null) {
  const [connected, setConnected] = useState(false);
  const [remote, setRemote] = useState<StageRelayPayload | null>(null);

  useEffect(() => {
    if (!token) {
      setConnected(false);
      setRemote(null);
      return;
    }
    const ch = supabase.channel(`vp_stage_${token}`);
    ch.on("broadcast", { event: "STAGE_SYNC" }, ({ payload }) => {
      if (payload && typeof payload === "object") {
        setRemote(payload as StageRelayPayload);
      }
    }).subscribe((status) => {
      const ok = status === "SUBSCRIBED";
      setConnected(ok);
      if (ok) {
        void ch.send({ type: "broadcast", event: "REQUEST_SYNC", payload: { ts: Date.now() } });
      }
    });

    return () => {
      void supabase.removeChannel(ch);
      setConnected(false);
    };
  }, [token]);

  return { connected, remote };
}
