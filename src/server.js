import "dotenv/config";
import { app } from "./app.js";
import { connectToMongoDB, client } from "./config/db.js";
import { env } from "./config/env.js";

async function startServer() {
  try {
    await connectToMongoDB();
    app.listen(env.port, () => {
      console.log(`Bechedaw.com API running on port ${env.port}`);
    });
  } catch (error) {
    console.error("Failed to start server:", error);
    await client.close().catch(() => {});
    process.exit(1);
  }
}

startServer();
