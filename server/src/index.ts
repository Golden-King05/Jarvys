import "dotenv/config";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { authRouter } from "./routes/auth.js";
import { assistantRouter } from "./routes/assistant.js";
import { bridgeRouter } from "./routes/bridge.js";
import { filesRouter } from "./routes/files.js";
import { flightsRouter } from "./routes/flights.js";
import { genealogyRouter } from "./routes/genealogy.js";
import { geocodeRouter } from "./routes/geocode.js";
import { inventoryRouter } from "./routes/inventory.js";
import { lidarTilesRouter } from "./routes/lidarTiles.js";
import { lifeRouter } from "./routes/life.js";
import { osmRouter } from "./routes/osm.js";
import { osmEditorRouter } from "./routes/osmEditor.js";
import { pointsRouter } from "./routes/points.js";
import { romanoRouter } from "./routes/romano.js";
import { wikipediaRouter } from "./routes/wikipedia.js";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1); // Render's proxy, so req.ip is the caller's address
app.use(cors());
app.use(express.json({ limit: "15mb" })); // room for base64-encoded voice clips

app.get("/health", (_req, res) => res.json({ ok: true }));

app.use("/auth", authRouter);
app.use("/assistant", assistantRouter);
app.use("/bridge", bridgeRouter);
app.use("/points", pointsRouter);
app.use("/flights", flightsRouter);
app.use("/files", filesRouter);
app.use("/wikipedia", wikipediaRouter);
app.use("/osm", osmRouter);
app.use("/osm-editor", osmEditorRouter);
app.use("/geocode", geocodeRouter);
app.use("/lidar-tiles", lidarTilesRouter);
app.use("/inventory", inventoryRouter);
app.use("/life", lifeRouter);
app.use("/romano", romanoRouter);
app.use("/genealogy", genealogyRouter);

// Last-resort net: any route error that reaches here (typically forwarded by
// asyncHandler) gets a clean response instead of an unhandled exception.
// Must be registered after every other app.use()/route — Express only
// treats a 4-argument handler as error middleware.
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error("Unhandled route error:", err);
  if (res.headersSent) return;
  if ((err as { type?: string })?.type === "entity.too.large") return res.status(413).json({ error: "That file is too big." });
  res.status(500).json({ error: "Something went wrong on the server. Please try again." });
});

// Pure insurance against a spot this doesn't cover (a rejection from
// somewhere outside a request, e.g. a stray unawaited promise) — confirmed
// in production that an uncaught one here otherwise crashes the entire
// process (and everyone's requests with it), not just the request that
// triggered it. Log loudly and keep serving rather than go down.
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection (server kept running):", reason);
});

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => {
  console.log(`Jarvys server listening on port ${port}`);
});
