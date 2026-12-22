import "reflect-metadata";
import { createApp } from "./create-app";
import { loadEnv } from "./env";

const env = loadEnv();
const app = await createApp(env);
// Only this server can reach it: Nginx passes requests on. For phones in development, API_HOST opens it.
await app.listen(env.API_PORT, process.env.API_HOST ?? "127.0.0.1");
