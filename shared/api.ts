export const healthPath = "/api/health";

export interface HealthResponse {
  status: "ok";
}

export interface ApiErrorResponse {
  error: {
    code: "NOT_FOUND" | "METHOD_NOT_ALLOWED" | "DATABASE_UNAVAILABLE";
    message: string;
  };
}

export type HealthResult = HealthResponse | ApiErrorResponse;
