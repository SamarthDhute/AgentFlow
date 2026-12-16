import { logger } from "@/lib/logger";
import { healthRepository } from "@/repositories/health.repository";

export interface HealthStatus {
  status: "ok" | "degraded";
  database: "connected" | "disconnected";
  timestamp: string;
}

export const healthService = {
  async check(): Promise<HealthStatus> {
    const timestamp = new Date().toISOString();
    try {
      await healthRepository.ping();
      return {
        status: "ok",
        database: "connected",
        timestamp,
      };
    } catch (error) {
      logger.error("Database health check failed", { error });
      return {
        status: "degraded",
        database: "disconnected",
        timestamp,
      };
    }
  },
};
