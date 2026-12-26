/** Small helpers shared by the API routes. */

/** Parse a JSON body; a missing or broken body becomes `null` (routes validate with zod or defaults). */
export async function readJson<T = Record<string, unknown>>(req: Request): Promise<Partial<T> | null> {
  return req.json().catch(() => null);
}

export const jsonError = (error: string, status: number, extra?: Record<string, unknown>) => Response.json({ error, ...extra }, { status });

/** The grader hooks exist only when ENABLE_EVAL_HOOKS=true. */
export const evalHooksEnabled = () => process.env.ENABLE_EVAL_HOOKS === "true";
