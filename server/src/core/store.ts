import fs from "node:fs/promises";
import path from "node:path";
import type { JsonObject } from "./types";

export interface PersistedStateV1 {
  version: 1;
  modules: Record<string, { enabled: boolean; config: JsonObject }>;
}

const DEFAULT_STATE: PersistedStateV1 = { version: 1, modules: {} };

export class StateStore {
  private readonly statePath: string;
  private state: PersistedStateV1 = DEFAULT_STATE;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(private readonly agentosRoot: string) {
    this.statePath = path.join(this.agentosRoot, ".data", "state.json");
  }

  async init(): Promise<void> {
    await fs.mkdir(path.dirname(this.statePath), { recursive: true });
    try {
      const raw = await fs.readFile(this.statePath, "utf8");
      const parsed = JSON.parse(raw) as PersistedStateV1;
      if (parsed?.version === 1 && typeof parsed.modules === "object") {
        this.state = parsed;
        return;
      }
    } catch {
      // ignore and create fresh
    }
    await this.persist(DEFAULT_STATE);
  }

  getSnapshot(): PersistedStateV1 {
    return this.state;
  }

  getModuleState(name: string): { enabled: boolean; config: JsonObject } {
    return this.state.modules[name] ?? { enabled: false, config: {} };
  }

  async setModuleConfig(name: string, config: JsonObject): Promise<void> {
    this.state = {
      ...this.state,
      modules: {
        ...this.state.modules,
        [name]: {
          enabled: this.getModuleState(name).enabled,
          config,
        },
      },
    };
    await this.persist(this.state);
  }

  async setModuleEnabled(name: string, enabled: boolean): Promise<void> {
    const prior = this.getModuleState(name);
    this.state = {
      ...this.state,
      modules: {
        ...this.state.modules,
        [name]: {
          enabled,
          config: prior.config,
        },
      },
    };
    await this.persist(this.state);
  }

  private async persist(next: PersistedStateV1): Promise<void> {
    const tmpPath = `${this.statePath}.tmp`;
    const payload = JSON.stringify(next, null, 2);

    this.writeQueue = this.writeQueue.then(async () => {
      await fs.writeFile(tmpPath, payload, "utf8");
      try {
        await fs.rm(this.statePath, { force: true });
      } catch {
        // ignore
      }
      await fs.rename(tmpPath, this.statePath);
    });

    return this.writeQueue;
  }
}

