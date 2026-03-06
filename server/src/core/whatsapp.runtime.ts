export type WhatsAppRuntimeStatus =
  | "disabled"
  | "initializing"
  | "starting"
  | "qr_ready"
  | "connected"
  | "stopped"
  | "disconnected"
  | "error";

export interface WhatsAppRuntimeState {
  connected: boolean;
  qr: string | null;
  status: WhatsAppRuntimeStatus;
  lastEventAt: string | null;
  error?: string;
}

type RuntimeWithClient = WhatsAppRuntimeState & { client: any | null };

const runtime: RuntimeWithClient = {
  connected: false,
  qr: null,
  status: "stopped",
  lastEventAt: null,
  client: null,
};

function stamp() {
  return new Date().toISOString();
}

export function getWhatsAppRuntimeState(): WhatsAppRuntimeState {
  return {
    connected: runtime.connected,
    qr: runtime.qr,
    status: runtime.status,
    lastEventAt: runtime.lastEventAt,
    error: runtime.error,
  };
}

export function getWhatsAppClient(): any | null {
  return runtime.client;
}

export function setWhatsAppClient(client: any | null): void {
  runtime.client = client;
}

export function setWhatsAppRuntimeState(next: Partial<WhatsAppRuntimeState>): void {
  if (typeof next.connected === "boolean") runtime.connected = next.connected;
  if (typeof next.qr !== "undefined") runtime.qr = next.qr;
  if (typeof next.status !== "undefined") runtime.status = next.status;
  if (typeof next.error !== "undefined") runtime.error = next.error;
  runtime.lastEventAt = stamp();
}

