import "reflect-metadata";
import { createApp } from "./create-app";
import { loadEnv } from "./env";

const env = loadEnv();
const app = await createApp(env);
// In Docker the port is published on 127.0.0.1 only; outside Docker the API listens there directly.
await app.listen(env.API_PORT, process.env.API_HOST ?? "127.0.0.1");
