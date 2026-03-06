import express from "express";
import type { Request, Response } from "express";
import { asHttpError, Engine } from "../core/engine";
import type { ToolCallRequestBody } from "../core/types";

export function createToolsRouter(engine: Engine): express.Router {
  const router = express.Router();

  router.post("/tools/call", async (req: Request, res: Response) => {
    const body = req.body as ToolCallRequestBody;
    try {
      const tool = body?.tool;
      const args = body?.args ?? {};
      const result = await engine.callTool(tool, args, { id: "panel", type: "http" });
      res.json({ ok: true, result });
    } catch (err) {
      const http = asHttpError(err);
      res.status(http.statusCode).json(http.body);
    }
  });

  return router;
}

