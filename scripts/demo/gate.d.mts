import type { Server } from "node:http";
export const READ_ONLY: { error: string; message: string };
export function refuse(method: string, url: string): number | null;
export function untilFour(now: number): number;
export function createGate(o: { corePort: number; llms: string; script?: string; overlay?: Record<string, unknown>; merge?: Record<string, Record<string, unknown>> }): Server;
