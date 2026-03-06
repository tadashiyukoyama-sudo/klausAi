import express from "express";
import type { Request, Response } from "express";
import type { JsonObject } from "../core/types";
import { asHttpError, Engine } from "../core/engine";

export function createModulesRouter(engine: Engine): express.Router {
  const router = express.Router();

  router.get("/modules", (_req: Request, res: Response) => {
    res.json(engine.listModules());
  });

  router.post("/modules/:name/toggle", async (req: Request, res: Response) => {
    try {
      const name = String(req.params.name);
      const enabled = !!req.body?.enabled;
      await engine.setModuleEnabled(name, enabled);
      res.json({ ok: true });
    } catch (err) {
      const http = asHttpError(err);
      res.status(http.statusCode).json(http.body);
    }
  });

  router.post("/modules/:name/config", async (req: Request, res: Response) => {
    try {
      const name = String(req.params.name);
      const config = (req.body?.config ?? {}) as JsonObject;
      await engine.setModuleConfig(name, config);
      res.json({ ok: true });
    } catch (err) {
      const http = asHttpError(err);
      res.status(http.statusCode).json(http.body);
    }
  });

  return router;
}

